# Part 6 — Backend Intelligence Foundation

**Status:** implemented. Health and attention are now server-owned read models,
the API contracts are documented below, installation reconciliation has a
read-only report and a clearer apply route, and CI covers lint, typecheck, unit
tests, integration tests, builds, and a route smoke check.

This phase does **not** add notifications, AI features, saved views, or issue/PR
write actions. Those remain blocked on contracts that do not exist.

---

## 1. What existed before this phase

- Deterministic metric snapshots were written by the worker
  (`RepositoryMetricSnapshot`, window `30d`).
- The frontend derived the maintenance index and attention ledger from metric
  and GitHub rows in `apps/web/src/lib/health.ts` and `attention.ts`.
- Repository, issue, pull request, contributor, activity, metrics, sync-run, and
  installation read endpoints existed.
- Installation repository reconciliation existed internally
  (`syncInstallationRepositories` / `reconcileRepositories`) and through the
  GitHub `installation_repositories` webhook.
- There was no health or attention API, no reconciliation report, no lint task,
  and no CI workflow.

The frontend calculation was deterministic but duplicated the definition in a
client that could be changed independently. This phase makes the API the source
of truth and leaves the frontend as a renderer.

---

## 2. Architecture

```
apps/server/src/intelligence/
├─ types.ts       Public DTOs; no Prisma rows, no BigInt, ISO timestamps
├─ health.ts      Pure integer-basis-point score, labels, warnings, metadata
├─ attention.ts   Pure rule engine, deduplication, deterministic ordering
└─ service.ts     Membership/scope checks, bounded queries, DTO assembly

apps/server/src/routes/
└─ intelligence.routes.ts

apps/server/src/github/
└─ reconciliation-report.ts   Read-only reconciliation audit
```

Design rules:

- **Pure engines first.** `health.ts` and `attention.ts` do no I/O and are unit
  tested without a database.
- **Membership is verified twice.** The route requires a session; the service
  re-checks membership and constrains every query by `organizationId` plus the
  resolved repository id. A path id is never trusted.
- **Bounded queries.** Workspace health uses two queries (repositories plus
  latest snapshots); attention uses three (repositories, open issues, open
  pulls). No per-repository query loop.
- **Product states are 200.** No snapshot, stale snapshot, paused repository,
  and empty backlog are successful responses with explicit status/warnings. Only
  invalid input (400), non-membership (403), and unknown repositories (404) are
  errors.
- **No internal leakage.** DTOs expose repository/conversation identifiers the
  client already uses; no BigInt, sync internals, installation secrets, or raw
  metric rows.

---

## 3. Maintenance index

### 3.1 Formula (unchanged from Part 5)

| Signal | Weight | Score |
| --- | --- | --- |
| Triage coverage | 35% | `100 - unassignedOpenIssues / openIssues × 100` |
| First response | 30% | `100 - avgIssueFirstResponseSeconds / 3 days × 100` |
| Review turnaround | 20% | `100 - avgPullRequestFirstReviewSeconds / 2 days × 100` |
| Backlog pressure | 15% | `100 - staleOpenIssues / openIssues × 100` |

- Every component score is an integer 0–100.
- Zero open issues makes triage and backlog a nominal 100; an
  `EMPTY_REPOSITORY` warning says that this is not a quality signal.
- A missing latency sample (`null`) is excluded. Remaining weights are
  renormalised over the available basis points; it is never replaced by an
  estimate. Confidence is the share of nominal weight that had a sample.
- Weights are integer basis points (3500/3000/2000/1500); the weighted total is
  the integer sum divided by 10,000 and the final index is `round(weighted /
  availableBasisPoints)`. No binary floating-point accumulation.
- Labels: `≥80 Healthy`, `≥60 Steady`, `≥40 Strained`, `<40 At risk`.
- A snapshot is stale after **2 days**. The latest snapshot is still returned
  with `status: "stale"` and a warning, rather than hidden.

### 3.2 Status and data quality

`status` is one of:

| Value | Meaning |
| --- | --- |
| `ready` | Fresh snapshot, full confidence, current repository. |
| `partial` | A latency sample is missing; confidence is below 100. |
| `stale` | Snapshot is older than 2 days, or repository collection is paused/removed/not current. |
| `empty` | No metric snapshot exists. `latest` is null and `history` is empty. |

`dataQuality` reports snapshot date/age, stale threshold, confidence, and missing
signals. `warnings` carries machine codes plus human messages:
`NO_SNAPSHOT`, `STALE_SNAPSHOT`, `PARTIAL_SIGNALS`, `EMPTY_REPOSITORY`,
`REPOSITORY_PAUSED`, `REPOSITORY_REMOVED`, `NEVER_SYNCED`,
`REPOSITORY_METADATA_STALE`.

### 3.3 Metadata

Every health response includes:

- formula version (`maintenance-index/v1`),
- weights in decimal and basis points,
- first-response and first-review targets,
- label thresholds,
- definitions,
- limitations.

`GET .../intelligence/metadata` returns the same metadata plus attention rules
and ordering, for clients that want to explain the model without a repository.

---

## 4. Attention ledger

### 4.1 Rules (unchanged from Part 5)

| Code | Applies to | Threshold | Severity |
| --- | --- | --- | --- |
| `security_label` | Issue | 7 days | now |
| `unassigned` | Issue | 14 days | soon; now at 30 days |
| `waiting_review` | Pull request | 7 days | soon; now at 14 days |
| `stale_activity` | Issue | 60 days idle | watch |
| `stale_draft` | Pull request | 30 days | watch |

All rules use persisted GitHub timestamps. The primary reason is the strongest
match. `matchedRules` lists every rule that matched, so duplicate signals are
visible rather than silently dropped. There is at most one item per conversation
and duplicates in input are collapsed.

Ordering is deterministic:

1. severity (`now` → `soon` → `watch`),
2. age descending,
3. issues before pull requests,
4. repository full name,
5. conversation number,
6. id.

Reasons are factual ("Unassigned for 35 days") and never recommend closing,
assigning, or judging a contributor.

### 4.2 Bounds

- The scan reads at most **1,000** open issues and **1,000** open pull requests
  per request, oldest first.
- `limit` defaults to 50 and is capped at 200.
- The response reports `scan.truncated`, `issuesScanned`, `pullsScanned`, and
  `summary.total` vs `summary.returned`. A shorter list never silently looks
  complete.

---

## 5. API contracts

All routes require a Better Auth session. Responses use the existing envelope
`{ "success": true, "data": ... }`.

### `GET /api/v1/workspaces/:organizationId/health`

Workspace summary plus one row per repository.

```json
{
  "organizationId": "...",
  "generatedAt": "2026-11-23T12:00:00.000Z",
  "status": "ready | partial | empty",
  "repositories": [{
    "repository": { "id": "...", "name": "tideway", "fullName": "harbor-labs/tideway",
      "state": "current", "availability": "AVAILABLE", "isActive": true,
      "lastSuccessfulSyncAt": "..." },
    "status": "ready",
    "score": 74,
    "label": "Steady",
    "confidence": 100,
    "openIssues": 128,
    "openPullRequests": 9,
    "staleOpenIssues": 34,
    "warnings": []
  }],
  "summary": {
    "totalRepositories": 5, "scoredRepositories": 3, "emptyRepositories": 2,
    "staleRepositories": 0, "partialRepositories": 0,
    "medianScore": 74, "meanScore": 72,
    "openIssues": 169, "openPullRequests": 12,
    "labelCounts": { "Healthy": 1, "Steady": 1, "Strained": 1, "At risk": 0 }
  },
  "metadata": { "version": "maintenance-index/v1", "...": "..." }
}
```

### `GET .../repositories/:repositoryId/health?window=30d|90d|all&historyLimit=90`

- `window` filters snapshot dates. The metric feed currently writes `30d`
  snapshots only, so all windows read that series and filter by date.
- `historyLimit` is 1–365, default 90.
- `status`, `latest`, `history`, `dataQuality`, `warnings`, and `metadata` are as
  described above. `latest.evidence` carries the raw metric fields the UI uses
  for vitals and backlog; `latest.components` carries the scored signals.
- `latest` is null only when no snapshot has ever been written.

### `GET .../repositories/:repositoryId/attention?limit=50`

```json
{
  "repository": { "id": "...", "name": "tideway", "fullName": "harbor-labs/tideway" },
  "generatedAt": "...",
  "items": [{
    "id": "...", "kind": "issue", "number": 4821, "title": "...",
    "htmlUrl": "https://github.com/...",
    "repository": { "id": "...", "name": "tideway", "fullName": "harbor-labs/tideway" },
    "ageDays": 35, "severity": "now",
    "reason": { "code": "unassigned", "message": "Unassigned for 35 days",
      "observedDays": 35, "thresholdDays": 30 },
    "matchedRules": ["unassigned"],
    "assignee": null, "label": "docs"
  }],
  "summary": { "total": 3, "returned": 3, "now": 2, "soon": 1, "watch": 0,
    "issues": 2, "pulls": 1, "repositories": 1 },
  "scan": { "repositoriesScanned": 1, "issuesScanned": 2, "pullsScanned": 1,
    "truncated": false },
  "rules": [{ "code": "security_label", "severity": "now", "thresholdDays": 7,
    "appliesTo": "issue", "description": "..." }]
}
```

### `GET .../workspaces/:organizationId/attention?limit=50`

Same ledger across the workspace, plus `organizationId`. No `repository` wrapper.

### `GET .../intelligence/metadata`

Returns health metadata, attention rules, and ordering.

### Error cases

| Status | Code | Cause |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | Invalid window/historyLimit/limit or malformed id. |
| 401 | `UNAUTHORIZED` | No session. |
| 403 | `FORBIDDEN` | Authenticated but not a workspace member. |
| 404 | `NOT_FOUND` | Repository does not exist in this workspace. |
| 500 | `INTERNAL_ERROR` | Unexpected failure; details are not leaked. |

Empty/stale/partial data is **not** an error.

---

## 6. Installation reconciliation

### What the existing mechanism does

- The GitHub `installation_repositories` webhook inserts added repositories and
  marks removed ones `REMOVED` + `isActive=false`, preserving history.
- `syncInstallationRepositories` calls GitHub, then runs
  `reconcileRepositories` in one transaction:
  - upserts new/current repositories,
  - marks repositories absent from GitHub as `REMOVED`, inactive, and preserves
    the prior opt-in in `wasActiveBeforeRemoval`.
- Installing/uninstalling/suspending is handled by installation events and the
  callback; reinstall restores rows and the prior opt-in.

### Added in this phase

- `GET .../github/installations/:installationId/reconciliation` — read-only
  report:
  - repository counts by active/available/suspended/removed,
  - metadata staleness beyond two reconciliation intervals,
  - active repositories without a completed `INITIAL` run,
  - a `recommendedAction` of `none`, `reconcile`, or `sync`,
  - no row is changed.
- `POST .../github/installations/:installationId/reconcile` — owners/admins only;
  calls the existing safe reconciliation service. The older
  `/github/installations/:installationId/sync` route remains as a compatibility
  alias.
- Settings surfaces the report counts and a Reconcile button.

Newly available and removed repositories can only be known by asking GitHub, so
the report deliberately flags the local conditions and recommends the operation
instead of guessing upstream state.

---

## 7. Database migrations

### Current state

Seven migrations exist. The shared remote database has only the first
(`20261115120000_auth_workspaces_github`). The six pending migrations are:

1. `20261116120000_part3_github_pipeline`
2. `20261117120000_repair1_canonical_conversation_identity`
3. `20261118120000_repair2_reconciliation_fairness`
4. `20261118120100_repair2_review_sync_state`
5. `20261119120000_repair21_reconciliation_active_run`
6. `20261119120100_repair21_review_retry_state`

This phase does **not** add a new migration. It also does not run migrations
against the shared database.

### Risks

- **Part 3** creates the ingestion/read tables and adds non-null columns with
  defaults. It is additive but large (644 lines).
- **Repair 1** is data-repairing: it drops the old unique index, merges duplicate
  issue/PR conversations, re-points comments, assignees, labels, and PR children,
  then deletes duplicate `issue` rows and creates the unique
  `(repositoryId, number)` index. Rows are merged, not wholesale deleted, but
  this is the highest-risk migration. Rehearse it on a copy and inspect the
  duplicate count first.
- The remaining repair migrations add indexes/columns and constraints. They are
  additive, but the active-reconciliation unique index depends on existing rows
  having at most one active run per repository.
- Applying migrations to a database that already contains old duplicate issues
  without first reviewing Repair 1 can fail or merge data unexpectedly.

### Safe deployment procedure

```bash
# 1. Read-only status against the direct (non-pooled) URL.
DIRECT_URL=... pnpm --filter @backtrack/database exec prisma migrate status

# 2. Take a restorable backup or a Neon branch of the target database.
#    Never proceed without a rollback point.

# 3. Rehearse on a disposable copy with production-like data.
createdb backtrack_rehearsal
DIRECT_URL=postgresql://.../backtrack_rehearsal \
DATABASE_URL=postgresql://.../backtrack_rehearsal \
  pnpm --filter @backtrack/database exec prisma migrate deploy

# 4. Verify on the rehearsal copy.
#    - _prisma_migrations lists all seven and none failed.
#    - duplicate (repositoryId, number) count is zero.
#    - every pull_request.issueId resolves to one issue.
#    - active reconciliation runs are unique per repository.

# 5. Apply to the target only during a controlled window.
DIRECT_URL=... pnpm --filter @backtrack/database exec prisma migrate deploy

# 6. Deploy API/worker code after migration, then exercise health/attention
#    endpoints and an installation reconciliation read.
```

Do not use `prisma migrate dev` or `prisma migrate reset` against shared data.
`migrate deploy` only applies pending migrations; it does not reset the schema.

---

## 8. Tests and CI

Local verification:

```bash
pnpm lint                     # PASS (ESLint flat config)
pnpm typecheck                # PASS
pnpm build                    # PASS
pnpm --filter @backtrack/web test          # PASS
pnpm --filter @backtrack/server test:unit  # PASS
TEST_DATABASE_URL=... TEST_REDIS_URL=... REQUIRE_INTEGRATION=1 \
  pnpm --filter @backtrack/server test:integration  # PASS (169 tests)
```

New tests:

- `test/intelligence-health.test.ts` — weights, integer rounding, missing
  samples, empty backlog, label boundaries, stale snapshots, warnings, metadata.
- `test/intelligence-attention.test.ts` — every rule, escalation boundaries,
  duplicate signals, deduplication, ordering, invalid timestamps, summary.
- `test/intelligence-api.test.ts` — empty/ready/stale/partial/paused responses,
  history, workspace summary, attention items and reasons, metadata, auth and
  membership errors, validation, repository scope, reconciliation report.

CI (`.github/workflows/ci.yml`) provisions PostgreSQL 16 and Redis 7, applies
migrations to the disposable database, and runs install/lint/typecheck/build,
frontend and backend unit tests, full integration tests, and a route smoke test
against the production build.

`scripts/smoke-routes.mjs` checks the unauthenticated routes and guard redirects
without adding a browser dependency.

---

## 9. Frontend integration

- `lib/api/queries.ts` now reads the intelligence endpoints.
- `lib/dashboard.ts` uses workspace/repository health and attention responses;
  it no longer fans out over per-repository issue/PR reads for the overview.
- Removed `apps/web/src/lib/health.ts` and `attention.ts` and their tests; the
  score and ledger are no longer calculated in the client.
- Health, repository overview, workspace overview, insights, and settings render
  the returned score, history, warnings, reasons, and reconciliation counts.
- The health page states that the API owns the derivation and displays the
  server's confidence and warnings.
- Existing loading, empty, paused, removed, and error states are preserved.

---

## 10. Remaining technical debt

1. The metric worker writes only `30d` snapshots. Health windows read that
   series and filter by date; dedicated `90d`/`all` snapshots would remove the
   ambiguity in `window`.
2. Attention scanning reads the oldest 1,000 open issues/pulls per request. A
   repository with a very large backlog is bounded and reports truncation, but a
   cursor-based scan would be more precise.
3. `GET .../health` uses a separate latest snapshot query plus a history query.
   That is two bounded queries, not N+1, but a single query with a window
   function could return both.
4. Health metadata is duplicated in the web DTO types. Moving DTOs into
   `@backtrack/shared` remains the right long-term step.
5. Reconciliation report is per installation; a workspace-level report would
   save round trips when several installations exist.
6. The route smoke test is HTTP-level, not a browser/visual regression. Playwright
   remains the next test investment.
7. `turbo.json` now caches `.next/**`; CI still rebuilds from scratch.
8. Repair 1 migration risk is documented but not automated; a preflight SQL
   audit script would make rehearsal safer.

---

## 11. Recommended next phase

**Part 7 — write-safe triage and notifications prerequisites**, only after this
phase is merged and the migrations are deployed:

1. Issue/PR write actions with explicit confirmation, optimistic conflict
   handling, and undo.
2. Saved views and URL-persistent filters.
3. Notification transport and delivery preferences.
4. AI summaries only when a labelled, evidence-citing contract exists.

Until then, the product should continue to present notifications and AI as
planned, not live.
