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

The maintenance index and attention ledger are deterministic client-side
derivations over persisted metric and GitHub rows. Both print their inputs and
limits. There is no AI endpoint and no notification transport.

## Checks

```bash
pnpm typecheck
pnpm test
pnpm build
```

`apps/web` has unit tests for the health and attention derivations. The monorepo
does not yet have a lint task; do not treat `pnpm lint` as a passing gate.

## Documentation

- [`PRODUCT.md`](./PRODUCT.md) — product context, users, and principles
- [`DESIGN.md`](./DESIGN.md) — design system and tokens
- [`docs/part4-design-foundation.md`](./docs/part4-design-foundation.md) — original frontend audit
- [`docs/part5-design-direction.md`](./docs/part5-design-direction.md) — information architecture and design direction
- [`docs/FRONTEND_IMPLEMENTATION_AUDIT.md`](./docs/FRONTEND_IMPLEMENTATION_AUDIT.md) — current audit, implementation status, and known limitations
- [`docs/part3-github-pipeline.md`](./docs/part3-github-pipeline.md) — ingestion and synchronization pipeline

## Status

The frontend is wired to the authenticated API. The next phase is to move the
health and attention derivations into the backend, add lint and browser
regression checks, and then add write actions with explicit confirmation.
