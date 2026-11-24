# Part 7A — Write-Safe Triage

**Status:** implemented and merged. No notifications, saved views, AI, or review
actions are included in Part 7A. Part 7B adds saved views, workspace action
history, completion tracking, and bulk issue triage on the same action
foundation; see [`part7b-triage-productivity.md`](./part7b-triage-productivity.md).

---

## 1. What existed before this phase

- Authenticated workspaces, repository scoping, installations, and read APIs.
- Server-owned health and attention read models (Part 6).
- Issue and pull-request lists with URL filters and pagination.
- A GitHub App configured **read-only** for Metadata, Issues, Pull Requests, and
  Contents.
- A durable PostgreSQL outbox, BullMQ queues, and a worker that owns all
  synchronization and external GitHub work.

There was no write endpoint, no action audit, no idempotency contract, and no
confirmation UI.

---

## 2. Architecture

```
Browser
  │  POST action + Idempotency-Key
  ▼
API (Express)
  │  auth + workspace membership + repository scope
  │  target type/state validation + expected-state check
  │  installation permission check
  │  rate limit (30 actions / user / minute)
  │  one transaction:
  │    MaintenanceAction (PENDING)
  │    OutboxEvent (github.action.requested)
  ▼
PostgreSQL
  ▲
  │  outbox dispatcher (worker, every 15s)
  ▼
BullMQ github-sync queue (job id action-<actionId>)
  ▼
Action processor
  │  claim PENDING/RUNNING-stale row
  │  re-check installation/repository/target/permissions
  │  one idempotent GitHub request
  │  record SUCCEEDED or FAILED
  ▼
MaintenanceAction (audit + status)
```

The HTTP request never calls GitHub. It records durable intent and returns 202.
The worker performs the external write and records the outcome.

### Why reuse the existing outbox/worker

- The API can accept actions while Redis is down; the outbox recovers.
- A crash between the HTTP commit and queue publication cannot lose the action.
- Queue job ids derive from the action id, so redelivery cannot execute the same
  action twice.
- GitHub rate limiting, retries, and client construction already live in the
  worker.

No new queue, Redis instance, or background service was introduced.

---

## 3. Supported actions

All actions require `issues: write`. Pull-request close/reopen is performed
through the issue conversation endpoint, so it does **not** require
`pull_requests: write`.

| Action | Target | GitHub call | Reversible |
| --- | --- | --- | --- |
| `issue.close` | Issue | `PATCH /issues/:number {state:"closed"}` | Yes → `issue.reopen` |
| `issue.reopen` | Issue | `PATCH /issues/:number {state:"open"}` | Yes → `issue.close` |
| `issue.assign` | Issue | `POST /issues/:number/assignees` | Yes → `issue.unassign` |
| `issue.unassign` | Issue | `DELETE /issues/:number/assignees` | Yes → `issue.assign` |
| `issue.add_label` | Issue | `POST /issues/:number/labels` | Yes → `issue.remove_label` |
| `issue.remove_label` | Issue | `DELETE /issues/:number/labels/:name` | Yes → `issue.add_label` |
| `pull.close` | Pull request | `PATCH /issues/:number {state:"closed"}` | Yes → `pull.reopen` |
| `pull.reopen` | Pull request | `PATCH /issues/:number {state:"open"}` | Yes → `pull.close` |

### Deliberately not implemented

- **Approve / request changes.** Requires `pull_requests: write`, creates review
  events, and has no reliable automatic reversal.
- **Merge.** Irreversible and outside the product's triage scope.
- **Commenting.** Not an attention decision and needs abuse controls.
- **Bulk actions.** Deferred until single actions are proven.
- **Delete/transfer.** Destructive and outside scope.

Undo is only advertised for the actions above. A reversal is a new audited
action linked by `undoOfActionId`; it is not a local rollback. It can still fail
if the external state changed, permissions were revoked, or GitHub rejects it.

---

## 4. GitHub permissions

Required for this phase:

| Permission | Access | Purpose |
| --- | --- | --- |
| Metadata | Read | Repository discovery |
| Issues | **Read and write** | Close/reopen, assignees, labels, PR conversation state |
| Pull requests | Read | Reviews and PR metadata |
| Contents | Read | Commit metadata |

The current App documentation and configuration are read-only. Until an owner
changes the App permission to **Issues: Read and write** and accepts the new
permissions, every capability is returned as unavailable with a printed reason.
Backtrack does not attempt an action it knows it cannot perform.

Permissions are stored on the installation (`permissions`,
`permissionsUpdatedAt`) from:

- the installation callback (GitHub's verified installation response),
- `installation` webhooks (`created`, `unsuspend`, `new_permissions_accepted`),
- a capability read when the stored value is missing or older than five minutes.

If GitHub cannot be reached for a refresh, the stored value is used and marked
stale. Missing permissions never silently become write access.

---

## 5. API contracts

All paths require a Better Auth session. Responses use
`{ "success": true, "data": ... }`.

### `GET /api/v1/workspaces/:organizationId/repositories/:repositoryId/actions/capabilities`

```json
{
  "repository": { "id": "...", "name": "tideway", "fullName": "harbor-labs/tideway" },
  "installation": {
    "status": "ACTIVE",
    "permissionsKnown": true,
    "permissionsStale": false,
    "permissionsUpdatedAt": "2026-11-24T02:00:00.000Z",
    "permissions": { "issues": "write", "metadata": "read" }
  },
  "requiredPermission": "issues: write",
  "actions": [{
    "action": "issue.close",
    "label": "Close issue",
    "available": true,
    "reason": null,
    "reversible": true
  }]
}
```

Unavailable reasons include missing permission, suspended/removed installation,
unavailable/archived repository, or stale/unknown permissions.

### `POST .../actions`

Required header: `Idempotency-Key: <8–128 chars, letters/numbers/._:->`.

```json
{
  "action": "issue.close",
  "targetType": "issue",
  "number": 101,
  "expectedState": "open",
  "expectedUpdatedAt": "2026-11-24T02:00:00.000Z"
}
```

Payload-specific fields:

- `issue.assign` / `issue.unassign`: `login`
- `issue.add_label` / `issue.remove_label`: `label`

Responses:

- `202 Accepted` — a new action was queued. `data` is the action record.
- `200 OK` — the same idempotency key and identical request already exist;
  `meta.replayed` is true and the original record is returned.
- `400` — missing/invalid idempotency key, invalid body, missing login/label.
- `401` / `403` — no session / not a workspace member.
- `404` — repository, issue, or pull request not found.
- `409` — invalid state, stale expected state, missing GitHub permission,
  unavailable repository, idempotency conflict.
- `429` — more than 30 actions by one user in one workspace in 60 seconds.

### `GET .../actions?number=&limit=&offset=`

Newest-first audit list. `limit` 1–100, default 25; `offset` max 100,000.
`number` filters to one conversation. `hasMore` is returned.

### `GET .../actions/:actionId`

One audit record, including actor, request payload, result, error, timestamps,
`undoAvailable`, `undoOfActionId`, and `undoneByActionId`.

### `POST .../actions/:actionId/undo`

Required `Idempotency-Key`. Creates the inverse action only when:

- the original is `SUCCEEDED`,
- the original is reversible,
- no pending/running/succeeded reversal already exists.

Returns 202/200 with the reversal action. The reversal is linked to the original
and appears in history.

### Action record shape

```json
{
  "id": "...",
  "status": "pending | running | succeeded | failed",
  "action": "issue.close",
  "label": "Close issue",
  "targetType": "issue",
  "repository": { "id": "...", "name": "tideway", "fullName": "harbor-labs/tideway" },
  "target": {
    "issueId": "...", "number": 101, "title": "...",
    "htmlUrl": "https://github.com/...", "stateAtRequest": "open"
  },
  "actor": { "id": "...", "name": "Priya" },
  "request": {},
  "result": { "state": "closed", "noop": false },
  "error": null,
  "reversible": true,
  "undoAvailable": true,
  "createdAt": "...", "startedAt": "...", "completedAt": "..."
}
```

The target title/state are snapshotted at request time so history stays readable
after edits.

---

## 6. Safety and authorization

1. **Session and membership** are checked on every route; the service re-checks
   workspace membership and constrains the repository by `(id, organizationId)`.
2. **Repository scope** is resolved from the path and never trusted as a
   tenant identifier alone.
3. **Installation permission** must be `issues: write`; capability and worker
   both enforce it.
4. **Payloads** are validated by a discriminated Zod union.
5. **State guards:** close only from open, reopen only from closed, merged PRs
   cannot be reopened, and the target type must match the issue/PR row.
6. **Stale detection:** the confirmation supplies the current state and update
   timestamp. The API rejects mismatches; the worker re-checks local state before
   execution. GitHub is read immediately before state changes, so an externally
   closed issue becomes a successful no-op instead of a duplicate write.
7. **Idempotency:** a unique `(organizationId, idempotencyKey)` row, plus a
   stable outbox key and queue job id. Duplicate HTTP submissions replay the
   original action. Duplicate queue deliveries see a terminal row and exit.
8. **Rate limiting:** 30 actions per user per workspace per minute, enforced by a
   database count. This is deliberately simple and multi-instance-safe.
9. **Retries:** transient GitHub failures reset the action to PENDING and let
   BullMQ's bounded exponential backoff retry. Permanent 401/403/404/409/422
   failures are recorded as FAILED and not retried.
10. **Audit:** every attempt and outcome is persisted; actions are never deleted.
11. **No secrets:** request payloads contain only action code, login, or label.
    Tokens are minted per installation in the worker and never persisted.
12. **No accidental one-click destruction:** the UI requires opening a menu,
    selecting an action, reading the expected result, and confirming.

---

## 7. Frontend

The existing issue and pull-request tables gain a **Triage** menu on repository
pages. Workspace-wide queues remain read-only because capabilities are
repository-scoped; following a repository link opens the actionable view.

The native `<dialog>` flow:

1. Shows repository, target, current state, available actions, and reasons for
   disabled actions.
2. Selecting an action shows its expected result and asks for a login/label when
   needed.
3. `Confirm action` is the only path that submits.
4. The dialog shows `pending`, `running`, `succeeded`, or `failed`; it polls the
   action resource for up to 20 seconds.
5. Success refreshes the server view. Undo is offered only when the API says the
   original succeeded and has no reversal.
6. Recent actions for that conversation are listed with actor, relative time,
   status, and undo availability.

No page layout or design token was changed. The menu uses the existing button,
tag, field, and dialog treatments.

---

## 8. Database changes

Migration: `20261124024623_part7_safe_actions`.

- `GitHubInstallation.permissions` (JSONB, nullable)
- `GitHubInstallation.permissionsUpdatedAt` (timestamp, nullable)
- Enums `GitHubActionType`, `GitHubActionTargetType`, `GitHubActionStatus`
- `maintenance_action` table with:
  - organization/repository composite FK,
  - actor FK,
  - target snapshot columns,
  - unique `(organizationId, idempotencyKey)`,
  - request/result/error JSON,
  - expected state/timestamp,
  - status/timestamps,
  - `undoOfActionId`.

The migration is additive. It does not backfill, rewrite, or delete existing
rows. Nullable installation permissions keep existing installations valid; their
actions remain disabled until permissions are refreshed.

### Deployment

The shared database still needs the six Part 6 pending migrations before this
one. Do not apply this migration automatically. Follow the Part 6 rehearsal
procedure (`docs/part6-backend-intelligence.md`, §7), then apply migrations in
order. This migration has no destructive data-repair step; the main risks are
lock time on a large `github_installation` table and the enum/table creation.
Use a restorable backup or branch and deploy during a controlled window.

---

## 9. Tests

Added:

- `test/actions-policy.test.ts` — action mappings, target class, reversals,
  capability gating, state transitions, stale checks, payload requirements,
  result copy.
- `test/actions-api.test.ts` — capabilities, auth/membership, idempotency replay
  and conflict, stale state, audit list/detail, undo-before-success rejection,
  successful execution through an injected GitHub client, linked reversal,
  missing permission, external 403 failure, transient retry then final failure,
  target changed after confirmation.

Local verification (disposable PostgreSQL with all eight migrations):

```bash
pnpm lint
pnpm typecheck
pnpm build
pnpm --filter @backtrack/web test
pnpm --filter @backtrack/server test:unit
TEST_DATABASE_URL=... TEST_REDIS_URL=... REQUIRE_INTEGRATION=1 \
  pnpm --filter @backtrack/server test:integration
```

Browser verification: issue and pull-request Triage dialogs, disabled reasons,
expected-result copy, confirmation, queued state, and action history at 1440px.
The full integration suite passed with 191 tests. All eight migrations were also
applied from scratch to a second disposable database to verify the migration
chain. CI runs the complete matrix against PostgreSQL and Redis.

---

## 10. Known limitations

1. Outbox dispatch runs every 15 seconds, so an action can stay pending for up
   to that long before the worker starts. The UI polls.
2. Local issue/label/assignee state updates when the GitHub webhook arrives, not
   immediately after a successful action. The dialog says so.
3. The worker's local stale check cannot see an external GitHub edit that has
   not yet been delivered by webhook. State-changing calls re-read GitHub and
   no-op when the desired state already holds; this narrows but does not
   eliminate the race.
4. Undo is a new action, not a transaction rollback. It can fail if the external
   state or permissions changed.
5. Review actions are intentionally absent. Adding them requires
   `pull_requests: write`, an explicit product decision, and a different
   confirmation model.
6. Workspace-wide queues do not show Triage menus; actions are repository-page
   only.
7. Rate limiting is a database count, not a distributed token bucket. It is safe
   across instances but adds one query per action.
8. No bulk action, scheduled action, or notification on action completion.
9. Action rows are retained indefinitely; a retention policy is future work.
10. The GitHub App must be changed manually in GitHub settings; code cannot grant
    itself `issues: write`.

---

## 11. Recommended next phase

**Part 7B — saved views and action completion feedback**:

1. Saved, shareable triage views with URL persistence.
2. Action completion notifications (polling or SSE) and a workspace action log.
3. Bulk actions with per-item confirmation and partial-failure reporting.
4. Review actions only after a product decision on permission scope, audit, and
   non-reversible review events.
5. Retention policy for audit rows.

Notifications, AI, and saved views remain out of scope for Part 7A.
