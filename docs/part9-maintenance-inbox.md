# Stage 9 — The Maintenance Inbox

**Principle:** complexity behind the scenes, clarity on the screen.

Backtrack is not a GitHub client. The inbox does not reproduce repository data
that GitHub already owns. It reads the workspace's persisted issues, pull
requests, repositories, action history, and deterministic attention rules, then
presents the smallest set of decisions a maintainer can act on.

## 1. Product shape

- `/{workspace}` redirects to `/{workspace}/inbox`.
- Primary navigation is four destinations: **Inbox**, **Overview**,
  **Repositories**, and **Activity**. Settings remains in the shell footer.
- Issues, pull requests, saved views, contributors, and insights remain
  available from the overview and repository pages, but they are evidence, not
  primary navigation.
- The inbox has three active reading sections: **Needs attention** (severity
  `now`), **Up next** (`soon`), and **Watch** (`watch`). Deferred and dismissed
  items are separate views, not permanent sections.
- Each row shows a title, repository, issue/PR marker, one factual reason, age
  where it adds information, and one primary next step. Defer, dismiss,
  inspect, and GitHub actions live behind a quiet menu or the detail drawer.
- The detail drawer progressively reveals the full reason list with thresholds,
  suggested next step, repository context, the existing triage action flow, the
  personal decision controls, and advanced identifiers.

## 2. What powers it

The inbox does not calculate new health or attention data. It calls the shared
deterministic `computeAttention` implementation used by the workspace attention
ledger and the notification scanner.

Signals currently available:

| Rule | Applies to | Reading |
| --- | --- | --- |
| `security_label` | issue | security/vulnerability/CVE label, 7 days |
| `unassigned` | issue | no assignee, 14 days, escalates at 30 |
| `waiting_review` | pull request | ready PR, 7 days, escalates at 14 |
| `stale_activity` | issue | no update for 60 days |
| `stale_draft` | pull request | draft open for 30 days |

No check state, mergeability, blocking relationship, contributor reputation,
effort estimate, or model ranking is inferred. Those are not present as reliable
server-owned evidence in this stage.

### Identity and deduplication

- Attention items keep their existing identity: an issue uses `Issue.id`, a pull
  request uses `PullRequest.id`. This preserves notification-dedupe semantics.
- Inbox workflow identity is always the underlying `Issue.id`. A pull request is
  also an issue row, and existing write actions already target
  `targetIssueId`. This means one conversation cannot produce two personal
  decisions, and an action history entry resolves to the same item.
- Items are deduplicated by that conversation id. If multiple attention signals
  match, the item keeps one primary reason and a `reasons[]` array with every
  matched rule and its own severity.

### Ordering

Ordering is server-owned and stable:

1. severity: `now`, `soon`, `watch`;
2. age: older first within a severity;
3. kind: issues before pull requests;
4. repository full name, number, and stable id.

Every priority has a factual explanation. The UI never sorts or scores.

## 3. API

All routes require a session. Membership is re-verified in the service from the
path's organization id; repository filters are checked against that workspace.

```text
GET    /api/v1/workspaces/:organizationId/inbox
GET    /api/v1/workspaces/:organizationId/inbox/session?since=ISO
POST   /api/v1/workspaces/:organizationId/inbox/items/:issueId/defer
POST   /api/v1/workspaces/:organizationId/inbox/items/:issueId/dismiss
DELETE /api/v1/workspaces/:organizationId/inbox/items/:issueId
```

`GET /inbox` query:

| Parameter | Values | Default |
| --- | --- | --- |
| `repositoryId` | repository id in this workspace | all |
| `kind` | `issue`, `pull` | both |
| `severity` | `now`, `soon`, `watch` | all |
| `state` | `active`, `deferred`, `dismissed` | `active` |
| `view` | a saved view visible to the member | none |
| `search`, `assignee`, `label` | saved-view-compatible filters | none |
| `limit` | 1–50 | 30 |
| `cursor` | opaque cursor from `nextCursor` | first page |

The response (`maintenance-inbox/v1`) contains items, `nextCursor`, an
authoritative summary, per-repository action capabilities, repository filter
options, the scan bound, and metadata/limitations. `summaryComplete` is false
when the candidate scan reached its bound.

`POST /defer` accepts `later_today`, `tomorrow`, `next_week`, or `custom` with a
`YYYY-MM-DD` date. `POST /dismiss` accepts an optional reason up to 300
characters. Both return the personal state, never a GitHub result.

`GET /session` derives progress from existing `maintenance_action` and
`inbox_item_state` rows. A session may not start in the future or more than 24
hours ago. The browser owns the start timestamp; there is no session table.

## 4. Personal workflow

A row is optionally stored in `inbox_item_state`:

| Column | Purpose |
| --- | --- |
| `organizationId`, `userId` | tenancy and personal isolation |
| `repositoryId`, `issueId` | stable conversation identity, composite tenant FK |
| `state` | `DEFERRED` or `DISMISSED` |
| `deferUntil` | required for `DEFERRED`, `NULL` for dismissed |
| `dismissedReason`, `dismissedSeverity`, `dismissedReasonCode` | the decision and the reading that justified it |

Rules:

- Deferring never closes, labels, assigns, or comments on GitHub.
- Dismissing never deletes or edits the GitHub resource.
- Deferral is personal to the member. The unique key is
  `(organizationId, userId, issueId)`; every read is additionally constrained by
  the session user.
- An expired deferral becomes active automatically on read.
- A dismissal is reconsidered when severity becomes stronger or the primary
  reason code changes. A closed or deleted resource simply leaves the reading.
- The current unique index and composite foreign keys prevent cross-workspace
  rows even if an id is guessed.

Expired deferral rows are retained as a minimal audit of the member's last
decision. They are not returned as deferred and do not affect counts.

## 5. Maintenance session

The browser stores one start timestamp per member and workspace in
`localStorage`. On refresh the same `since` is reused, so progress survives.
The server derives:

- items reviewed: distinct conversations with a workflow decision or successful
  action since the start;
- actions completed / failed: terminal `maintenance_action` rows completed since
  the start;
- actions pending: pending/running actions created since the start;
- items deferred / dismissed: current personal decisions updated since the start.

Queued and failed writes are never reported as completed. There are no streaks,
points, badges, or timers.

## 6. Authorization and performance

- Membership is checked on every route before any row is read or written.
- Repository ids supplied by the client are checked with one bounded
  `repository.count` before the source query.
- Source reads are at most 1,000 open issues and 1,000 open pull requests, with
  selected columns only. The response reports truncation rather than claiming a
  complete backlog.
- Workflow rows are loaded in one query for the returned candidates.
- Action capabilities are built from stored installation permissions in memory;
  the existing action endpoint still revalidates before recording a write.
- There are no per-item queries, no health recomputation, and no new queue or
  cache service.

## 7. Migration

`20261210120000_stage9_maintenance_inbox` is additive:

- adds `InboxItemWorkflowState` and `inbox_item_state`;
- adds the `issue(id, organizationId)` unique target required by the composite
  foreign key;
- adds a check constraint that a deferred row has a date and a dismissed row
  does not.

No existing row is rewritten. Rolling the migration back drops only the new
table/type/index; action, notification, issue, and repository history is
untouched. Existing deployments must run the migration before starting this API
version.

## 8. Design system changes

- Warm neutral canvas (`#f6f3ed`), white reading surface, graphite text.
- One pine accent (`#1f5a4e`); colour is reserved for focus, urgency, failure,
  and success.
- Instrument Sans for the interface, Newsreader for page titles, IBM Plex Mono
  for identifiers (all self-hosted).
- Four primary destinations, compact shell, quiet dividers, no metric dashboard
  on the landing experience.
- Existing primitives are reused; the new inbox adds only item, filter, detail,
  and session components.

## 9. Tests

- `apps/server/test/inbox-ranking.test.ts`: ordering, sections, cursor
  round-trip, defer/expiry, dismissal stability, severity and reason
  reconsideration, summary counts.
- `apps/server/test/inbox.test.ts`: deterministic mixed issue/PR reading,
  multiple reasons, shared PR identity, filters, cursor pagination, capabilities,
  defer/restore, expired deferral, private dismissal, dismissal reconsideration,
  workspace/repository authorization, session accounting, action idempotency,
  and action completion accuracy.
- `apps/web/src/lib/inbox.test.ts`: summary transitions, sections, filter URLs,
  age and session formatting.
- Existing 250 backend tests, web tests, lint, typecheck, build, and route smoke
  remain green.

## 10. Known limitations

- The candidate scan is bounded; counts above 1,000 open issues or 1,000 open
  pull requests are reported as partial.
- Checks, mergeability, review state, and blocking relationships are not used
  because the persisted data is not reliable enough in this stage.
- Review actions and merges remain unsupported, as in the existing action
  contract.
- A session belongs to one browser profile and workspace; it is not shared
  across devices.
- Expired deferral rows are not garbage-collected automatically.
- The personal detail drawer is a non-modal panel with focus management; the
  nested GitHub action confirmation remains a native modal dialog.
