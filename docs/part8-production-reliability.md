# Stage 8: Production reliability

Stage 8 preserves the existing PostgreSQL inbox/outbox and BullMQ worker architecture. It adds reconciliation for ambiguous GitHub writes, fencing for recovered action attempts, durable notification failure metadata, and narrowly scoped operational recovery.

## Failure semantics

### GitHub actions

Every execution attempt reads the GitHub conversation before writing. Open/close, assignees, and labels are compared with the requested result. If a previous write was applied but its response was lost, the retry returns a reconciled no-op instead of repeating the mutation.

A transient failure that exhausts the bounded job budget is stored as `GITHUB_OUTCOME_UNKNOWN`. This does not assert that GitHub rejected the write: the response may have been lost after the write committed. An owner/admin can queue reconciliation through the recovery endpoint. A fresh action attempt must pass the normal confirmation/state validation.

Each claimed action execution has an `executionToken`. Terminal and retry updates must match that token, so a worker that stalled past the stale-running threshold cannot overwrite the result of a newer recovered execution.

### Notifications

Notification processing remains independent of action and sync outcomes. Recipient dedupe keys still make fan-out idempotent. When the final BullMQ attempt fails, the durable outbox row receives `processingError` and `failedAt`; diagnostics do not depend solely on Redis failed-job retention.

Recovery clears the processing failure, reclaims the same durable event, and gives it a new queue generation. Reprocessing the event does not duplicate recipient rows.

## Operational API

All endpoints require an authenticated workspace **owner or admin**. Organization membership and resource ownership are checked independently. No event payload, token, upstream response body, or internal error message is returned.

- `GET /api/v1/workspaces/:organizationId/operations/status`
  - pending/running/stale-running/failed action counts;
  - pending, dispatch-failed, and processing-failed notification counts;
  - recent failed resource IDs and safe action error codes.
- `POST /api/v1/workspaces/:organizationId/operations/actions/:actionId/recover`
  - accepts only `GITHUB_OUTCOME_UNKNOWN`, `OUTBOX_FAILED`, or expired-running actions;
  - resets the action and outbox claim in one transaction;
  - records `recoveredByUserId`, `recoveredAt`, and increments `recoveryCount`.
- `POST /api/v1/workspaces/:organizationId/operations/notifications/:eventId/recover`
  - accepts only dispatch-failed or processing-failed notification events;
  - atomically reclaims the event and records operator metadata.

Recovery returns `202` when queued and `409` when work is active or ineligible. Retry a conflicting request after the current claim completes or its two-minute lease expires. Permanent permission, not-found, target-type, and stale-state failures are not recoverable through this API; create a new validated action instead.

`GET /api/v1/health` is public and checks PostgreSQL reachability. It returns `503` when the database is unavailable. It deliberately does not expose queue contents or workspace diagnostics.

## Recovery procedure

1. Open the protected operational status endpoint and identify the failed resource.
2. Check the action history or notification event before recovery. Do not manually repeat a GitHub mutation.
3. For `GITHUB_OUTCOME_UNKNOWN`, queue action recovery. The next worker attempt reads GitHub and converges to the requested state.
4. For failed notification processing, correct the underlying database/dependency problem first, then queue notification recovery.
5. Poll operational status and action history. A successful recovery is recorded in the durable rows; repeated recovery of active work is rejected.
6. If a dispatcher crashes after recovery is committed, its claim expires and the normal outbox sweep retries it. No manual SQL reset is required.

## Deployment and rollback

The Stage 8 migration is additive: nullable columns, a defaulted counter, and indexes. It does not rewrite or delete existing durable events/actions.

Deploy in this order:

1. Back up PostgreSQL using the normal production procedure.
2. Apply migrations with `prisma migrate deploy` against the intended database.
3. Deploy API and worker artifacts together. New workers require the added columns.
4. Run database migrations exactly once per environment, not once per replica.
5. Start workers and verify queue readiness, outbox dispatch, and API health.

Rollback requires care: old application builds do not understand the new fencing and processing-failure fields. Roll back application code only after stopping recovery activity; do not drop the added columns as part of an application rollback. Reverse/data-destructive migrations are not supplied.

## Verification

Use disposable infrastructure only:

```sh
TEST_DATABASE_URL=postgresql://postgres:backtrack@127.0.0.1:55432/backtrack \
TEST_REDIS_URL=redis://127.0.0.1:56379 \
REQUIRE_INTEGRATION=1 pnpm --filter @backtrack/server test
```

The reliability tests cover lost GitHub responses, case-insensitive assignee/label reconciliation, bounded retry exhaustion, stale-worker fencing, notification retry persistence and idempotent recovery, tenant isolation, owner/admin authorization, permanent-failure rejection, and live health checks.

No new service, frontend surface, notification channel, or production/shared database is required.
