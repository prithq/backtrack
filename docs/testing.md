# Testing

Follow [local setup](local-development.md) through the build in a dedicated
test clone. Stop development processes, especially the worker. Tests can clear
data. Keep all GitHub fields blank.

## Suites

In a clean shell, explicitly set these targets after starting the guide's
disposable containers. The server test bootstrap reads test variables early
and can otherwise fall back to another Redis port.

```sh
export DATABASE_ADAPTER=postgres
export DATABASE_URL=postgresql://postgres@127.0.0.1:55593/backtrack_test
export DIRECT_URL="$DATABASE_URL" TEST_DATABASE_URL="$DATABASE_URL"
export REDIS_URL=redis://127.0.0.1:56593
export TEST_REDIS_URL="$REDIS_URL"
pnpm db:validate
pnpm lint
pnpm typecheck
pnpm build
pnpm --filter @backtrack/web test
pnpm --filter @backtrack/server test:unit
pnpm --filter @backtrack/server test:integration
```

- Web tests cover helpers and rendered states. Also check UI changes on
  desktop and mobile with keyboard focus, empty, error and permission states.
- Server unit tests select named files including queue checks. Integration
  runs **all** server test files serially with `REQUIRE_INTEGRATION=1`.
  Missing required infrastructure fails the run. Check skipped counts.
- Root `pnpm test` uses Turbo and ordinary test scripts. Integration cases
  can skip without test targets. Use the explicit commands for CI coverage.
- Add regression cases under `apps/server/test` or `apps/web/src/lib`.
  Use injected GitHub clients and controlled synchronization for race tests.

## Schema drift

Use a fresh disposable PostgreSQL 16 database with the local URLs above.
Confirm that `DIRECT_URL` points to that database before deploying. CI runs
the same check immediately after migration deployment.

```sh
pnpm --filter @backtrack/database exec prisma migrate deploy
pnpm db:check-drift
```

The check compares the database at `DIRECT_URL` to
`packages/database/prisma/schema.prisma` without applying changes.
Expect `No difference detected.` and exit 0. Prisma exits 2 for drift,
which pnpm may report as exit 1. Any nonzero result fails CI.
`pnpm db:validate` checks schema validity separately.

### Resolved index drift

The V2.1 baseline had four differences. The schema now declares the Stage 8
indexes on `maintenance_action (organizationId, status, updatedAt)`,
`outbox_event (organizationId, eventType, status)` and
`outbox_event (status, updatedAt)`. For the Stage 10 `intelligence_decision`
index, PostgreSQL truncated the SQL identifier to 63 bytes while Prisma
reserved space for `_idx`. An explicit `map` preserves the stored name.

All four indexes remain unchanged. Investigate any new differences against
the migration SQL before changing the schema. Never apply diff output
blindly or edit historical migrations.

## Built routes

After building, run each line in a separate terminal from the root with
ports 3000 and 4000 free and the same local configuration.

```sh
node apps/server/dist/server.js
pnpm --filter @backtrack/web start
node scripts/smoke-routes.mjs
```

The [smoke script](../scripts/smoke-routes.mjs) checks public pages and
unauthenticated redirects. It does not exercise a connected repository.
Stop both servers and follow the local cleanup instructions. Compare with
[CI](../.github/workflows/ci.yml) for service versions and job order.

After the build, run the offline intelligence checks with `pnpm --filter @backtrack/intelligence test`, `node packages/intelligence/test/maintenance-evaluation.mjs` and `node packages/intelligence/test/gate-evaluation.mjs`. See the [Contribution Gate guide](stage15c-contribution-gate.md) for fixture isolation and evaluation limits.
