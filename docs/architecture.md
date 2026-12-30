# Architecture

A workspace groups repositories and members. API routes call its identifier
`organizationId`. A user session identifies the actor. A GitHub App
installation grants repository access. Both boundaries matter when checking
whether a member can act on a particular issue.

## Monorepo map

The pnpm workspace uses TypeScript and Turborepo. Follow the links to source.

| Directory | Responsibility |
| --- | --- |
| [apps/web](../apps/web/src) | Next.js App Router, React, Tailwind CSS, session guard and API clients |
| [apps/server](../apps/server/src) | Express 5, Better Auth, access checks, inbox ranking, policy and actions |
| [apps/worker](../apps/worker/src) | Outbox dispatch, BullMQ processors, reconciliation, schedules and notification delivery |
| [packages/config](../packages/config/src) | Root dotenv loading and Zod validation |
| [packages/database](../packages/database) | Prisma schema, migrations, client and PostgreSQL adapters |
| [packages/github](../packages/github/src) | Octokit, installation access, sync, persistence and action implementation |
| [packages/intelligence](../packages/intelligence/src) | Inference contracts, synthetic relationship evidence, retrieval and clustering |
| [packages/logger](../packages/logger/src) | Shared Pino logging |
| [packages/queue](../packages/queue/src) | Redis connections, queues and job contracts |
| [packages/shared](../packages/shared/src) | Shared schemas and types |

## From GitHub to the inbox

1. GitHub owns external repository state. The API verifies webhook signatures
   against raw bytes and records delivery and pending work in PostgreSQL.
   The worker dispatches outbox rows to BullMQ over Redis. Redis transports
   jobs. PostgreSQL holds the durable record.
2. Workers synchronize repository data, reconcile missed changes and compute
   metric snapshots. See the [GitHub pipeline](part3-github-pipeline.md).
3. The API computes [health and attention](part6-backend-intelligence.md)
   from persisted data. The [inbox](part9-maintenance-inbox.md) ranks a
   bounded set of conversations and applies personal defer and dismiss state.
   The drawer exposes [evidence and uncertainty](part10-evidence-intelligence.md).
   The browser displays the server's reasons and ordering.

## From a decision to a write

- **Personal workflow** changes Backtrack state. Recording feedback on a
  finding has no GitHub effect.
- **Policy evaluation** validates untrusted YAML, saves immutable revisions
  and records [shadow recommendations](part11-policy-shadow-mode.md).
  Every evaluation has `executed=false` and creates no action or outbox job.
- **Confirmed triage** checks membership, repository, permissions and expected
  state. The API saves a MaintenanceAction and its outbox event atomically.
  The worker checks authority and state before writing to GitHub. Delivery
  can repeat. A lost response can leave the remote outcome unknown even when
  a database lease prevents stale local updates. Reconcile before retrying.

See [actions and undo](part7-safe-triage.md), [bulk preview and saved views](part7b-triage-productivity.md),
[in-app notifications](part7c-notifications.md) and [recovery](part8-production-reliability.md).
For visual work use [DESIGN.md](../DESIGN.md). The [foundation](part4-design-foundation.md),
[direction](part5-design-direction.md) and [frontend audit](FRONTEND_IMPLEMENTATION_AUDIT.md)
record earlier iterations.

## Offline semantic maintenance

[Stage 15B](stage15b-semantic-maintenance.md) adds two explicit admission steps for fixed synthetic reports. PostgreSQL Analysis rows and the existing worker outbox carry embeddings and decisions. The API recomputes bounded groups from current evidence and persists administrator feedback separately. Reads never enqueue inference. The path does not join live issue content or enqueue GitHub actions.

## Selected workspace endpoints

Check [mounts](../apps/server/src/app.ts) and [handlers](../apps/server/src/routes)
for authorization, parameters and other routes.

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

GET  /api/v1/workspaces/:organizationId/repositories/:repositoryId/relationships
POST /api/v1/workspaces/:organizationId/repositories/:repositoryId/relationships

GET  /api/v1/workspaces/:organizationId/operations/status
POST /api/v1/workspaces/:organizationId/operations/actions/:actionId/recover
POST /api/v1/workspaces/:organizationId/operations/notifications/:eventId/recover
```

[Stage 15C](stage15c-contribution-gate.md) uses the same admission lock, outbox, Analysis records and usage ledger for explicit offline readiness decisions. The worker reconstructs each fixed source and repository profile. GateReview appends shared feedback to the exact analysis. Current relationship context is read separately. No live issue or pull request enters the decision task.

## Maintenance communication

[Stage 15D](stage15d-maintenance-writing.md) shares one bounded snapshot resolver across the API and worker. The existing Analysis finding stores the validated synthetic capture. Admission uses the maintenance outbox and usage lifecycle. A workspace request anchors on the first selected fixture repository and binds the whole selected scope to its fingerprint. Read paths reconstruct compatible evidence without scheduling inference. Draft edits stay on the client.

[Contributor care and focused sessions](stage15e-focus.md) reuse deterministic inbox evidence and personal decisions. A private plan persists under the current membership and rechecks access before progress.
