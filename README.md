# Backtrack

Backtrack is a maintenance inbox for GitHub repositories. It helps maintainers
decide which issues and pull requests need attention across a workspace.

A pull request can sit untouched for days because it needs a review or because
the author owes a reply. Backtrack shows the reason an item surfaced, the
evidence behind it and what remains uncertain. The maintainer decides what
to do next.

## What works today

- **Prioritize work.** Inspect waiting states, related conversations, repository
  health and activity. Defer or dismiss items privately without changing GitHub.
- **Triage deliberately.** Confirm issue assignments, label changes and close
  or reopen actions for issues and pull requests. Preview bulk issue actions,
  save views and track outcomes through history and in-app notifications.
- **Preview repository rules.** Validate `.backtrack.yml` and inspect
  recommendations in shadow mode. Policy evaluation never writes to GitHub.

Backtrack is under development. Graduated Autopilot is outside this baseline.
Automated execution, merging and AI summaries are unavailable. See the
[roadmap](docs/roadmap.md) and [product principles](PRODUCT.md).

See the [V2.1 walkthrough and screenshot gallery](docs/product-experience-v2/README.md)
for Today, Projects, Contributions and shadow policy review.

Before connecting GitHub, follow the [installation authorization guide](docs/installation-authorization.md).
Existing installations require owner verification after upgrading. Stop older
API and worker processes before applying the migration.

## How it works

A Next.js and React frontend calls an Express API with Better Auth. The API
uses Prisma and PostgreSQL for durable state. A BullMQ worker uses Redis to
process GitHub events, synchronize repositories and execute confirmed writes.
The API ranks work using deterministic rules over stored records.

See the [architecture and API map](docs/architecture.md) for the TypeScript
monorepo, data flow and safety checks.

## Quick start

Use Node.js 24, pnpm 11.1.1, Docker and OpenSSL in a fresh clone.
First [start disposable PostgreSQL and Redis](docs/local-development.md#start-disposable-services).
Then run these commands from the repository root with no existing `.env`.
The secret stays in the ignored local file.

```sh
pnpm install --frozen-lockfile
umask 077
sed "s/^BETTER_AUTH_SECRET=.*/BETTER_AUTH_SECRET=$(openssl rand -hex 32)/" .env.example > .env.new
mv -n .env.new .env
pnpm db:generate
pnpm --filter @backtrack/database exec prisma migrate deploy
pnpm build
pnpm dev
```

The last command starts the web app, API and worker. Open
[sign-in](http://localhost:3000/sign-in) to create an email account or
[interface states](http://localhost:3000/states) to explore without signing in.
GitHub credentials are optional for these steps. Populating the inbox requires
a GitHub App installation and a running worker.

See [local development](docs/local-development.md) for individual processes,
configuration and cleanup, and [testing](docs/testing.md) for CI and smoke checks.

## Contributing and licensing

Start with [CONTRIBUTING.md](CONTRIBUTING.md). For interface changes, read
[DESIGN.md](DESIGN.md). Reproducible reports and documentation fixes are welcome.

A project license has yet to be selected. See [third-party notices](THIRD_PARTY_NOTICES.md)
for the bundled fonts and dependency inventory.
