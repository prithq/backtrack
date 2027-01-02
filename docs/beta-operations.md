# Controlled beta operations

Keep public signups closed at the edge until the [release gates](audits/beta-checklist.md)
are signed off. This is a proposed operating procedure. No production environment
has been validated.

## Prepare a release

1. Record a reviewed commit, immutable artifacts and the previous release.
   Build API, worker, Next.js web and documentation from the same revision.
   Pin Node 24 and pnpm 11.1.1. Use the frozen lockfile. Rebuild the web app
   whenever NEXT_PUBLIC_API_URL changes. Serve documentation separately.
2. Terminate HTTPS on owned web, API and docs hosts. Limit forwarded headers
   to trusted proxies. Set FRONTEND_URL and CORS_ORIGIN to the exact web
   origin, BETTER_AUTH_URL and NEXT_PUBLIC_API_URL to the public API origin.
   Exercise cookie login, logout, expiry and blocked origins on those hosts.
   Rate limit public auth and expensive API requests at ingress. Preserve
   raw webhook bytes, enforce size limits and redact callback query strings.
3. Inject secrets privately from a managed store. Rotate BETTER_AUTH_SECRET
   under a planned sign-out window. Never ship database, Redis, OAuth or
   GitHub keys in browser configuration. Follow the [environment reference](../apps/docs/content/hosting/environment.mdx).
   Use separate service identities and restrict production network access.
4. Use encrypted PostgreSQL with a least-privilege runtime DATABASE_URL,
   a migration-only DIRECT_URL and the matching DATABASE_ADAPTER. Use a
   dedicated private REDIS_URL with authentication, TLS, persistence and
   noeviction. Run the worker separately with the same queue and database.
   Test restart and stalled job recovery before adding replicas.
5. Follow [installation authorization](installation-authorization.md).
   Set sign-in callback to /api/auth/callback/github, App setup to
   /api/v1/github/installations/callback, App OAuth to
   /api/v1/github/installations/authorize and signed webhooks to
   /api/v1/github/webhooks, all on the API origin. Use separate client pairs.
   Start with a playground-only grant. Leave AI providers off for this trial.

## Data and rollout

Enable encrypted point-in-time recovery and isolated backup storage. Assign an
owner, recovery objectives and retention before launch. Restore to a fresh
database before each rollout. Check migrations, counts, a sample of tenant
relationships, pending actions, outbox and installation verification. Keep
restored workers disconnected from GitHub and production queues.

Stop old API and worker processes before the authorization upgrade. Drain
writes, record in-flight IDs and take a recovery point. Review pending SQL,
lock duration and disk headroom. Run a single migration job using
`pnpm --filter @backtrack/database exec prisma migrate deploy`, then
`pnpm db:check-drift`. Quarantined installations require owner verification.
Never backfill verification by assumption. Restart one compatible API, check
database health, then worker and web. Confirm owner verification, one queued
sync, signed delivery and a second tenant's denied read before expanding access.

## Monitor and contain

- Alert on sustained API errors, callback failures, signature rejections,
  database saturation, Redis eviction, worker silence, rising queue age,
  expired outbox claims, stale sync checkpoints and unknown write outcomes.
  GET /api/v1/health checks the database only. Check worker progress via
  [operations status](part8-production-reliability.md) and a known sync.
- Route structured logs and exception alerts to a restricted destination.
  Retain request, delivery and job IDs. Exclude bodies, source text, cookies,
  authorization headers, callback URLs and provider credentials. Test alert
  delivery with a harmless staging error.
- On unexpected writes, block mutation ingress, pause dispatch and stop
  workers. Restrict the affected App grant with its owner's authorization.
  Preserve action IDs, timestamps and outbox state. Autonomous execution
  has no production enablement path. There is no operator automation switch.
- For unknown outcomes compare GitHub with Activity before recovery. Follow
  the [reconciliation procedure](part8-production-reliability.md). Never
  reissue blindly or mark success on timeout. Undo can restore supported
  state but cannot retract notifications or external workflow effects.
- For suspected disclosure, isolate affected tenants, revoke compromised
  credentials, preserve sanitized evidence, notify the incident owner and
  determine scope before resuming. Record containment and follow-up checks.

## Rollback

Stop intake and workers. Roll back binaries only after proving the previous
version enforces current authorization and understands the migrated schema.
Otherwise keep service closed and forward-fix. For data loss restore into a
new isolated database, compare GitHub state and committed actions since the
recovery point, then reconcile outstanding deliveries before switching over.
Do not reset shared migrations, restore stale grants or replay a Redis
snapshot against an unmatched database. Repeat tenant and sync checks before
reopening.
