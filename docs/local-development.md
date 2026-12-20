# Local development

Use a fresh clone, a clean shell and the repository root throughout. Exported
variables can override dotenv. Never reuse a deployment environment or a shared
database. Use Node.js 24, pnpm 11.1.1, OpenSSL and Docker with a local daemon.
The examples use a POSIX shell. CI uses PostgreSQL 16 and Redis 7.2.

## Start disposable services

Use a trusted single-user machine. These scratch services accept local connections
without passwords. Stop if either name or port is occupied. The checked-in
[Compose file](../docker-compose.yml) runs persistent Redis alone on 6379.
It isn't needed here.

```sh
docker run --rm -d --name bt-local-pg -p 127.0.0.1:55593:5432 \
  -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_DB=backtrack_test postgres:16-alpine
docker run --rm -d --name bt-local-redis -p 127.0.0.1:56593:6379 redis:7.2-alpine
docker exec bt-local-pg pg_isready -U postgres -d backtrack_test
docker exec bt-local-redis redis-cli ping
```

Repeat the last two checks until PostgreSQL accepts connections and Redis returns
`PONG`. If startup fails, inspect the container logs before continuing.

## Configure a fresh clone

Only run this once with no existing root `.env`. Keep that file private.
The setup fills the empty secret without printing it.

```sh
pnpm install --frozen-lockfile
umask 077
sed "s/^BETTER_AUTH_SECRET=.*/BETTER_AUTH_SECRET=$(openssl rand -hex 32)/" .env.example > .env.new
mv -n .env.new .env
```

The API and worker read [root configuration](../.env.example). Check both
`DATABASE_URL` (runtime) and `DIRECT_URL` (Prisma CLI) point at the new
`backtrack_test` on 55593. Set `DATABASE_ADAPTER=postgres` explicitly. The
driver is independent of the URL. The worker needs `REDIS_URL` on 56593.

```sh
pnpm db:generate
pnpm --filter @backtrack/database exec prisma migrate deploy
pnpm build
```

Deploy applies committed migrations locally. Reserve `pnpm db:migrate` for
authoring migrations against a scratch database. Shared packages export
`dist`, so build before running individual apps and rebuild after package edits.

## Run the apps

Run each command in its own terminal.

```sh
pnpm --filter @backtrack/server dev
pnpm --filter @backtrack/web dev
pnpm --filter @backtrack/worker dev
```

The worker is optional for a first look. Check
[API health](http://localhost:4000/api/v1/health) for a healthy database,
open [sign-in](http://localhost:3000/sign-in) and choose **Create one** to
register by email and password. Explore [interface states](http://localhost:3000/states)
without a session. A fresh database has no repository activity.

For origin errors, keep `FRONTEND_URL` and `CORS_ORIGIN` aligned with the
browser origin and `BETTER_AUTH_URL` with the API. Avoid mixing localhost
and 127.0.0.1 in browser URLs. For a different API, copy the
[web example](../apps/web/.env.example) to `apps/web/.env.local`, update
`NEXT_PUBLIC_API_URL` and restart or rebuild Next.js. Public variables ship to browsers.

## Optional GitHub integration

Leave GitHub fields blank for local checks. OAuth login uses
`GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`. Repository access separately
uses `GITHUB_APP_ID`, `GITHUB_APP_SLUG`, `GITHUB_PRIVATE_KEY` (quoted PEM)
and `GITHUB_WEBHOOK_SECRET`. Use only a dedicated development installation
and throwaway repositories. The worker can make real writes.

The installation callback is `/api/v1/github/installations/callback`.
Webhook delivery needs public HTTPS to `/api/v1/github/webhooks`.
See [events and permissions](part3-github-pipeline.md), [triage](part7-safe-triage.md)
and [policy refresh](part11-policy-shadow-mode.md). Actions require Issues
write access and policy refresh needs Contents read access. Use injected
clients for tests.

## Stop

Stop the apps with Ctrl+C. Remove only the disposable services created above.
This discards local accounts, records and jobs. Repeat startup and migrations
for a new session.

```sh
docker stop bt-local-pg bt-local-redis
```
