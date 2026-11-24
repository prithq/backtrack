# Backtrack — GitHub data pipeline (Part 3)

This document covers the ingestion pipeline: webhook receipt, the transactional
outbox, background workers, historical/incremental synchronization, and
deterministic maintenance metrics.

Part 1/2 behaviour is preserved. Nothing here changes the authentication model or
the existing GitHub App installation flow.

---

## 1. Process topology

```
GitHub ──► API (Express)                      Worker (separate process)
           POST /api/v1/github/webhooks        ├─ github-webhooks   queue
             • verify HMAC over raw bytes      ├─ github-sync       queue
             • write WebhookDelivery           └─ repository-metrics queue
             • write OutboxEvent
             • commit, then respond 2xx        Job Schedulers (stable ids):
                        │                        • outbox-dispatch      every 15s
                        ▼                        • repository-reconcile every N h
                PostgreSQL outbox                • metrics-daily        02:15 UTC
                        │                        • payload-retention    03:45 UTC
                        └──────► Redis ──────────┘
```

**The API never talks to Redis.** Accepted webhooks are durable in PostgreSQL
before any 2xx response, so a Redis outage delays processing but cannot lose an
accepted delivery. The worker fails fast at startup if Redis is unreachable.

---

## 2. Local infrastructure

### Redis

```bash
docker compose up -d redis     # starts only Redis, on 127.0.0.1:6379
docker compose ps
docker compose logs -f redis
docker compose down            # stop, keep the volume
docker compose down -v         # stop and delete the Redis data volume
```

The compose project is named `backtrack-infra` and contains **only** Redis. Your
PostgreSQL container/database is separate: this compose file will not create,
modify or remove it.

`REDIS_URL` defaults to `redis://localhost:6379`.

### Environment

```bash
DATABASE_ADAPTER=neon          # default; production
# DATABASE_ADAPTER=postgres    # local PostgreSQL / integration tests
REDIS_URL=redis://localhost:6379
```

`DATABASE_ADAPTER` is explicit and is never inferred from the connection string.
Migrations always use `DIRECT_URL` through `prisma.config.ts` and are unaffected
by this setting.

### Starting the processes

```bash
pnpm --filter @backtrack/server dev    # API
pnpm --filter @backtrack/worker dev    # worker (requires Redis)
```

The worker's startup order is: Redis ping → PostgreSQL `SELECT 1` → scheduler
registration → worker start. A failure at any step logs an actionable message and
exits non-zero.

---

## 3. Database migrations

The Part 3 migrations are additive:

```
packages/database/prisma/migrations/20261116120000_part3_github_pipeline/
packages/database/prisma/migrations/20261118120000_repair2_reconciliation_fairness/
packages/database/prisma/migrations/20261118120100_repair2_review_sync_state/
packages/database/prisma/migrations/20261119120000_repair21_reconciliation_active_run/
packages/database/prisma/migrations/20261119120100_repair21_review_retry_state/
```

```bash
pnpm db:validate                     # schema is valid
pnpm --filter @backtrack/database db:generate
DIRECT_URL="postgresql://…/scratch" \
  pnpm --filter @backtrack/database exec prisma migrate deploy
```

**The Part 3 migration has deliberately not been applied to the Neon database.**
Applying it is a separate, explicit decision. Never run `prisma migrate reset`,
`prisma db push`, or any destructive command against a shared database.

The Repair 2.1 migrations are additive:

- `20261119120000_repair21_reconciliation_active_run` adds the nullable
  `sync_run.activeReconciliationKey` column and a unique index. The migration
  first fails any pre-existing duplicate active reconciliation runs (keeping the
  newest), so the index build succeeds. The `UPDATE` and `CREATE UNIQUE INDEX`
  take table-level write locks for the duration; the affected tables hold one
  active run per repository, so this is a short operation. Rollback: drop the
  unique index and column; no domain data is removed.
- `20261119120100_repair21_review_retry_state` adds four nullable/defaulted
  columns to `pull_request`. It performs no table rewrite and no backfill,
  because existing dirty/failed PRs are retried immediately by default. Rollback:
  drop the four columns.

---

## 4. GitHub App configuration (manual, on GitHub)

Code cannot change these; they must be set in the GitHub App settings.

### Permissions

Part 3 ingestion needs read access only. Part 7A adds optional triage actions
that require Issues write; the capability API disables actions when it is absent.

| Permission    | Required access | Used for |
| ------------- | --------------- | -------- |
| Metadata      | Read-only | Repository discovery, identifiers |
| Issues        | Read for ingestion; **Read and write** for triage actions | Issues, comments, close/reopen, assignees, labels |
| Pull requests | Read-only | PRs, reviews, review comments |
| Contents      | Read-only | Commit metadata |

If the App remains read-only, Backtrack still reads and displays data and shows
every triage action as unavailable with the missing permission. See
[`part7-safe-triage.md`](./part7-safe-triage.md).

### Webhook subscriptions

Subscribe **only** to the events that are implemented:

```
installation
installation_repositories
issues
issue_comment
pull_request
pull_request_review
pull_request_review_comment
label
milestone
push
```

Unsubscribing from an event is safe: nothing crashes, but the corresponding data
will only update on the next reconciliation.

### Webhook URL

```
https://<your-public-host>/api/v1/github/webhooks
```

GitHub requires a **publicly reachable HTTPS** endpoint. `localhost` is not
reachable from GitHub. For local development use a tunnel (ngrok, cloudflared,
Tailscale Funnel, or similar) and set the tunnel's public URL as the webhook URL.
Do not commit a tunnel domain — it is machine-specific.

Set the same value as the App's webhook secret in `GITHUB_WEBHOOK_SECRET`. If the
secret is unset, the endpoint returns `503` rather than accepting unverified
deliveries.

### Signature verification

The route is mounted **before** `express.json()` and buffers the raw request
bytes itself. Verification uses `X-Hub-Signature-256` and `crypto.timingSafeEqual`
over those exact bytes. A reserialized body is never verified, and unverified
bytes never reach the parser, the database, or the logs.

---

## 5. Webhook flow

1. Verify the signature over the raw body.
2. Validate `X-GitHub-Delivery` (UUID) and `X-GitHub-Event`.
3. Validate the payload envelope.
4. In **one transaction**: insert `WebhookDelivery` (unique on delivery id) and
   its `OutboxEvent`.
5. Respond `202` (`200` for a duplicate).

Properties:

- **Duplicates**: the unique delivery id makes redelivery a no-op. GitHub gets a
  2xx so it stops retrying.
- **Unknown events/actions**: persisted as `IGNORED` with a reason, and never
  dispatched. Nothing crashes.
- **Unlinked repositories**: processed as `IGNORED` — the delivery is recorded but
  no domain data is written.
- **Database failure**: the request fails with 5xx so GitHub retries.
- **Redis failure**: irrelevant to this path by design.

---

## 6. Outbox dispatch and idempotency

The dispatcher claims due `PENDING` rows with a conditional update
(`status` + `lockedAt`), so concurrent dispatchers cannot claim the same row. A
stale lock (crashed dispatcher) is reclaimable after the lock TTL. Each claim
sweep uses a unique owner token (`dispatcher:<pid>:<uuid>`).

After `queue.add` succeeds the row is marked `PUBLISHED`. If the process crashes
between those two steps, the job is re-submitted with the **same stable job id**,
so BullMQ deduplicates it and the processor is idempotent anyway.

Every state transition (`markOutboxPublished`, `failOutboxEvent`,
`releaseOutboxForRetry`) is conditional on the row still carrying the caller's
owner token and exact lock timestamp. A dispatcher that stalls past the lock TTL
therefore cannot release a newer claim, mark another worker's row published, or
increment its attempt counter. It receives a `stale` outcome and leaves the row
to its new owner. The timestamp acts as a claim generation, so even a reused
owner token cannot update a later claim.

Job payloads contain identifiers only (`webhookDeliveryId`, `repositoryId`,
`syncRunId`, `snapshotDate`). The delivery processor re-reads the payload from
PostgreSQL, never from the queue.

A failed dispatch releases the row with exponential backoff. After
`OUTBOX_MAX_ATTEMPTS` (default 8) the row becomes terminal `FAILED` and is no
longer claimed, so a permanently broken payload cannot spin forever. A payload
that fails validation can never succeed and is marked `FAILED` immediately.
Webhook job ids include the outbox row id, so a durable recovery attempt is not
deduplicated against an older completed/failed job for the same delivery while a
dispatcher crash remains idempotent.

---

## 7. Synchronization

### Initial

Created by `POST /api/v1/workspaces/:organizationId/repositories/:repositoryId/sync`
with `{"type":"initial"}`, or automatically after activation (a `SyncRun` plus an
outbox event; the API does not enqueue directly).

Phases, in order: issues → pull requests → issue comments → reviews → review
comments → commits → metrics. Each phase advances the `SyncRun` checkpoint only
after it completes. The repository's `lastSuccessfulSyncAt` / `syncCheckpointAt`
advance only after the whole run succeeds, so a failed run cannot skip data.

The default history window is 90 days (`GITHUB_SYNC_WINDOW_DAYS=90`).

A pull request is stored as an `Issue` row plus a `PullRequest` extension keyed on
the same `issueId`. A conversation's identity is `(repositoryId, number)`, not
GitHub's REST object id: GitHub assigns a pull request and its issue facade
different numeric ids even though they are one conversation. The issues endpoint
returns PR-backed issues too, and they are skipped in the issue phase so nothing
is stored twice. When an `issues`-shaped delivery and a `pull_request` delivery
both describe the same number, they converge on the same row.

### Incremental

Webhooks are the primary path. For events whose payload is insufficient, or after
a gap, use `{"type":"incremental"}`. The window starts at the stored checkpoint
minus an overlap (`GITHUB_SYNC_OVERLAP_HOURS=6`) to absorb late deliveries and
clock skew.

### Review synchronization

Reviews and review comments are synchronized per pull request, not as one
unbounded pass over every PR. Each run selects at most
`GITHUB_REVIEW_BATCH_SIZE` (default 25) PRs that are dirty, never synchronized,
or past their `GITHUB_REVIEW_REFRESH_HOURS` (default 24) safety refresh. The
attempt is stamped before any request, and the dirty flag is cleared only after
both reviews and review comments are stored.

Review failures are isolated per PR. A failed PR stays dirty, records
`reviewLastError` and `reviewFailures`, and gets an exponential
`reviewNextAttemptAt` backoff, so it cannot block other PRs, commit
synchronization, the review phase completion or the repository checkpoint.
After five consecutive failures it is marked `reviewDeadLetteredAt` and backed
off to the safety-refresh interval: it is retried rarely, never silently treated
as synchronized, and a genuine upstream change clears the retry state. Successful
PRs are not replayed. All retry state lives in PostgreSQL, so a worker restart
resumes the same bounded work.

### Reconciliation

`repository-reconcile` runs every 6 hours by default
(`GITHUB_RECONCILE_INTERVAL_HOURS`). It finds active, available, non-archived
repositories whose installation is still `ACTIVE` and whose checkpoint is older
than the interval, then schedules at most `GITHUB_RECONCILE_BATCH_SIZE` (25 per
sweep). A failed reconciliation does not advance the checkpoint.

Scheduling is atomic and durable:

- Each repository is claimed with a conditional `UPDATE` that re-checks the
  eligibility predicate under the row lock, so two workers that selected the same
  candidate cannot both claim it.
- The winning transaction creates the `PENDING` `SyncRun`, stamps
  `reconcileAttemptedAt` and inserts a `github.reconciliation.requested` outbox
  row together. A crash can therefore never leave a run without durable job
  intent, and a failed claim rolls the attempt stamp back.
- The outbox dispatcher, not the scheduler, publishes the BullMQ job. A crash
  between commit and Redis publication is recovered by re-claiming the durable
  row. If publication exhausts its retry budget, the run is failed and its
  active claim is released so a later sweep can retry.
- Each repository is its own transaction and errors are logged per candidate, so
  one repository's failure does not abort the rest of the batch.
- `sync_run.activeReconciliationKey` has a unique index, preventing two active
  reconciliation runs for one repository even outside the scheduler.

Candidates are ordered by `reconcileAttemptedAt`, which is stamped by the claim.
A repository that keeps failing therefore moves behind repositories that have not
been attempted yet, instead of occupying the first page forever.

Stale active runs are recovered before each sweep. A `PENDING` run with no
durable intent, or whose intent failed permanently, is failed immediately. A
`PENDING` run whose intent was published but which has not progressed for
`GITHUB_RECONCILE_STALE_RUN_HOURS` (default 12), and a `RUNNING` run with no
progress for the same window, are failed and release their active claim. A
terminal `SyncRun` is never resurrected by a late queue message.

### Removed installations and repositories

Removing an installation (either via GitHub or the Backtrack `DELETE` endpoint) is
a **soft removal**:

- the installation becomes `DELETED` with `deletedAt` set;
- its repositories become `availability = REMOVED`, `isActive = false`;
- the prior opt-in is remembered in `wasActiveBeforeRemoval`;
- **no rows are deleted** — issues, PRs, comments, reviews, commits and metrics
  all survive.

Reinstalling the same installation reattaches to the same rows (matched by GitHub
numeric id) and restores the user's prior opt-in. The browser reconnect callback
does the same: it clears the tombstone and restores repositories, but only for an
installation that was actually removed or suspended. Re-adding a repository does
the same. No duplicates are created because uniqueness is
`(organizationId, githubRepositoryId)`.

Lifecycle transitions are monotonic and conditional:

- `installation.unsuspend` is accepted only for a currently `SUSPENDED`
  installation. A delayed unsuspend cannot resurrect a `DELETED` installation or
  restore repositories removed from an active one.
- `installation.created` is the explicit reinstall signal and may restore a
  `DELETED` installation; a duplicate `created` for an active installation only
  refreshes metadata.
- `suspend` and `deleted` never move a terminal `DELETED` installation backwards.
- `new_permissions_accepted` only refreshes metadata and never changes lifecycle
  state.
- The browser reconnect callback remains the other explicit reinstall path.

A delivery that arrives after the lifecycle changed — a deleted or suspended
installation, a removed repository, or an archived repository — is persisted for
audit but processed as `IGNORED`. It cannot mutate repository data.

Archived repositories are never synchronized: reconciliation excludes them and
sync execution cancels them before calling GitHub. A sync that was already
running when the lifecycle changed re-reads the repository and installation at
every phase boundary and before phase completion; the next check cancels it and
no later phase writes through the tombstone.

---

## 8. Maintenance metrics

All values are deterministic queries over persisted rows. No LLM, no scoring.

| Metric | Definition |
| --- | --- |
| `openIssues` | issues with `state = OPEN` and no tombstone, excluding PR-backed conversations |
| `closedIssuesInPeriod` | issues closed inside the window, excluding PR-backed conversations |
| `staleOpenIssues` | open and untouched for `METRICS_STALE_ISSUE_DAYS` (default 30) — inactivity, not age; excluding PR-backed conversations |
| `unassignedOpenIssues` | open with no assignees, excluding PR-backed conversations |
| `openPullRequests` | PRs with `state = OPEN` |
| `draftPullRequests` | open and `draft = true` |
| `staleOpenPullRequests` | open and untouched for `METRICS_STALE_PULL_REQUEST_DAYS` (default 14) |
| `avgIssueFirstResponseSeconds` | mean (creation → first comment) by a human who is not the author; bots excluded and PR-backed conversations excluded |
| `avgPullRequestFirstReviewSeconds` | mean (creation → first submitted review) by a human who is not the author; bots and pending reviews excluded |
| `avgPullRequestMergeCycleSeconds` | mean (creation → `mergedAt`) for PRs merged in the window |
| `activeContributors30d` | distinct non-bot actors with activity in the last `METRICS_ACTIVE_CONTRIBUTOR_DAYS` (default 30) |
| `contributorActivityDistribution` | buckets: core ≥ 20 activities, active ≥ 5, steadies ≥ 1 |

Averages are integer seconds and are `null` when there is no qualifying sample,
so "no data" is never reported as zero.

Snapshots are unique on `(repositoryId, snapshotDate, window)`; recomputing a day
updates the existing row. They are written by the daily scheduler at 02:15 UTC.

---

## 9. Operational inspection

```sql
-- Failed or in-progress syncs
select id, repositoryId, type, status, phase, error, "createdAt"
from sync_run where status in ('FAILED','RUNNING','PENDING') order by "createdAt" desc;

-- Active reconciliation claims (should be at most one per repository)
select "repositoryId", count(*), min("createdAt")
from sync_run
where type = 'RECONCILIATION' and status in ('PENDING','RUNNING')
group by "repositoryId" having count(*) > 1;

-- Review work that is failing, backing off or dead-lettered
select id, "repositoryId", "reviewFailures", "reviewNextAttemptAt",
       "reviewDeadLetteredAt", "reviewLastError"
from pull_request
where "reviewDirty" and "reviewFailures" > 0
order by "reviewFailures" desc, "reviewNextAttemptAt" asc;

-- Undispatched outbox rows (a growing count means Redis or the worker is down)
select status, count(*), min("availableAt") from outbox_event group by status;

-- Outbox rows that exhausted their dispatch budget
select id, "eventType", attempts, "lastError" from outbox_event
where status = 'FAILED' order by "updatedAt" desc limit 20;

-- Deliveries that failed permanently
select "deliveryId", "eventName", "lastError" from webhook_delivery
where status = 'FAILED' order by "receivedAt" desc limit 20;
```

Failed BullMQ jobs are retained for 7 days (`removeOnFail`). Inspect them with any
BullMQ dashboard pointed at the same `REDIS_URL`, or via `queue.getFailed()`.

### Payload retention and stuck deliveries

`payload-retention` (03:45 UTC) applies three rules:

1. A delivery still in `PROCESSING` after `WEBHOOK_PROCESSING_STALE_MINUTES`
   (default 30) is treated as abandoned. A row that still has its payload is
   returned to `RECEIVED` and given a durable recovery outbox row; a row that was
   already stripped of its payload by the old retention bug becomes terminal
   `FAILED`, so the loss is explicit rather than an infinite loop.
2. An unprocessed (`RECEIVED`) delivery keeps its payload past
   `WEBHOOK_PAYLOAD_RETENTION_DAYS` until it reaches a terminal state, and gets a
   recovery dispatch. Retention never deletes data that is still needed.
3. Payloads are cleared only for terminal deliveries — `PROCESSED`, `IGNORED` or
   `FAILED`. The delivery row itself is always kept: it is the permanent
   deduplication record and must outlive the payload.

Recovery rows are deduplicated per delivery attempt, so repeated sweeps do not
multiply work. A published recovery whose queue job was lost is safely
re-published.

---

## 10. Testing

```bash
# Unit only (no database or Redis)
pnpm --filter @backtrack/server test:unit

# Everything, failing loudly if the database or Redis is missing
pnpm --filter @backtrack/server test:integration
```

`test:integration` sets `REQUIRE_INTEGRATION=1`, which turns a missing
`TEST_DATABASE_URL` **or** an unreachable `TEST_REDIS_URL` into a hard failure
rather than a skipped suite. Any integration suite that skips while the flag is
set also fails, so a green run cannot hide missing coverage.

Create a throwaway database first, so tests never touch real data:

```bash
createdb backtrack_test
DIRECT_URL="postgresql://localhost/backtrack_test" \
  pnpm --filter @backtrack/database exec prisma migrate deploy

TEST_DATABASE_URL="postgresql://localhost/backtrack_test" \
TEST_REDIS_URL="redis://localhost:6379" \
  pnpm --filter @backtrack/server test:integration
```

`DATABASE_ADAPTER=postgres` is selected automatically for tests unless
`TEST_DATABASE_ADAPTER=neon` is set (in which case `TEST_NEON_WS_PROXY` is
required). No real GitHub credentials are needed: synchronization tests use an
injected fake Octokit.

Concurrency coverage opens two independent Prisma clients against the same
disposable database and races reconciliation sweeps. The suite also simulates
publication failure, a crash between database commit and Redis publication,
stale claims, worker death mid-run, lifecycle changes mid-sync and per-PR review
failure. `REQUIRE_INTEGRATION=1` turns a missing database or unreachable Redis
into a hard failure.
