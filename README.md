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
- `apps/web/src/lib` — API seam, session guard, deterministic health and
  attention derivations
- `/states` — the interface-state gallery used for design review

The maintenance index and attention ledger are server-owned, deterministic read
models over persisted metric and GitHub rows. The API returns the score,
components, evidence, history, confidence, warnings, and structured attention
reasons. There is no AI endpoint and no notification transport.

Intelligence endpoints:

```text
GET  /api/v1/workspaces/:organizationId/health
GET  /api/v1/workspaces/:organizationId/attention
GET  /api/v1/workspaces/:organizationId/repositories/:repositoryId/health
GET  /api/v1/workspaces/:organizationId/repositories/:repositoryId/attention
GET  /api/v1/workspaces/:organizationId/intelligence/metadata
GET  /api/v1/workspaces/:organizationId/github/installations/:installationId/reconciliation
POST /api/v1/workspaces/:organizationId/github/installations/:installationId/reconcile
```

See [`docs/part6-backend-intelligence.md`](./docs/part6-backend-intelligence.md)
for contracts, formulas, reconciliation rules, migration risks, and verification.

## Checks

```bash
pnpm typecheck
pnpm test
pnpm build
```

`pnpm lint` runs one ESLint flat configuration across the monorepo. The backend
has pure-function unit tests and PostgreSQL/Redis integration tests; the web app
has unit tests for shared formatting helpers. CI runs lint, typecheck, build,
unit tests, integration tests, and a built-route smoke test.

## Documentation

- [`PRODUCT.md`](./PRODUCT.md) — product context, users, and principles
- [`DESIGN.md`](./DESIGN.md) — design system and tokens
- [`docs/part4-design-foundation.md`](./docs/part4-design-foundation.md) — original frontend audit
- [`docs/part5-design-direction.md`](./docs/part5-design-direction.md) — information architecture and design direction
- [`docs/FRONTEND_IMPLEMENTATION_AUDIT.md`](./docs/FRONTEND_IMPLEMENTATION_AUDIT.md) — frontend audit, implementation status, and known limitations
- [`docs/part6-backend-intelligence.md`](./docs/part6-backend-intelligence.md) — health/attention contracts, reconciliation, migration safety, CI
- [`docs/part3-github-pipeline.md`](./docs/part3-github-pipeline.md) — ingestion and synchronization pipeline

## Status

The frontend and backend share server-owned health and attention read models.
The next phase is write-safe triage (with confirmation and undo), saved views,
notification transport, and eventually labelled AI surfaces. Before deploying,
follow the migration procedure in `docs/part6-backend-intelligence.md`.
