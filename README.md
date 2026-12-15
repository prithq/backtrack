# Backtrack

Backtrack is an open-source maintenance intelligence platform for maintainers. It
reads the GitHub records a workspace has authorised and turns them into a short,
deterministic reading of what needs a person: what is unowned, ageing, blocked,
or waiting on a review.

## Repository layout

```
apps/
  server/     Express 5 API, Better Auth, GitHub App ingestion
  worker/     BullMQ synchronization, reconciliation, metrics
  web/        Next.js 16 App Router frontend
packages/
  config/     zod-validated environment
  database/   Prisma schema, generated client, migrations
  github/     GitHub App client and persistence
  queue/      BullMQ connection and queue names
  shared/     shared API schemas
docs/         design foundation, design direction, frontend audit
```

## Requirements

- Node.js 24
- pnpm 11
- PostgreSQL 16 with the migrations in `packages/database/prisma/migrations`
- Redis 7 for the worker (the API can run without it)

## Setup

```bash
pnpm install
cp .env.example .env       # fill in database, auth, and GitHub values
pnpm db:migrate            # apply every migration
```

Start the API and the frontend in separate terminals:

```bash
pnpm --filter @backtrack/server dev   # http://localhost:4000
pnpm --filter @backtrack/web dev      # http://localhost:3000
```

The worker is only needed for synchronization and metric snapshots:

```bash
docker compose up -d redis
pnpm --filter @backtrack/worker dev
```

## Frontend

The frontend talks to the API through `NEXT_PUBLIC_API_URL` (default
`http://localhost:4000`). Sign-in, workspace onboarding, repository browsing,
health, issues, pull requests, contributors, insights, and settings are wired to
the real API.

- `apps/web/src/app/(app)/[workspace]` — authenticated product routes
- `apps/web/src/components` — shell, primitives, charts, and data views
- `apps/web/src/lib` — API seam, session guard, and server-owned health,
  attention, and action clients
- `/states` — the interface-state gallery used for design review

The maintenance index and attention ledger are server-owned, deterministic read
models over persisted metric and GitHub rows. The API returns the score,
components, evidence, history, confidence, warnings, and structured attention
reasons. There is no AI endpoint. In-app notifications are durable worker
events; there is no email, push, Slack, or Discord transport.

Intelligence endpoints:

```text
GET  /api/v1/workspaces/:organizationId/health
GET  /api/v1/workspaces/:organizationId/attention
GET  /api/v1/workspaces/:organizationId/repositories/:repositoryId/health
GET  /api/v1/workspaces/:organizationId/repositories/:repositoryId/attention
GET  /api/v1/workspaces/:organizationId/intelligence/metadata
GET  /api/v1/workspaces/:organizationId/github/installations/:installationId/reconciliation
POST /api/v1/workspaces/:organizationId/github/installations/:installationId/reconcile

GET  /api/v1/workspaces/:organizationId/repositories/:repositoryId/actions
POST /api/v1/workspaces/:organizationId/repositories/:repositoryId/actions
GET  /api/v1/workspaces/:organizationId/repositories/:repositoryId/actions/capabilities
GET  /api/v1/workspaces/:organizationId/repositories/:repositoryId/actions/:actionId
POST /api/v1/workspaces/:organizationId/repositories/:repositoryId/actions/:actionId/undo
POST /api/v1/workspaces/:organizationId/repositories/:repositoryId/actions/bulk/preview
POST /api/v1/workspaces/:organizationId/repositories/:repositoryId/actions/bulk

GET  /api/v1/workspaces/:organizationId/actions
GET  /api/v1/workspaces/:organizationId/actions/:actionId
POST /api/v1/workspaces/:organizationId/actions/:actionId/undo

GET  /api/v1/workspaces/:organizationId/saved-views?surface=issues|pull_requests
POST /api/v1/workspaces/:organizationId/saved-views
GET|PATCH|DELETE /api/v1/workspaces/:organizationId/saved-views/:viewId
POST /api/v1/workspaces/:organizationId/saved-views/:viewId/duplicate
PUT|DELETE /api/v1/workspaces/:organizationId/saved-views/:viewId/default

GET   /api/v1/workspaces/:organizationId/notifications
GET   /api/v1/workspaces/:organizationId/notifications/unread-count
GET   /api/v1/workspaces/:organizationId/notifications/preferences
PATCH /api/v1/workspaces/:organizationId/notifications/preferences
POST  /api/v1/workspaces/:organizationId/notifications/read-all
PATCH /api/v1/workspaces/:organizationId/notifications/:notificationId/read
DELETE /api/v1/workspaces/:organizationId/notifications/:notificationId

GET    /api/v1/workspaces/:organizationId/inbox
GET    /api/v1/workspaces/:organizationId/inbox/session?since=ISO
POST   /api/v1/workspaces/:organizationId/inbox/items/:issueId/defer
POST   /api/v1/workspaces/:organizationId/inbox/items/:issueId/dismiss
DELETE /api/v1/workspaces/:organizationId/inbox/items/:issueId

GET  /api/v1/workspaces/:organizationId/intelligence/items/:issueId
POST /api/v1/workspaces/:organizationId/intelligence/items/:issueId/decisions
GET  /api/v1/workspaces/:organizationId/intelligence/insights?repositoryId=

GET  /api/v1/workspaces/:organizationId/repositories/:repositoryId/policy
POST /api/v1/workspaces/:organizationId/repositories/:repositoryId/policy/sync
POST /api/v1/workspaces/:organizationId/repositories/:repositoryId/policy/validate
GET  /api/v1/workspaces/:organizationId/repositories/:repositoryId/policy/evaluations
POST /api/v1/workspaces/:organizationId/repositories/:repositoryId/policy/evaluate

GET  /api/v1/workspaces/:organizationId/operations/status
POST /api/v1/workspaces/:organizationId/operations/actions/:actionId/recover
POST /api/v1/workspaces/:organizationId/operations/notifications/:eventId/recover
```

See [`docs/part6-backend-intelligence.md`](./docs/part6-backend-intelligence.md)
for health/attention contracts, formulas, reconciliation rules, migration risks,
and verification. See
[`docs/part7-safe-triage.md`](./docs/part7-safe-triage.md) for supported actions,
idempotency, confirmation/undo semantics, the `issues: write` requirement, and
action audit behavior. See
[`docs/part7b-triage-productivity.md`](./docs/part7b-triage-productivity.md) for
saved views, workspace action history, the shared completion watcher, bulk
triage, and their API contracts. See
[`docs/part7c-notifications.md`](./docs/part7c-notifications.md) for the
notification model, durable event lifecycle, recipient selection, preference
semantics, polling behavior, and security rules. See
[`docs/part8-production-reliability.md`](./docs/part8-production-reliability.md)
for ambiguous-write reconciliation, stale-worker fencing, protected recovery,
operational status, and deployment procedures. See
[`docs/part9-maintenance-inbox.md`](./docs/part9-maintenance-inbox.md) for the
maintenance inbox reading, personal defer/dismiss state, session accounting,
authorization, bounded scan, and migration. See
[`docs/part10-evidence-intelligence.md`](./docs/part10-evidence-intelligence.md)
for contribution quality assessment, relationship evidence, waiting-state
classification, operational insights, confidence semantics, decision
persistence, and the Stage 10 migration. See
[`docs/part11-policy-shadow-mode.md`](./docs/part11-policy-shadow-mode.md) for
policy-as-code, trust semantics, hard safety invariants, immutable revisions,
shadow-mode evaluation, and the Stage 11 migration.

## Checks

```bash
pnpm typecheck
pnpm test
pnpm build
```

`pnpm lint` runs one ESLint flat configuration across the monorepo. The backend
has pure-function unit tests and PostgreSQL/Redis integration tests; the web app
has unit and server-rendered state tests for shared helpers and notification
views. CI runs lint, typecheck, build, unit tests, integration tests, and a
built-route smoke test.

## Documentation

- [`PRODUCT.md`](./PRODUCT.md) — product context, users, and principles
- [`DESIGN.md`](./DESIGN.md) — design system and tokens
- [`docs/part4-design-foundation.md`](./docs/part4-design-foundation.md) — original frontend audit
- [`docs/part5-design-direction.md`](./docs/part5-design-direction.md) — information architecture and design direction
- [`docs/FRONTEND_IMPLEMENTATION_AUDIT.md`](./docs/FRONTEND_IMPLEMENTATION_AUDIT.md) — frontend audit, implementation status, and known limitations
- [`docs/part6-backend-intelligence.md`](./docs/part6-backend-intelligence.md) — health/attention contracts, reconciliation, migration safety, CI
- [`docs/part7-safe-triage.md`](./docs/part7-safe-triage.md) — action architecture, supported operations, permissions, idempotency, undo, audit
- [`docs/part7b-triage-productivity.md`](./docs/part7b-triage-productivity.md) — saved views, workspace history, completion watcher, bulk triage
- [`docs/part7c-notifications.md`](./docs/part7c-notifications.md) — notification model, event delivery, preferences, polling, security
- [`docs/part8-production-reliability.md`](./docs/part8-production-reliability.md) — GitHub reconciliation, recovery API, observability, migration and rollback
- [`docs/part9-maintenance-inbox.md`](./docs/part9-maintenance-inbox.md) — inbox API, deterministic ordering, personal workflow, session accounting, and design tokens
- [`docs/part10-evidence-intelligence.md`](./docs/part10-evidence-intelligence.md) — quality assessment, relationships, waiting states, insights, evidence and confidence semantics
- [`docs/part11-policy-shadow-mode.md`](./docs/part11-policy-shadow-mode.md) — policy-as-code, trust levels, hard safety invariants, revisions, and shadow evaluations
- [`docs/part3-github-pipeline.md`](./docs/part3-github-pipeline.md) — ingestion and synchronization pipeline

## Status

The frontend and backend share server-owned health and attention read models.
Write-safe triage supports issue close/reopen, assign/unassign, label add/remove,
and pull-request close/reopen through a confirmed, idempotent, audited action
queue. The GitHub App must be granted **Issues: Read and write** for actions;
without it, all actions are shown as unavailable.

The maintenance inbox is the landing experience in each workspace. It unifies
the deterministic attention reading into one prioritized list, with a
progressive detail drawer, personal defer/dismiss state, and a refresh-safe
maintenance session. Deferring or dismissing never changes GitHub.

Stage 10 adds evidence-based reading inside that drawer and the overview:
contribution context findings, bounded same-repository relationship suggestions,
event-based waiting-state classification, and operational contributor/review
observations. Every finding carries inspectable evidence, a confidence category,
and a certainty class. Maintainer decisions are append-only and idempotent; they
never mutate GitHub. There is no AI endpoint, embedding store, contributor
score, or automatic contribution action.

Stage 11 adds a repository policy layer between intelligence and execution.
`.backtrack.yml` is validated as untrusted YAML, stored as immutable revisions,
and evaluated deterministically in shadow mode. Trust levels are modeled, but
`act`/`act_with_undo` are capped at `suggest`; hard safety checks cannot be
overridden by configuration. Every evaluation records `executed = false` and
creates no action or outbox event. The App needs Contents: Read to refresh the
policy file.

Saved, shareable triage views, workspace action history, a refresh-safe action
watcher, and bulk issue triage are implemented. In-app notifications cover
action completions, opt-in GitHub activity, and high-severity attention
transitions. The next phase is review-action and merge ownership, plus bulk
retry/export refinements. Before deploying, follow the migration procedures in
`docs/part6-backend-intelligence.md`, `docs/part7-safe-triage.md`,
`docs/part7b-triage-productivity.md`, `docs/part7c-notifications.md`,
`docs/part8-production-reliability.md`, `docs/part9-maintenance-inbox.md`,
`docs/part10-evidence-intelligence.md`, and
`docs/part11-policy-shadow-mode.md`.
