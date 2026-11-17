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

The Part 3 migration is additive:

```
packages/database/prisma/migrations/20261116120000_part3_github_pipeline/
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

---

## 4. GitHub App configuration (manual, on GitHub)

Code cannot change these; they must be set in the GitHub App settings.

### Permissions (read-only; no write access is needed or requested)

| Permission    | Access    | Used for                          |
| ------------- | --------- | --------------------------------- |
| Metadata      | Read-only | Repository discovery, identifiers |
| Issues        | Read-only | Issues, issue comments            |
| Pull requests | Read-only | PRs, reviews, review comments     |
| Contents      | Read-only | Commit metadata                   |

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
stale lock (crashed dispatcher) is reclaimable after the lock TTL.

After `queue.add` succeeds the row is marked `PUBLISHED`. If the process crashes
between those two steps, the job is re-submitted with the **same stable job id**,
so BullMQ deduplicates it and the processor is idempotent anyway.

Job payloads contain identifiers only (`webhookDeliveryId`, `repositoryId`,
`syncRunId`, `snapshotDate`). The delivery processor re-reads the payload from
PostgreSQL, never from the queue.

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

### Reconciliation

`repository-reconcile` runs every 6 hours by default
(`GITHUB_RECONCILE_INTERVAL_HOURS`). It finds active, available repositories whose
checkpoint is older than the interval and enqueues bounded per-repository jobs
(25 per sweep). A failed reconciliation does not advance the checkpoint.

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

-- Undispatched outbox rows (a growing count means Redis or the worker is down)
select status, count(*), min("availableAt") from outbox_event group by status;

-- Deliveries that failed permanently
select "deliveryId", "eventName", "lastError" from webhook_delivery
where status = 'FAILED' order by "receivedAt" desc limit 20;
```

Failed BullMQ jobs are retained for 7 days (`removeOnFail`). Inspect them with any
BullMQ dashboard pointed at the same `REDIS_URL`, or via `queue.getFailed()`.

### Payload retention

Stored webhook payloads are pruned by `payload-retention` (03:45 UTC) after
`WEBHOOK_PAYLOAD_RETENTION_DAYS` (default 14). The delivery row itself is kept: it
is the permanent deduplication record.

---

## 10. Testing

```bash
# Unit only (no database or Redis)
pnpm --filter @backtrack/server test:unit

# Everything, failing loudly if the database or Redis is missing
pnpm --filter @backtrack/server test:integration
```

`test:integration` sets `REQUIRE_INTEGRATION=1`, which turns a missing
`TEST_DATABASE_URL` into a hard failure rather than a skipped suite.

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
