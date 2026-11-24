# Part 7C — Notification System & Event Delivery

**Status:** implemented on `feat/notification-system`. In-app delivery only.
Email, SMS, browser push, Slack, Discord, review actions, merges, AI, and
automatic retries of permanent action failures remain out of scope.

---

## 1. What was added

- Durable notification rows, per-recipient deduplication keys, read/read-all and
  soft dismissal.
- Workspace-scoped notification preferences with documented defaults.
- Notifications for terminal maintenance actions, including one accurate summary
  per bulk batch.
- Opt-in notifications for reliable GitHub activity already supported by the
  webhook pipeline.
- High-severity maintenance-attention transitions and resolution, backed by a
  small persisted transition ledger.
- A topbar notification center, a dedicated notification page, and a settings
  section, all reading the backend as the source of truth.
- Backend unit tests, PostgreSQL integration tests, SSR/pure frontend tests, and
  Chrome-based desktop/mobile verification.

No new Redis deployment, queue service, webhook pipeline, or microservice was
introduced. Notifications reuse PostgreSQL, the existing transactional outbox,
BullMQ, the existing worker process, and the existing note that authorization is
always re-checked by the destination.

---

## 2. Architecture

```text
Action worker ─┐
Webhook worker ├─→ OutboxEvent (event_type = notification.emit)
Attention scan ┘          │
                          ▼
               outbox dispatcher (existing)
                          │
                          ▼
              notifications BullMQ queue
                          │
                          ▼
              notification fan-out worker
              - validate event
              - resolve recipients
              - evaluate preferences
              - insert rows idempotently
                          │
                          ▼
                PostgreSQL notification rows
                          │
                          ▼
                 API ─→ browser polling
```

The notification queue is a fourth queue inside the existing worker process. It
isolates database-bound fan-out from long sync jobs without adding another
worker deployment. The API never imports queue producers.

### Why the outbox

The existing `OutboxEvent` table already provides durable intent, stable dedupe
keys, claim ownership, backoff, and dead-lettering. Part 7C adds one event type,
`notification.emit`, instead of introducing a second event store. Event payloads
are small and validated by `notificationEventSchema` in `@backtrack/shared`.

### Delivery guarantee

Processing is **at least once**, not exactly once. Notification persistence is
idempotent through `Notification.dedupeKey` plus `createMany({ skipDuplicates:
true })`. A queue retry, a redelivered webhook, or a repeated attention scan
converges on the same rows. A Redis job lost after the outbox row is marked
published is a limitation of the existing dispatcher for all event types; the
worker retry budget and idempotent inserts cover the normal failure modes. The
domain action is never rolled back because notification work failed.

---

## 3. Data model

Migration: `packages/database/prisma/migrations/20261124144149_part7c_notifications`

The migration is additive. It:

- creates `NotificationCategory`,
  `AttentionNotificationSubjectKind`, and `AttentionNotificationSeverity`;
- adds `Notification`, `NotificationPreference`, and
  `AttentionNotificationState`;
- adds `batchId`, `batchRequestedCount`, and `batchSkippedCount` to
  `maintenance_action` plus a `batchId` index;
- adds `attentionScannedAt` and a scheduling index to `repository`.

No column is dropped or rewritten.

### Notification

| Field | Purpose |
| --- | --- |
| `organizationId` | Workspace boundary; cascades with the organization. |
| `recipientUserId` | Session user who owns the row; cascades with the user. |
| `category` | `ACTION_COMPLETION`, `GITHUB_ACTIVITY`, `MAINTENANCE_ATTENTION`. |
| `type` | Stable event type such as `action.succeeded` or `attention.now`. |
| `title`, `body` | Concise display text, never a raw GitHub payload. |
| `readAt` | Null means unread; first read timestamp wins. |
| `dismissedAt` | Soft dismissal. The row and its dedupe key remain. |
| `repositoryId`, `issueId`, `actionId` | Optional links, `ON DELETE SET NULL`. |
| `metadata` | Bounded display snapshot (counts, URL, batch id, target kind). |
| `dedupeKey` | Globally unique per recipient and event. |

Indexes cover `(recipientUserId, organizationId, createdAt)`,
`(recipientUserId, organizationId, readAt)`, and the related-resource lookups.
Unread counts and chronological pages therefore use indexes; no per-row query
loads the related repository, issue, or action.

### NotificationPreference

One explicit override per `(organizationId, userId, category)`. Missing rows
fall back to defaults, so existing users need no backfill. Both keys cascade.

### AttentionNotificationState

Unique per `(repositoryId, subjectKind, subjectId)`. Stores severity, active
state, first/last detection, last high-severity transition, notification time,
resolution time, and a small number/title/URL snapshot for a resolution notice.
Soon/watch items are not persisted unless an item was previously high severity,
which keeps writes bounded.

---

## 4. Event sources

### A. Maintenance action completion

`apps/worker/src/processors/actions.processor.ts` marks an action terminal and
schedules one durable notification event. Notifications are generated only for
`SUCCEEDED` and `FAILED`.

- Single action: recipient is the actor. Title and body include action label,
  target number/title, repository, and a concise failure reason.
- Bulk: every per-target action receives the same deterministic `batchId`. When
  the last action reaches a terminal state, one summary is generated:
  succeeded, failed, and skipped. Partial success is explicitly titled “Bulk
  action finished with failures”.
- Skipped counts combine `batchRequestedCount - persistedActionCount` with the
  best-known `batchSkippedCount`, so targets skipped before a row existed are
  still visible.
- Reversal actions are ordinary actions and notify their actor too.

Notification scheduling is best effort relative to the action outcome. The
terminal state is written first; if the outbox insert fails, the action remains
terminal and the failure is logged. A successful GitHub write is never marked
failed because notification scheduling failed.

### B. GitHub activity

These events are emitted from the existing webhook processor after the existing
domain mutation succeeds:

- issue opened;
- pull request opened;
- issue comment created;
- pull request review submitted;
- pull request review comment created.

The event carries IDs plus the delivery id, not the webhook body. The worker
re-reads the persisted local issue/comment/review for display text. Duplicate
deliveries cannot create a second notification because the outbox dedupe key
includes the delivery id and the recipient key includes the event key.

Events the existing pipeline does not support are not notified. In particular,
no notification is produced for every push or label edit.

### C. Maintenance attention

The deterministic Part 6 attention engine now lives in
`packages/shared/src/attention.ts`; the API and worker import the same code.
`packages/database` stores only transition state.

`scan-attention` runs every six hours on the `notifications` queue. It scans a
bounded, least-recently-scanned batch of active repositories, computes attention
from the same persisted rows as the API, and compares the result with state:

- an item becoming or escalating to `now` emits one `attention.now` event;
- an unchanged `now` item emits nothing;
- a previously-notified item that clears emits one `attention.resolved` event;
- soon/watch items with no notification history are not persisted and cannot
  generate noise.

Attention scoring and rule thresholds were not changed. Health-score decline
notifications were deliberately deferred because the existing snapshot pipeline
has no durable per-workspace transition ledger and a naive daily comparison
would produce noise. The smallest safe extension was attention transition
state, which this phase implements.

---

## 5. Recipient selection and preferences

Recipient identity always comes from the backend user id attached to a known
event; the client never supplies it.

| Category | Default | Recipients |
| --- | --- | --- |
| `action_completion` | On | The actor who requested the action or bulk batch. |
| `github_activity` | Off (opt-in) | Workspace members with an explicit enabled preference, excluding a member whose connected GitHub account is the event actor. |
| `maintenance_attention` | On for owner/admin, off for member | Workspace members whose effective preference is enabled. |

The GitHub actor exclusion uses the Better Auth `account` row with
`providerId = "github"` and the sender's numeric GitHub id. If no account is
mapped, no exclusion is needed.

Preferences are workspace-specific. This matches the existing workspace-centric
account model and avoids a second global/workspace scope with no product
requirement. They are applied server-side before persistence. Changing a
preference never changes whether an action executes.

Settings UI uses optimistic display with a serialized per-category save loop:
the latest desired value is always the one eventually sent, a stale response is
not adopted, and a failed save falls back to the persisted value.

---

## 6. Deduplication

| Layer | Key |
| --- | --- |
| Action outbox event | `notification:action:<actionId>` |
| GitHub outbox event | `notification:github:<deliveryId>:<activity>` |
| Attention outbox event | `notification:attention:<stateId>:<transition>:<transitionKey>` |
| Single action row | `<outbox event key>:user:<userId>` |
| Bulk summary row | `notification:action-batch:<batchId>:user:<userId>` |
| Attention row | `<event key>:user:<userId>` |

`Notification.dedupeKey` is unique and inserts use `skipDuplicates`. Concurrent
fan-out jobs can therefore race safely: the database accepts exactly one row per
recipient/event.

---

## 7. API

All routes are under `/api/v1/workspaces/:organizationId`, require a Better Auth
session, and verify membership before scoping every query to the session user.

```text
GET    /notifications?category=&state=all|unread|read&cursor=&limit=
GET    /notifications/unread-count
GET    /notifications/preferences
PATCH  /notifications/preferences          { category, enabled }
POST   /notifications/read-all
PATCH  /notifications/:notificationId/read
DELETE /notifications/:notificationId
```

- `limit` is bounded to 1–50 (default 20).
- Pagination is cursor-based on `(createdAt, id)` descending. The cursor is an
  opaque base64url pair and invalid cursors return 400.
- Category and read-state filters are validated with Zod.
- Dismissed rows are excluded from listing and unread counts.
- Mark-read is idempotent and returns the authoritative unread count.
- Mark-all returns the number updated and an unread count of zero.
- Dismiss is soft and idempotent.
- Cross-user ids return 404; non-members receive 403; a member cannot see or
  mutate another member's rows.
- Related repositories, issues, and actions are joined in the list query. The
  metadata serializer bounds depth, key count, array length, and string length.
- No worker error, token, webhook body, or private payload is exposed.

### DTO (abridged)

```json
{
  "id": "…",
  "category": "action_completion",
  "type": "action.succeeded",
  "title": "Close issue succeeded",
  "body": "#42 Fix login in acme/repo.",
  "read": false,
  "readAt": null,
  "createdAt": "…",
  "repository": { "id": "…", "name": "repo", "fullName": "acme/repo", "availability": "AVAILABLE", "isArchived": false, "htmlUrl": "…" },
  "issue": { "id": "…", "kind": "issue", "number": 42, "title": "Fix login", "htmlUrl": "…", "state": "OPEN" },
  "action": { "id": "…", "status": "succeeded", "targetNumber": 42, "targetTitle": "Fix login" },
  "metadata": { "targetKind": "issue", "targetUrl": "…" }
}
```

If a related row was removed, the relation is null and the stored small snapshot
still renders a useful card. Navigation falls back to the repository or is
omitted.

---

## 8. Frontend

### Topbar

`NotificationCenter` adds a bell, backend unread badge (capped at `99+`), a
loading/empty/error state, recent rows, per-row read/dismiss, mark-all, and links
to the full page and preferences. On mobile it is a viewport-constrained fixed
panel; on desktop it anchors under the bell. Clicking a row marks it read through
the API before navigation.

### Notification page

`/[workspace]/notifications` supports all/unread/read filters, category
filtering, cursor “load more”, refresh, mark-all, per-row dismiss, and
navigation to:

- the internal action detail for action results;
- the batch-filtered workspace action history for bulk summaries;
- the exact GitHub issue/PR/comment for GitHub activity;
- repository issue/PR lists for attention items;
- the repository page as a fallback.

Unread rows use a subtle blue surface and dot; read rows are neutral. Missing
targets render as non-clickable cards rather than broken links.

### Polling

`notification-store.ts` is one module-level store per `(userId, workspace)`:

- polls unread count every 30 seconds while subscribed;
- skips polling while the tab is hidden and refreshes on visibility if stale;
- never overlaps requests for the same key;
- refreshes the recent list when the dropdown opens and when its count changes;
- broadcasts server-confirmed read/read-all/dismiss mutations so the topbar and
  full page cannot disagree.

No WebSocket or SSE transport was added.

---

## 9. Retry and failure behavior

- Action terminal writes are authoritative. Outbox scheduling is attempted in
  the terminal transaction; if it fails, a status-only write still completes and
  the scheduling failure is logged.
- Webhook notification scheduling is in the same transaction as marking the
  delivery processed. If it fails, the existing webhook processor retries the
  idempotent delivery.
- The outbox dispatcher retries notification publication with the existing
  exponential backoff and terminal failure budget.
- The notification worker retries database failures with the queue’s normal
  backoff. Malformed stored events are logged and skipped; they cannot block
  unrelated jobs.
- Attention scans write state and events in one repository transaction. A crash
  rolls both back and the next retry recomputes the same transition.
- Notification failures never change the outcome of the GitHub action.

---

## 10. Security and abuse prevention

- Recipient comes only from the session. No client-supplied recipient field.
- Membership is verified before every notification query; rows are additionally
  filtered by `recipientUserId`.
- A notification never grants access. Destination pages perform their own
  authorization; action detail uses the existing workspace-scoped action read.
- Cross-user mark-read/dismiss returns 404, not an existence leak.
- Related rows use `SetNull`; stale rows cannot point at a reassigned object.
- Dedupe keys are stable; concurrent creation is resolved by the unique index.
- Metadata is bounded and contains no tokens, GitHub payloads, or internals.
- Pagination is bounded and cursor-validated.
- GitHub activity is opt-in and actor-excluded where identity mapping exists.
- Attention notifications are transition-based, not recalculation-based.

---

## 11. Verification

Executed locally against a disposable PostgreSQL 18 cluster on port 55432 and a
disposable Redis on port 56379:

- `pnpm lint` — pass.
- `pnpm typecheck` — pass.
- `pnpm build` — pass; the new `/[workspace]/notifications` route is emitted.
- `pnpm --filter @backtrack/server test:unit` — 58 pass, 3 Redis-backed skipped
  in unit mode (integration mode runs them).
- `pnpm --filter @backtrack/server test:integration` with `REQUIRE_INTEGRATION=1`
  — 213 pass, 0 fail, including the notification API/worker suite.
- `pnpm --filter @backtrack/web test` — 8 pass.
- Route smoke test — covered by CI; the authenticated notification route is
  dynamic and covered by the browser run below.

Chrome 157 headless against the production build, using a real session cookie:

- desktop 1440×900 notification page and dropdown: no horizontal overflow;
- dropdown rect: `left 817.98`, `right 1197.98`, viewport 1440;
- mark-all from the dropdown cleared the badge and synchronised the full page;
- action notification navigated to the internal action detail;
- GitHub activity preference toggled from off to on and remained on after a
  full reload;
- mobile 390×844: no horizontal overflow; dropdown rect
  `left 12`, `right 378`, viewport 390;
- a newly processed action notification appeared after the 30-second poll
  (29,027 ms) and rendered after list refresh;
- no console errors or uncaught exceptions.

---

## 12. Migration and deployment

- Existing migrations before this phase: 9.
- New migration: `20261124144149_part7c_notifications` (1).
- The chain was applied from a clean schema (`DROP SCHEMA public; CREATE SCHEMA
  public;`) and passed.
- Migration is additive only. No existing columns or rows are rewritten.
- Deploy order:
  1. apply the migration with the normal `prisma migrate deploy`;
  2. deploy the API, worker, and web build together;
  3. restart the worker so the `notifications` queue and `attention-scan`
     scheduler are registered.
- No new environment variables are required.
- The first attention scan may create historical `now` notifications for items
  that already qualify. This is a one-time transition from “no state” to
  “currently high severity”. It is bounded by workspace preferences and item
  count.

---

## 13. Known limitations

- In-app only. No email, browser push, Slack, Discord, SMS, or webhook delivery.
- At-least-once event processing, not exactly once. A permanently lost queue job
  after outbox publication is not automatically recreated outside the existing
  retry budget.
- GitHub activity notifications require an explicit opt-in; with no connected
  GitHub account mapping, the event actor cannot be excluded automatically.
- Review actions, merges, and automatic retry of permanent action failures remain
  out of scope.
- Health-score decline notifications are deferred; attention transitions are
  implemented instead.
- Attention scan is bounded to 25 repositories per six-hour sweep, rotating by
  `attentionScannedAt`. Very large installations may observe up to a sweep or two
  of latency for a new high-severity item.
- Notifications are not exported or retained by a configurable policy yet.
- Bulk summaries link to the filtered action history rather than an individual
  action detail because the batch is intentionally represented once.

---

## 14. One complete journey

1. A user clicks **Close issue** in the issue table.
2. `POST /api/v1/workspaces/:organizationId/repositories/:repositoryId/actions`
   validates membership, target state, permissions, rate limit, and idempotency.
   `actions/service.ts` writes a `MaintenanceAction` and an `OutboxEvent` in one
   transaction, then returns 202.
3. The outbox dispatcher claims the row and enqueues `execute-github-action`.
4. `actions.processor.ts` claims the action, re-checks repository/installation
   state and target freshness, calls GitHub, and marks the row `SUCCEEDED`. In
   the same terminal transaction it upserts a `notification.emit` event with key
   `notification:action:<actionId>`.
5. The dispatcher enqueues `process-notification-event` on the `notifications`
   queue with a stable job id.
6. The notification worker re-reads the action, confirms a terminal state,
   evaluates the actor's `action_completion` preference, and inserts one
   notification with dedupe key `notification:action:<actionId>:user:<userId>`.
7. The browser store's 30-second poll calls the unread-count endpoint. The badge
   changes from 0 to 1. Opening the bell fetches the recent list and shows
   “Close issue succeeded”.
8. The user clicks the row. The UI marks it read through the API, the backend
   returns the new unread count, the shared store broadcasts the mutation to every
   mounted view, and the link opens `/[workspace]/actions/[actionId]`.
9. That action detail page independently verifies workspace membership and loads
   the audit row. The notification itself granted no access.
