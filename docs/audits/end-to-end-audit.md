# Backtrack end-to-end audit · 27 December 2026

**Release hold.** See the verification matrix below. Scope is the checked-out product, including the workspace redesign. No deployment, shared migration, remote write or automation enablement.

## Baseline

Started on feat/workspace-design at dffa20a, five commits ahead and zero behind the fetched origin/main cb7b2ba. The pre-existing generated apps/web/next-env.d.ts edit stayed outside the audit. Work proceeded on audit/end-to-end-production-readiness. Tests ran in a clean git archive with Node 24, frozen pnpm install, isolated loopback PostgreSQL 16 and Redis 7.2 noeviction. The offline install lacked packages. Online install recovered with registry latency warnings. No developer environment file entered that build. Separate databases held tests, browser data and a disposable legacy schema.

CI reproduction commands in order, plus schema validation and intelligence evaluations

```sh
pnpm install --frozen-lockfile
pnpm db:generate
pnpm db:validate
pnpm --filter @backtrack/database exec prisma migrate deploy
pnpm db:check-drift
pnpm lint
pnpm typecheck
pnpm build
pnpm --filter @backtrack/intelligence test
pnpm --filter @backtrack/web test
pnpm --filter @backtrack/server test:unit
pnpm --filter @backtrack/server test:integration
node packages/intelligence/test/gate-evaluation.mjs
node packages/intelligence/test/gate-regression-evaluation.mjs
node packages/intelligence/test/maintenance-evaluation.mjs
node packages/intelligence/test/writing-evaluation.mjs
node apps/server/dist/server.js
node apps/web/node_modules/next/dist/bin/next start apps/web --hostname 127.0.0.1 -p 3395
node scripts/smoke-routes.mjs
```

All 20 migrations applied from empty, drift, validation, generation, lint, typecheck and build exited zero. Intelligence 61/61, web 38/38, server unit 128/128, required integration run 367/367, zero skipped or failed. Integration globs include the unit tests. Do not sum these as unique tests. Four evaluation programs exited zero. The readiness score contains misses despite successful exit. Smoke failed once on root.

## Confirmed findings at discovery

- **BT01 · P1 · repository contract.** apps/server/src/github/repositories.ts:16–88,292–308 (baseline), packages/database/prisma/migrations/20261221090000_contribution_gate/migration.sql:1. List and detail should return workspace repository metadata. Implicit full-row reads require an unrelated gate column and spread it into JSON, beyond apps/web/src/lib/api/types.ts Repository. On the first 14 migrations, prisma.repository.findMany reproduced P2022 repository.gateRequireEnvironment even for an empty workspace. This can break dependent pages. The supplied Home error alone cannot identify its cause. Project the declared wire fields on all three responses, verify both schemas and require migration alignment for release.
- **BT02 · P1 · CI smoke.** scripts/smoke-routes.mjs:41–46 expects anonymous 307 despite apps/web/src/app/page.tsx:14–17 intentionally serving the public page. Production smoke observed 200 and stopped before checking protected pages. Assert real public content, authentication link and protected destinations. Repeat against the built app.
- **BT03 · P2 · readiness classification.** packages/intelligence/test/gate-evaluation.mjs, packages/intelligence/src/gate.ts prepareGate. Both deterministic and synthetic assisted runs returned 20/22 expected outcomes, one false clarification (informal) and one false ready (unclear purpose). Triage may mislead a maintainer. Inspect source evidence and rerun both gate evaluations without changing fixture expectations.

## Source inventory

Route templates below identify entry points, not successful executions. Web paths correspond to apps/web/src/app, with (app) omitted. API mounts are in apps/server/src/app.ts:39–68. Better Auth handles /api/auth/* before JSON parsing. Public webhook input uses raw signed bytes. Workspace requests depend on authenticated membership and operation-specific permissions in apps/server/src/auth/workspace.ts:68–131. Installation callbacks have a separate state check.

- **apps/server** — @backtrack/config, @backtrack/database, @backtrack/github, @backtrack/intelligence, @backtrack/logger, @backtrack/shared, @octokit/app, @octokit/rest, better-auth, cors, express, helmet, yaml, zod
- **apps/web** — @backtrack/shared, better-auth, next, react, react-dom
- **apps/worker** — @backtrack/config, @backtrack/database, @backtrack/github, @backtrack/intelligence, @backtrack/logger, @backtrack/queue, @backtrack/shared, bullmq, ioredis, zod
- **packages/config** — dotenv, zod
- **packages/database** — @backtrack/intelligence, @backtrack/shared, @backtrack/config, @prisma/adapter-neon, @prisma/adapter-pg, @prisma/client, pg
- **packages/github** — @backtrack/config, @backtrack/database, @backtrack/logger, @octokit/app, @octokit/rest, zod
- **packages/intelligence** — @ai-sdk/anthropic, @ai-sdk/google, @ai-sdk/openai, @backtrack/shared, ai, zod
- **packages/logger** — @backtrack/config, pino, pino-pretty
- **packages/queue** — @backtrack/config, bullmq, ioredis, zod
- **packages/shared** — zod

### Web

- `/[workspace]/actions/[actionId]`
- `/[workspace]/actions`
- `/[workspace]/activity`
- `/[workspace]/autopilot`
- `/[workspace]/comparison`
- `/[workspace]/contributors`
- `/[workspace]/inbox`
- `/[workspace]/insights`
- `/[workspace]/issues`
- `/[workspace]/notifications`
- `/[workspace]/overview`
- `/[workspace]`
- `/[workspace]/pull-requests`
- `/[workspace]/repositories/[repo]/contributors`
- `/[workspace]/repositories/[repo]/health`
- `/[workspace]/repositories/[repo]/issues`
- `/[workspace]/repositories/[repo]`
- `/[workspace]/repositories/[repo]/policy`
- `/[workspace]/repositories/[repo]/pulls`
- `/[workspace]/repositories`
- `/[workspace]/settings`
- `/[workspace]/views`
- `/states`
- `/onboarding`
- `/`
- `/sign-in`

### API · apps/server/src/routes

- `GET /api/v1/workspaces/:organizationId/actions` — actions.routes.ts L41
- `GET /api/v1/workspaces/:organizationId/actions/:actionId` — actions.routes.ts L59
- `POST /api/v1/workspaces/:organizationId/actions/:actionId/undo` — actions.routes.ts L77
- `POST /api/v1/workspaces/:organizationId/repositories/:repositoryId/actions/bulk/preview` — actions.routes.ts L106
- `POST /api/v1/workspaces/:organizationId/repositories/:repositoryId/actions/bulk` — actions.routes.ts L129
- `GET /api/v1/workspaces/:organizationId/repositories/:repositoryId/actions/capabilities` — actions.routes.ts L154
- `GET /api/v1/workspaces/:organizationId/repositories/:repositoryId/actions` — actions.routes.ts L172
- `POST /api/v1/workspaces/:organizationId/repositories/:repositoryId/actions` — actions.routes.ts L190
- `GET /api/v1/workspaces/:organizationId/repositories/:repositoryId/actions/:actionId` — actions.routes.ts L221
- `POST /api/v1/workspaces/:organizationId/repositories/:repositoryId/actions/:actionId/undo` — actions.routes.ts L239
- `POST /api/v1/workspaces/:organizationId/github/installations/start` — github.routes.ts L39
- `GET /api/v1/workspaces/:organizationId/github/installations` — github.routes.ts L58
- `DELETE /api/v1/workspaces/:organizationId/github/installations/:installationId` — github.routes.ts L77
- `GET /api/v1/workspaces/:organizationId/github/installations/:installationId/reconciliation` — github.routes.ts L101
- `POST /api/v1/workspaces/:organizationId/github/installations/:installationId/reconcile` — github.routes.ts L128
- `GET /api/v1/github/installations/callback` — github.routes.ts L160
- `GET /api/v1/health/` — health.routes.ts L7
- `GET /api/v1/workspaces/:organizationId/inbox` — inbox.routes.ts L25
- `GET /api/v1/workspaces/:organizationId/inbox/session` — inbox.routes.ts L46
- `POST /api/v1/workspaces/:organizationId/inbox/items/:issueId/defer` — inbox.routes.ts L63
- `POST /api/v1/workspaces/:organizationId/inbox/items/:issueId/dismiss` — inbox.routes.ts L80
- `DELETE /api/v1/workspaces/:organizationId/inbox/items/:issueId` — inbox.routes.ts L97
- `GET /api/v1/workspaces/:organizationId/intelligence/items/:issueId` — intelligence-evidence.routes.ts L27
- `POST /api/v1/workspaces/:organizationId/intelligence/items/:issueId/decisions` — intelligence-evidence.routes.ts L42
- `GET /api/v1/workspaces/:organizationId/intelligence/insights` — intelligence-evidence.routes.ts L71
- `GET /api/v1/workspaces/:organizationId/health` — intelligence.routes.ts L41
- `GET /api/v1/workspaces/:organizationId/attention` — intelligence.routes.ts L59
- `GET /api/v1/workspaces/:organizationId/intelligence/metadata` — intelligence.routes.ts L77
- `GET /api/v1/workspaces/:organizationId/repositories/:repositoryId/health` — intelligence.routes.ts L95
- `GET /api/v1/workspaces/:organizationId/repositories/:repositoryId/attention` — intelligence.routes.ts L121
- `GET /api/v1/workspaces/:organizationId/notifications` — notifications.routes.ts L30
- `GET /api/v1/workspaces/:organizationId/notifications/unread-count` — notifications.routes.ts L48
- `GET /api/v1/workspaces/:organizationId/notifications/preferences` — notifications.routes.ts L66
- `PATCH /api/v1/workspaces/:organizationId/notifications/preferences` — notifications.routes.ts L84
- `POST /api/v1/workspaces/:organizationId/notifications/read-all` — notifications.routes.ts L106
- `PATCH /api/v1/workspaces/:organizationId/notifications/:notificationId/read` — notifications.routes.ts L124
- `DELETE /api/v1/workspaces/:organizationId/notifications/:notificationId` — notifications.routes.ts L146
- `GET /api/v1/workspaces/:organizationId/operations/status` — operations.routes.ts L12
- `POST /api/v1/workspaces/:organizationId/operations/actions/:actionId/recover` — operations.routes.ts L25
- `POST /api/v1/workspaces/:organizationId/operations/notifications/:eventId/recover` — operations.routes.ts L42
- `GET /api/v1/workspaces/:organizationId/repositories/:repositoryId/policy` — policy.routes.ts L26
- `POST /api/v1/workspaces/:organizationId/repositories/:repositoryId/policy/sync` — policy.routes.ts L40
- `POST /api/v1/workspaces/:organizationId/repositories/:repositoryId/policy/validate` — policy.routes.ts L54
- `GET /api/v1/workspaces/:organizationId/repositories/:repositoryId/policy/evaluations` — policy.routes.ts L73
- `POST /api/v1/workspaces/:organizationId/repositories/:repositoryId/policy/evaluate` — policy.routes.ts L92
- `GET /api/v1/workspaces/:organizationId/repositories` — repository.routes.ts L32
- `GET /api/v1/workspaces/:organizationId/repositories/:repositoryId` — repository.routes.ts L51
- `POST /api/v1/workspaces/:organizationId/github/installations/:installationId/sync` — repository.routes.ts L76
- `PATCH /api/v1/workspaces/:organizationId/repositories/:repositoryId` — repository.routes.ts L102
- `GET /api/v1/workspaces/:organizationId/saved-views` — saved-views.routes.ts L30
- `POST /api/v1/workspaces/:organizationId/saved-views` — saved-views.routes.ts L43
- `GET /api/v1/workspaces/:organizationId/saved-views/:viewId` — saved-views.routes.ts L56
- `PATCH /api/v1/workspaces/:organizationId/saved-views/:viewId` — saved-views.routes.ts L73
- `DELETE /api/v1/workspaces/:organizationId/saved-views/:viewId` — saved-views.routes.ts L90
- `POST /api/v1/workspaces/:organizationId/saved-views/:viewId/duplicate` — saved-views.routes.ts L107
- `PUT /api/v1/workspaces/:organizationId/saved-views/:viewId/default` — saved-views.routes.ts L124
- `DELETE /api/v1/workspaces/:organizationId/saved-views/:viewId/default` — saved-views.routes.ts L141
- `GET /api/v1/workspaces/:organizationId/repositories/:repositoryId/relationships` — semantic.routes.ts L17
- `POST /api/v1/workspaces/:organizationId/repositories/:repositoryId/relationships` — semantic.routes.ts L23
- `GET /api/v1/workspaces/:organizationId/repositories/:repositoryId/gate` — semantic.routes.ts L45
- `POST /api/v1/workspaces/:organizationId/repositories/:repositoryId/gate` — semantic.routes.ts L52
- `GET POST /api/v1/workspaces/:organizationId/communication` — semantic.routes.ts L78
- `POST /api/v1/workspaces/:organizationId/repositories/:repositoryId/sync` — sync.routes.ts L44
- `GET /api/v1/workspaces/:organizationId/repositories/:repositoryId/sync-runs` — sync.routes.ts L69
- `GET /api/v1/workspaces/:organizationId/repositories/:repositoryId/sync-runs/:syncRunId` — sync.routes.ts L88
- `GET /api/v1/workspaces/:organizationId/repositories/:repositoryId/issues` — sync.routes.ts L113
- `GET /api/v1/workspaces/:organizationId/repositories/:repositoryId/pulls` — sync.routes.ts L138
- `GET /api/v1/workspaces/:organizationId/repositories/:repositoryId/contributors` — sync.routes.ts L163
- `GET /api/v1/workspaces/:organizationId/repositories/:repositoryId/activity` — sync.routes.ts L188
- `GET /api/v1/workspaces/:organizationId/repositories/:repositoryId/metrics` — sync.routes.ts L213
- `POST /api/v1/github/webhooks` — webhook.routes.ts L17
- `GET /api/v1/workspaces/:organizationId/ai` — workspace-ai.routes.ts L13
- `PUT /api/v1/workspaces/:organizationId/ai` — workspace-ai.routes.ts L20
- `POST /api/v1/workspaces/` — workspace.routes.ts L27
- `GET /api/v1/workspaces/` — workspace.routes.ts L47
- `GET /api/v1/workspaces/:organizationId` — workspace.routes.ts L63
- `GET /api/v1/workspaces/:organizationId/membership` — workspace.routes.ts L95

### Persistence · packages/database/prisma/schema.prisma

44 models — User, Session, Account, Verification, Organization, Member, Invitation, GitHubInstallation, Repository, GitHubInstallationState, GitHubActor, WebhookDelivery, OutboxEvent, Issue, IssueAssignee, PullRequest, PullRequestRequestedReviewer, IssueComment, PullRequestReview, PullRequestReviewComment, RepositoryLabel, Milestone, IssueLabel, RepositoryCommit, RepositoryContributor, SyncRun, RepositoryMetricSnapshot, MaintenanceAction, SavedView, SavedViewDefault, Notification, NotificationPreference, AttentionNotificationState, InboxItemState, IntelligenceDecision, RepositoryPolicy, PolicyRevision, PolicyEvaluationRun, PolicyEvaluation, Analysis, AnalysisUsage, WorkspaceAI, RelationshipReview, GateReview

32 enums — GitHubInstallationStatus, GitHubAccountType, RepositoryAvailability, GitHubActionType, GitHubActionTargetType, GitHubActionStatus, SavedViewSurface, SavedViewVisibility, NotificationCategory, AttentionNotificationSubjectKind, AttentionNotificationSeverity, WebhookDeliveryStatus, OutboxEventStatus, GitHubActorType, IssueState, IssueStateReason, PullRequestState, PullRequestReviewState, SyncType, SyncStatus, SyncPhase, InboxItemWorkflowState, IntelligenceDecisionKind, IntelligenceDecisionValue, RepositoryPolicyStatus, PolicyRevisionStatus, PolicyMode, PolicyResourceKind, PolicyEvaluationTrigger, PolicyEvaluationRunStatus, PolicyEvaluationStatus, AnalysisStatus

Migration order — auth_workspaces_github, part3_github_pipeline, repair1_canonical_conversation_identity, repair2_reconciliation_fairness, repair2_review_sync_state, repair21_reconciliation_active_run, repair21_review_retry_state, part7_safe_actions, part7b_saved_views, part7c_notifications, stage8_production_reliability, stage9_maintenance_inbox, stage10_evidence_intelligence, stage11_policy_shadow, analysis, workspace_ai, analysis_provenance, analysis_recovery, relationship_review, contribution_gate

### Queue routing · packages/queue/src/names.ts

- analysis — analyze
- githubWebhooks — dispatchOutbox, processWebhookDelivery
- githubSync — initialRepositorySync, incrementalRepositorySync, reconcileRepository, executeGitHubAction
- repositoryMetrics — calculateRepositoryMetrics, pruneWebhookPayloads
- notifications — processNotificationEvent, scanAttention

### Test inventory

- apps/server — actions-api.test.ts, actions-policy.test.ts, actions-reconciliation.test.ts, ai-settings.test.ts, analysis.test.ts, api.test.ts, communication.test.ts, gate.test.ts, inbox-ranking.test.ts, inbox.test.ts, installation-state.test.ts, installations.test.ts, integration-gating.test.ts, intelligence-api.test.ts, intelligence-attention.test.ts, intelligence-evidence-api.test.ts, intelligence-evidence.test.ts, intelligence-health.test.ts, metrics.test.ts, notifications-unit.test.ts, notifications.test.ts, operations.test.ts, outbox-dispatch.test.ts, outbox-tenancy.test.ts, policy-api.test.ts, policy-schema-evaluator.test.ts, queue.test.ts, reconciliation.test.ts, repository-sync.test.ts, retention.test.ts, saved-views.test.ts, semantic.test.ts, sync.test.ts, webhook-ingestion.test.ts, webhook-signature.test.ts, workspace.test.ts
- apps/web — ai-settings.test.ts, communication.test.ts, format.test.ts, gate.test.ts, inbox-view.test.ts, inbox.test.ts, notifications.test.ts, policy-view.test.ts
- packages/intelligence — communication.test.mjs, decision.test.mjs, gate-corrections.test.mjs, gate-extraction.test.mjs, gate-validation.test.mjs, gate.test.mjs, provider.test.mjs, semantic.test.mjs, writing-grounding.test.mjs
- apps/worker — see server integration tests

## Verification ledger

**BT01 resolved for metadata.** In apps/server, `REQUIRE_INTEGRATION=1 pnpm exec tsx --test test/intelligence-api.test.ts` initially passed 10 and failed the new key-set assertion on the two extra fields gateRequireEnvironment and attentionScannedAt. After explicit Prisma selection, 11/11 passed. The isolated 14-migration probe used a schema-compatible SQL fixture, a real member and service calls for list, detail and activation. One row returned, ID matched and activation returned true. A Prisma create on that schema still failed with P2022. Full migration remains mandatory. No shared database was used to verify this.

**BT02 resolved.** Built route smoke now verifies anonymous copy and sign-in href, plus same-origin sign-in destinations and 307 status on all four protected requests. Passed locally.

**BT04 · P2 · mobile repository navigation · resolved.** apps/web/src/components/shell/tabs.tsx:14–32 previously scrolled only on pathname changes. Open the policy tab on desktop then reduce to 390 CSS pixels. The transparent strip left the active tab offscreen at x=472 over high-detail artwork. Users lost the selected section. A ResizeObserver on strip and active tab now adjusts horizontal scroll only when needed, with an opaque paper background. Chromium checked the active link against both strip edges after resizing through 1440, 390, 320, 768 and 1024. The selected bounds at 390 became 336–378 and at 320 became 266–308. Text #616161 on white has about 6.2:1 contrast. See the before and after images below.

**BT05 · P2 · notification read state · resolved.** apps/web/src/components/notifications/notification-item.tsx:94–131 and apps/web/src/lib/notifications.ts notificationDestination. Two synthetic unread notices without target metadata rendered as static content plus dismiss. Clicking a title did nothing and both stayed unread. Users needed a way to mark one read without dismissing it or marking the entire list. A named button now invokes the same server-backed callback for an unread row without a destination. With two such rows, mark one and reload, then mark all and reload. The built browser page showed 2, 1, 1, then no unread count twice. Linked rows keep their existing navigation. The first browser attempt at mark-all selected a hidden menu duplicate. The successful verification located the visible control by role.

**BT06 · P1 · activity accuracy · resolved in controlled tests.** Baseline apps/server/src/github/query.ts:392–614 filtered and ordered both opens and completions by creation time, paginated using the truncated sample size, attributed completion to the author and mapped pending reviews to 1970. The Activity page and Home chart could miss recent work and identify the wrong actor. In apps/server/test/intelligence-api.test.ts the original query returned 0 instead of 3 recent events on older work. The test failed before the correction. Each event type now reads by its own time, breaks ties by ID, counts saturated streams, omits unsubmitted reviews and leaves undocumented actors unknown. The focused suite passed 12/12, including a recent merge, two tied closures, one-item pages and an unsubmitted review. The additional count queries trade some database work for accurate totals. Offset pagination under concurrent ingestion remains unbenchmarked.

**BT07 · P3 · navigation copy · resolved.** apps/web/src/app/landing/demos.tsx:16–17 and home.tsx:88 instructed visitors to open Today. The implemented destination is Inbox (apps/web/src/lib/navigation.ts:47). Visitors could not find the named section. Updated both samples. Keyboard activation in the production build displayed the Inbox example.

**BT08 · P2 · nested error state · resolved.** apps/web/src/app/(app)/[workspace]/not-found.tsx:11–18 displayed “Workspace not found” inside a valid signed-in workspace for an absent action, implying membership was lost. Both actions/[actionId]/page.tsx:32–36 and repositories/[repo]/page.tsx:47 use this boundary. Replaced the copy with neutral page availability guidance. Playwright verified the new heading on both missing targets. A second account received a 404 on the first workspace.

**BT09 · P3 · roadmap · resolved.** docs/roadmap.md:24–25 said there was no AI endpoint. The mounted workspace settings and bounded preview routes in apps/server/src/app.ts:46–50, routes/workspace-ai.routes.ts:13–20 and routes/semantic.routes.ts:17–65 contradict that description. Operators could miss consent and budget configuration. Updated the checkout description and verified links against stage documents, route inventory and passing ai-settings, semantic, gate and communication suites. No provider was enabled.

## Final assessment

**Not ready for release.** Isolated CI and local workflows support continued testing. An authenticated comparison to the designated installation is still blocked. Verify the target migration history separately before rollout. An HTTP 200 on Home or a healthy database connection cannot establish schema compatibility.

|Severity|Confirmed|Resolved|Open|Blocked verification outside those counts|
|---|---:|---:|---:|---|
|P0|0|0|0|Live repository safety and deployment parity remain release gates|
|P1|3|3|0|GitHub App lifecycle, synchronized totals and remote mutation/undo|
|P2|4|3|1|BT03 lacks independent real-world validation|
|P3|2|2|0|Manual assistive technology testing outstanding|

**BT03 remains open as a documented preview limitation.** See docs/stage15c-contribution-gate.md:20–30,46–52, packages/intelligence/src/gate.ts:192–315 and test/gate-held-out.mjs:81,95–100 in that package. The extractor looks for structural evidence. It misses a free-form description and accepts a populated but vague purpose. Neither a string match on the held-out text nor changing the gold labels would validate generalization. Keep human review, define an independent validation corpus for vague intent and informal reports before changing this preview. The separate regression set matched 19/19 in both modes with 51/51 supported references. Writing evaluation reported 42/42 intents and 46/46 references. No real provider accuracy is inferred.

### Journey and feature matrix

Verified means observed within the stated scope. API tests with controlled GitHub responses do not establish live behavior. Paths below are relative to apps/web/src, apps/server/src or the explicitly named package. Server tests are under apps/server/test.

|Journey / capability|UI and implementation|Backend, persistence and evidence|Result and limits|
|---|---|---|---|
|1. Public visit and sign-in|Landing → sign-in → email form|Better Auth cookie, User, Account and Session. Browser signup, invalid password 401, valid returning sign-in, protected redirect|Verified for email. GitHub OAuth Blocked|
|2. Onboarding|Workspace name and slug → settings|Workspace POST, Organization and owner Member. Browser and api.test.ts|Verified locally|
|3. Installation|Settings exposes install and sync|github/installations.ts and installation-state.ts, state consumption, callback, admin permission, soft removal, suspension and reconnect tests|Partially verified. Live installation Blocked|
|4. Ingestion|Projects, issues, pulls, contributors and activity|Signed raw webhook → WebhookDelivery and OutboxEvent → sync worker → Issue, PullRequest, comments, reviews, commits and SyncRun. Webhook, sync, reconciliation, metrics and retention tests|Partially verified. Browser rows seeded directly. No remote count comparison|
|5. Home and Inbox|Home reads getWorkspaceHealth and getInbox in app/(app)/[workspace]/page.tsx:27–50|inbox/service.ts:117–208 bounds each scan to 1,000. ranking.ts:59–172 orders evidence and reconsiders changed dismissals. Stable cursor tests in inbox.test.ts|Verified on four synthetic conversations. Active count changed from four to three after deferral. Missing health showed dashes|
|6. Evidence|Opened issue detail, observed owner gap, age and insufficient description|Intelligence evidence API and tests cover quality, blocked labels, review wait, staleness, backlog, confidence, missing facts and changed evidence|Partially verified. No live ground truth|
|7. Workflow|Tomorrow → defer POST 200 → reload → Deferred 1 and Restore control|InboxItemState scoped by member, workspace and issue. Filtering, expiry, dismissal, escalation, session progress and bulk partial skips tested|Verified for local deferral. Other transitions Partially verified through API tests|
|8. Views|Issues → Save view → manage → Set default → reload|201 create, 200 default, Clear default visible. SavedView and SavedViewDefault. saved-views.test.ts covers visibility, edits and deletion|Verified for creation and default, other management Partially verified|
|9. Metrics and history|Overview, per-project health, activity chart and event list|Metric snapshots, freshness and partial data, groupBy in intelligence/service.ts:244. BT06 regression and metrics.test.ts|Partially verified. No production scale baseline. Dashboard covers latest 100 events with truncation notice|
|10–11. Policy and Shadow Mode|Policy page and Autopilot show unavailable state without a synced file|policy/schema.ts, service.ts:830–951, evaluator.ts and policy-api tests cover revision binding, permissions, invalid and disabled inputs, limits, history and zero actions/outbox writes|Verified for fixture simulation. Live default-branch refresh Blocked|
|12. Recommendations|Trust selector describes planned levels in components/dashboard/controls.tsx:66–90|policy/actions.ts:35–50,90–94,153–184 caps execution. Matching is simulated. Evidence feedback fingerprints and analysis identities are separate from execution authority|Partially verified for review. Automatic execution Not implemented|
|13–14. Actions and audit|Action list and missing detail rendered. Success path simulated at API/worker level|actions-api, actions-policy and actions-reconciliation tests cover assignment, reversal, request keys, duplicate requests, authorization, stale targets and outcome recording|Partially verified. No live write, undo or browser inspection of a successful remote action|
|15. Notifications|Page, preferences, bell and read controls|Worker tests cover recipients, actor exclusion, dedupe, bulk, defaults, transition and recovery. Browser read-one/read-all persisted|Partially verified. Cross-tab timing and live webhook delivery unverified|
|16. Switching and sign-out|Created second workspace through API, switched via sidebar, first workspace item absent. Sign-out returned to login|Outside account got 404, workspace and tenant tests cover role boundaries. Session resolved in middleware/auth.middleware.ts|Verified locally for switching and sign-out. Natural expiry and active revocation Partially verified|
|Optional intelligence|Settings, sample relationships, readiness and writing previews|WorkspaceAI, Analysis, AnalysisUsage and review rows. Consent, spending, recovery and review tests with offline adapters|Partially verified. BT03 Failed on two outcomes. Hosted provider Not applicable to offline run|
|Operations|Health and role-restricted operations API, no separate operations page required|operations.test.ts, outbox tests, queue tests and real disposable worker startup|Verified for controlled scenarios. Production failure recovery Blocked|

### Safety and operations review

- Better Auth consumes the raw stream before Express JSON. Webhook authenticity is independent of cookies. Workspace membership is checked server-side. Role parsing distinguishes owner from admin. Repository access also requires the organization key. Missing and invalid webhook signatures, duplicated delivery, deleted or suspended installations and cross-tenant reads have controlled negative coverage. No exhaustive proof of every endpoint or session interleaving is claimed.
- Database evidence includes schema.prisma:223–289,988–1023,1078,1094–1150,1228,1291,1426. Repository identity is unique within an organization. Composite foreign keys bind installations and repositories. Per-user defaults, inbox records and preferences have distinct keys. Notification read and dismissal timestamps are nullable. Action idempotency keys are unique within a workspace. Checkpoints are separate from last successful sync. Fresh migration and drift checks passed. The older-schema probe reproduced the gap. Upgrade under live traffic, lock duration, production cardinality and full query plans remain untested.
- GitHub retries depend on classified responses and retry headers in packages/github/src/client.ts:104–166 and errors.ts:64 onward. Sync tests cover overlap, stale updates, bounded review batches, dirty retries and checkpoint behavior. API rate-limit responses at real scale and discussion parity were not verified. No dedicated discussion model or route was found. Do not expect parity for unsupported content.
- Manual actions are issue close/reopen, assign/unassign, add/remove label and pull close/reopen per actions/policy.ts:18–38. Reversals use linked actions. See actions/service.ts:367–444 and apps/worker/src/processors/actions.processor.ts:98–168,261–435. Claims, token-conditional settlement, state and permission checks, remote reconciliation and bounded retries have tests, including lost responses. operations/service.ts:94–152 restricts recovery and increments recoveryCount. No change to these paths. There is no verified autonomous execution chain binding recommendation fingerprints, fresh evidence, switches, risk budgets, scheduler and compensation. Full Act, autonomous undo and execution UI are Not implemented on this branch. Analysis usage limits do not authorize repository writes.
- Five worker pools and eleven job names are listed above. apps/worker/src/schedulers.ts:19–54 schedules dispatch, reconciliation, metrics, pruning and attention scans. lifecycle.ts:63–92,146–154 covers concurrency, stalled tasks and bounded shutdown. outbox-dispatch.ts:299–494 handles publication and retry. Tests verified competing claims, duplicate jobs, stale owners and failed outbox states. An empty worker run with `node apps/worker/dist/index.js` verified both connections, started BullMQ and exited 0 after SIGTERM. Soak tests, Redis failover and shutdown while holding remote work remain unverified.
- Use the direct URL for migrations and a correctly selected adapter for runtime. packages/database/src/client.ts:17–39 defaults to Neon and uses a singleton. Tests explicitly selected postgres. packages/config/src/index.ts:57–160 validates auth URLs, secret, adapter, Redis and GitHub settings. Verify public API URL at frontend build time, origin agreement, valid signing material, migration status, noeviction, separate worker supervision and protected operations access before release. Health routes use SELECT 1, which cannot prove worker readiness. Error middleware logs error objects while mapping 500 responses to generic text. No credential disclosure was established. Production log redaction for third-party failures remains unverified.
- The browser build used local Instrument Sans, Newsreader and IBM Plex Mono. Baseline static output occupied 3.7 MiB on disk. One 1024px Home sample summed 800,337 bytes in resource timing with browser routing enabled. These are different measures, not a performance delta. Notification polling deduplicates timers per key and skips hidden tabs (lib/notification-store.ts:46,155–184). A health query-count regression passed. No general N+1 absence, bundle improvement, load capacity or Web Vitals claim is justified.

### Verification record and artifacts

Final checks used the command list above. Frozen offline reinstall succeeded after initial dependency retrieval. Node 24.22.0 and pnpm 11.1.1 were used. The first integration rerun with the metadata assertion and the subsequent run after workspace fixes passed 368/368 each. The final run including BT06 passed 369/369 across 44 suites. All reported test runs below had zero cancellations and skips.

|Check|Baseline|Final|
|---|---|---|
|Generate, validate, deploy, drift|Passed|Passed on a second empty database, no schema difference|
|Lint and types|Passed|Passed, 17/17 Turbo type tasks|
|Production build|Passed|Passed, 10/10 tasks including seven cache hits|
|Intelligence|61 passed|61 passed|
|Web|38 passed|38 passed|
|Server unit|128 passed|128 passed|
|Required server integration including unit files|367 passed|369 passed|
|Built route smoke|Failed at root|Passed|
|Playwright public and workspace regressions|Defects in ledger|Both passed|

One intermediate build exited 1 when Turbo attempted git ls-files in a temporary archive without Git metadata. Repeated install, lint, typecheck, build and web tests in a fresh temporary git init checkout with the final application files. Compared changed application files byte-for-byte. The browser helper initially caused three no-undef lint errors. Corrected browser references, repeated pnpm lint and both browser checks successfully. Prisma displayed a major version update notice. The legacy fixture import also emitted existing-schema and long identifier notices. No dependency upgrade or migration change was made.

The maintenance evaluation file only exports a function. Running it as a script alone produced no metrics. Explicit execution used `node --input-type=module -e 'import {evaluate} from "./packages/intelligence/test/maintenance-evaluation.mjs";console.log(JSON.stringify(await evaluate()))'`. Across 36 offline pairs and eight positives the classified results had precision 1 and recall at 12 of 0.625. Three relevant pairs were not retrieved. This is a small synthetic sample, not an estimate for real repositories.

#### Browser protocol

Used external Playwright Chromium, a production Next build and compiled Express API, loopback ports 3395 and 4395, synthetic Better Auth users and disconnected synthetic repository data. Browser requests outside these two origins were blocked. No repository API responses were mocked in the browser. Direct fixture inserts into a dedicated database supplied three issues, a PR and notifications. This does not test remote ingestion.

All 26 page templates listed above were opened at 1920, 1440, 1280, 1024, 768, 390 and 320 CSS pixels by resizing the same page. Final 182 observations had no document-width overflow, one h1 each and no unexpected route changes. The state gallery intentionally contains error examples. The action detail used a missing identifier. Captured 78 full-page screenshots in the final matrix and inspected desktop/mobile overviews plus selected details. Only a synthetic subset is retained. Horizontal tab scrolling is intentional. Native mobile navigation restored focus on Escape, Ctrl+K focused search, and landing keyboard navigation, workflow and FAQ interactions passed under reduced motion. A preliminary innerText heuristic counted hidden menu items, so those counts were discarded. Accessibility tree spot checks do not replace manual screen-reader, zoom, contrast, touch, animation or cross-browser checks. Every control combination, stale response race, modal, live loading state and concurrent submission was not exhaustively exercised.

The [browser regression helper](browser-regression.mjs) exports verifyPublicPage and verifyWorkspace. Supply separate Playwright pages for the local addresses above, first anonymous and then signed into a disposable audit-lab workspace with repository core, no target named missing and one unread notice titled Audit regression probe with no destination. The check marks this fixture read. Use a fresh fixture per run. No saved login, real IDs or credentials are included.

- [Landing desktop](screenshots/landing.webp) and [mobile](screenshots/landing-mobile.webp)
- [Home desktop](screenshots/home.webp) and [mobile](screenshots/home-mobile.webp)
- [Inbox desktop](screenshots/inbox.webp), [mobile](screenshots/inbox-mobile.webp) and [evidence](screenshots/evidence.webp)
- [Activity](screenshots/activity.webp), [navigation](screenshots/navigation.webp) and [missing action](screenshots/not-found.webp)
- [Policy before](screenshots/policy-before.webp) and [after](screenshots/policy-after.webp)

#### External release gate

At discovery and again after local regression, `gh api repos/pritpnow/backtrack-playground` returned 404. A noninteractive read of HEAD could not resolve the private repository. A read-only App installation check via apps/server/src/github/app.ts:13–56 raised DataError before an authenticated response. These results cannot establish repository existence, permission level or installation status. No playground contents were retrieved and no remote changes were attempted. User-provided counts remain unverified. Supply authorized CLI access and valid local App configuration before the next session.

For the next check, keep automatic actions disabled, confirm the exact installation grant, capture the paginated issue and pull sets separately at one cutoff, distinguish open, closed, draft and merged states, and match by repository and number. Compare labels, comments, reviews, freshness and supported metrics against a clean sync. Inspect evidence and ledger rows before testing any permitted playground-only action and reversal. Stop on an ambiguous outcome. Do not change fixture expectations. Confirm deployment migration status and complete the licensing, asset and third-party notice review from docs/roadmap.md before release.

### Diff review

Relative to dffa20a, the implementation commits are 2761b19 (repository select and test), b94bf96 (smoke), 07cd5db (tabs), 66aab9c (notification fallback), 879229a (activity and test), eac7978 (copy and browser checks), eac3262 (test globals). Documentation started at 4c0b3a3 and roadmap corrections are in db6be96. Reviewed the changed files and ran git diff --check. No auth, migration, worker execution, schema, production fixture or dependency changes. The generated next-env.d.ts edit remains outside commits. No merge, push, infrastructure deployment or hosted database change.

## Follow-up · 29 December 2026

**CLI access restored. Live App verification remains blocked.** This supersedes the earlier CLI 404. A GET of the designated private repository succeeded. The GitHub App installation lookup returned DataError before authentication. The local configuration lacked a parseable complete PEM. No tokens, repository content, private identifiers or screenshots from this run are included.

Ran all migrations in a fresh disposable PostgreSQL instance. Used the existing runRepositorySync client injection point (packages/github/src/sync.ts:168–217) with Octokit requests restricted to GET on the designated repository via the authenticated GitHub CLI. Local workspace membership and installation linkage were synthetic. Executed the underlying issue, pull, comment, review and commit phases with since=null. Independently reread GitHub lists via the same authorized transport and compared them to persisted rows, calculateRepositoryMetrics, listInbox and getItemIntelligence. No App token, webhook, worker dispatch, hosted database, external AI or GitHub mutation was involved.

- **Verified for this snapshot.** Conversation and PR counts matched. Title, body, issue state, attached label names, assignee counts, draft and merge flags matched. Open issue, open PR, draft, unassigned and stale totals matched. Issue comment IDs and bodies and submitted review IDs and states matched. An approved review and a request for changes were both represented. There were no dirty review rows.
- **Explained differences.** The issue facade and PR object IDs differ across GitHub endpoints. PR identities matched the pulls endpoint. Initial ingestion skips PR facades (sync.ts:280–291) and joins by repository and number (packages/github/src/persist-issues.ts:200–212). The unused label was absent because persistence synchronizes attached labels (persist-issues.ts:278,330–335). Full unused-label catalog synchronization is not verified.
- **Inbox.** The scan covered every open conversation without truncation. Independently applying packages/shared/src/attention.ts:188–245 yielded zero eligible items, matching the empty inbox. Open work was newer than every age threshold. Separate intelligence findings do not independently promote conversations into the queue. No dates or labels were changed to force eligibility.
- **Partially verified.** All conversations returned intelligence attached to the expected number and title. Every quality finding carried evidence. This checks evidence presence, not the correctness of each judgment. Discussion ingestion, independent commit parity, all latency metrics, live triage, App permissions, writes and reversal remain unverified. No remote configuration was changed. Release recommendation remains unchanged.

### App-authenticated follow-up · 29 December 2026

This supersedes the earlier App access blocker. The installation initially granted only metadata (403 for issues, pulls and commits). After approval all three requests returned 200 with read-only permissions. The installation covers all repositories on the installing account. Only the designated playground was queried.

A temporary audit harness initialized the installation client from apps/server/src/github/app.ts and passed it to runRepositorySync. An initial attempt stopped before the first phase. Initializing the installation token before applying the scoped repository GET guard allowed all five phases to complete. Compared the resulting fresh local PostgreSQL data with separate read-only CLI requests. Checked conversation fields, open and draft totals, assigned label sets, comment bodies and IDs, review IDs and states, unassigned and stale counts matched. Zero review refresh failures. The same unused label remained absent. Evidence was present for all quality findings. The full open-item scan produced zero eligible items, consistent with age thresholds.

App authentication and direct sync are **Verified** for this snapshot. Workspace linkage was provisioned locally. The browser installation callback, real queued dispatch, webhook delivery and remote action/undo remain unverified. No write permissions were granted or used. The disposable database was removed. Release remains on hold.
