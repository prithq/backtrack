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

Run separately after deploying migrations to a fresh database.

```sh
pnpm --filter @backtrack/database exec prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code
```

Prisma returns 0 for agreement and 2 for differences. pnpm may wrap the latter
as exit 1. Validation alone checks schema validity.

### Known index drift

A fresh deployment at the V2.1 integration merge (`306e1f3`) reproduced the
Stage 11 (`c3dd8cd`) differences. Prisma proposes these changes from the
migrated database to the schema.

| Table | Proposed change |
| --- | --- |
| `intelligence_decision` | Rename `intelligence_decision_organizationId_issueId_kind_key_createdAt` to `intelligence_decision_organizationId_issueId_kind_key_creat_idx` |
| `maintenance_action` | Drop index on `(organizationId, status, updatedAt)` |
| `outbox_event` | Drop index on `(organizationId, eventType, status)` |
| `outbox_event` | Drop index on `(status, updatedAt)` |

Report changes from this baseline. Never apply diff output blindly or edit
historical migrations.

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
