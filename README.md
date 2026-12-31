# Backtrack

Backtrack brings GitHub issues and pull requests from multiple repositories into one **maintenance inbox**. It shows what needs attention, why it surfaced, and what you can do next.

[Run locally](#run-locally) · [Connect GitHub](#connect-github) · [Explore the architecture](docs/architecture.md) · [Contribute](CONTRIBUTING.md)

![Backtrack dashboard showing the maintenance inbox, repository activity, and quick actions for a sample workspace](docs/audits/screenshots/home.webp)

## A typical maintenance session

1. **Pick a queue.** Open **Inbox** and start with **Needs attention**. Filter by repository or open a saved view to narrow the list.
2. **Check the evidence.** A pull request waiting for its first review needs a different response from one waiting on its author. Open an item to see the recorded activity and any missing context.
3. **Decide what to do.** Defer a reminder, dismiss it privately, or confirm a GitHub action. Use **Start session** for a short, saved review you can resume later.
4. **Follow up.** Check **Activity** for action outcomes and **Projects** for repository health and synchronization status.

<details>
<summary>Example · Why did this issue surface?</summary>

This documentation issue has been unassigned for 90 days, past the 30-day threshold. Backtrack suggests finding an owner and flags that the description is too short to assess the issue confidently.

![Inbox detail drawer showing the reason an issue surfaced, a suggested next step, and gaps in the available evidence](docs/audits/screenshots/evidence.webp)

</details>

## What changes on GitHub?

| What you do in Backtrack | Effect on GitHub |
| --- | --- |
| Review, skip, defer, or dismiss an item | None. These decisions are personal to your workspace account. |
| Validate `.backtrack.yml` or run [Shadow Mode](docs/part11-policy-shadow-mode.md) | None. You can inspect what a rule would recommend. |
| Confirm a supported maintenance action | Backtrack checks permissions and queues the change. Examples include assigning an issue, changing labels, or closing or reopening an issue or pull request. |

Backtrack is under development. Autonomous maintenance and pull request merging are unavailable. See the [roadmap](docs/roadmap.md) for current limits.

## Run locally

Use **Node.js 24** and **pnpm 11.1.1**. Run commands from the repository root.

### Read the documentation only

The documentation site runs without a database, an account, or GitHub credentials.

```sh
pnpm install --frozen-lockfile
pnpm --filter @backtrack/docs dev
```

Open [localhost:3001](http://localhost:3001).

### Run the full application

You’ll also need Docker, OpenSSL, and a POSIX shell.

**1. Start PostgreSQL and Redis.** Follow the [disposable services instructions](docs/local-development.md#start-disposable-services). Wait for PostgreSQL to accept connections and Redis to return `PONG`. The repository’s Compose file starts Redis alone.

**2. Configure a fresh clone.** If you already have a root `.env`, keep it and review the [configuration guide](docs/local-development.md#configure-a-fresh-clone) instead. These commands generate a private sign-in secret without printing it.

```sh
pnpm install --frozen-lockfile
umask 077
sed "s/^BETTER_AUTH_SECRET=.*/BETTER_AUTH_SECRET=$(openssl rand -hex 32)/" .env.example > .env.new
mv -n .env.new .env
```

**3. Prepare the database and start the apps.** Before applying migrations, confirm that both `DATABASE_URL` and `DIRECT_URL` point to the disposable `backtrack_test` database on `127.0.0.1:55593`. The [example environment](.env.example) uses Redis on port `56593`.

**Upgrading an existing installation?** Stop older API and worker processes before applying the migration. Existing GitHub App installations require owner verification after the upgrade. See the [installation authorization guide](docs/installation-authorization.md).

```sh
pnpm db:generate
pnpm --filter @backtrack/database exec prisma migrate deploy
pnpm build
pnpm dev
```

Open [Backtrack](http://localhost:3000/sign-in), choose **Create one**, and create a workspace. You can also [preview interface states](http://localhost:3000/states) without signing in or [check API health](http://localhost:4000/api/v1/health).

A new workspace starts empty. You can explore the interface with an email account before connecting GitHub.

## Connect GitHub

GitHub sign-in identifies you. A **GitHub App installation** grants access to the repositories you select.

1. Follow the [GitHub App setup guide](apps/docs/content/hosting/github.mdx). For a first trial, use one test repository with read-only access.
2. Review the [installation authorization requirements](docs/installation-authorization.md#who-can-connect-an-installation). As a workspace owner or administrator, open **Settings** and install the App for the selected repository.
3. Activate the repository and keep the worker running. Check **Projects** for synchronization progress, then open **Inbox**.

If the Inbox stays empty, check whether synchronization finished and whether any open conversations meet the [attention rules](apps/docs/content/concepts/signals.mdx).

## Inside the repository

| Directory | Responsibility |
| --- | --- |
| [apps/web](apps/web) | Next.js and React interface for maintainers |
| [apps/server](apps/server) | Express API, Better Auth sessions, workspace access, and maintenance decisions |
| [apps/worker](apps/worker) | BullMQ jobs for GitHub events, synchronization, and confirmed actions |
| [apps/docs](apps/docs) | Public documentation built with Next.js, Fumadocs, and MDX |
| [packages](packages) | Shared types, Prisma database access, GitHub integration, queues, and intelligence rules |

PostgreSQL stores workspace and repository records. Redis supports background jobs. The API ranks conversations using rules over synchronized records. The [architecture guide](docs/architecture.md) explains how these pieces fit together.

## Contributing

Start with the [contribution guide](CONTRIBUTING.md). For local setup and cleanup, see [local development](docs/local-development.md). For pull requests, follow the [testing guide](docs/testing.md) and the [design guidelines](DESIGN.md) for interface changes.

## License

A project license has yet to be selected. [Third-party notices](THIRD_PARTY_NOTICES.md) cover bundled fonts and dependencies.
