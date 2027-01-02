# Controlled beta release checks

Start from origin/main 8c9377d, after #21 (sessions), #23 (documentation) and
#22 (installation ownership). Main CI 52986124802 passed. The local Care tip
is an ancestor. Local Autopilot c138d37 contains six foundation commits
through 4a93d34 followed by older authorization work. Preserve both branches.
No application deployment or autonomous dispatch is authorized.

- [x] Inventory and isolate. Node 24, pnpm 11, clean checkout, private loopback
  PostgreSQL 16 and Redis 7.2. Frozen install, generate, validate, deploy,
  drift, lint and typecheck passed.
- [x] A. Preserve both loaded queue review and persistent care. Hide the
  project identifier after project loss. Verify concurrent start, resume,
  skip, defer, review, completion, stale evidence, isolation and keyboard return.
- [ ] B. After A, verify strict UTC session boundaries in three zones,
  callback replay, membership, ownership and revocation. Trace repository
  reads, writes and worker dispatch. Block on any cross-tenant disclosure.
- [x] C. After B, isolate foundation commits. Check clean and upgrade drift,
  fresh evidence and revision, identical retry identity, lock release and
  no reachable execution without lifecycle support.
- [ ] D. Require separate approval before live execution. Track configuration
  and trust, schedules and budgets, worker revalidation, terminal recovery,
  compensation, emergency stop and management UI separately.
- [ ] E–F. Pass built routes, real browser checks at 320/375/768/1024/1440,
  authenticated workflows, dependency review and all CI suites.
- [ ] G. Confirm playground-only App grant, installation, ingestion, webhook,
  worker, policy simulation, human action, undo and removal with live evidence.
- [ ] H. Check secrets, backups, restore rehearsal, monitoring, rollback,
  licensing and public claims. Require reviewed diffs and passing CI before merge.

## Care verification

An inactive project still returned its ID in a saved session. A regression
assertion failed on the old predicate. The same filter now controls planning
and session scope. All 19 Inbox integration cases passed, none skipped.
Chromium with a synthetic workspace returned focus to Start review. A separate
five-item persistent session survived reload and reported one reviewed,
three skipped, one deferred and zero remaining. The loaded review and saved
session have distinct behavior. No layout change or GitHub write was needed.

## Release assessment · 2 January 2027

**NOT READY.** Keep public access closed. The following is evidence for a
controlled evaluation. It does not certify production.

| Boundary | Evidence and open gates |
| --- | --- |
| Repository | Initial worktree feat/public-documentation b031897 had README and generated Next types modified and an untracked local status audit. Preserved separately. Initial local main e28e8b3, remote main 8c9377d. No open PRs at intake. Both original feature refs were local only. Care 1e0e412 was merged. The execution work from 372f785 through 4a93d34 was selectively ported, excluding obsolete authorization changes. |
| Dependencies | #24 ae7bf7a pinned patched transitive dependencies. Production audit went from one critical and four high advisories to zero known findings. This counts package advisories, not confirmed exploits. |
| Access | #25 d1758ae repaired session scope. #26 d9ca3ef rejects a second linked GitHub identity during OAuth. The regression failed before the fix. All 29 installation tests passed including UTC, Kolkata, New York, strict expiry, racing callbacks and replay. AUTO-01 was already fixed in #22. |
| Policy | #27 ad66a4e has the same tree as candidate 1b25c00. All 34 foundation cases passed. Fresh validation uses the verified repository client. Replays compare scope, target, actor, policy, evidence, payload and mode. No production dispatch route exists. The integration writer requires the Node test runner and matching test database. |
| Storage | Preserved historical migrations, intelligence indexes and focused sessions. Added policy execution records, composite references and terminal tracking. Clean PostgreSQL 16 and upgrades from main passed deploy and drift checks. A populated local dump restored with matching counts of 24 migrations, one session and nine issue rows. Hosted rollback remains untested. |
| Browser | Chromium at 320, 375, 768, 1024 and 1440 CSS pixels. Synthetic workspace, major navigation, repository tabs, Settings, installation result screens, sign-in, signup, onboarding, notifications, documentation and Inbox. No horizontal document overflow observed in the sampled matrix. Sign-in capture timed out once and passed a dedicated retry. Project resume, early finish, network failure, retry and keyboard return passed. Full manual accessibility, contrast and every interaction remain open. |
| Security follow-up | #28 adds workspace write origin enforcement. With an explicitly supplied valid test cookie a foreign Origin reached a write before the fix. It returned 403 after the fix. All 20 targeted Inbox cases passed. No claim about browser cookie transmission. Tracked filename and common key/token pattern checks were clean. Full history and runtime secret audit remain open. |

### Local verification

Node 24, pnpm 11.1.1, frozen install, client generation, schema validation,
migration deployment, drift detection, lint, typecheck, production builds
and built route smoke passed. An occupied local port required moving the
test frontend to 3027 and aligning CORS. Counts below overlap because the
server integration command also runs unit files. Each reported suite had
zero failures and zero skips on its passing run.

| Suite | 8c9377d | ad66a4e tree |
| --- | ---: | ---: |
| Intelligence offline | 61 | 61 |
| Web | 39 | 39 |
| Server unit | 128 | 146 |
| Server integration command | 406 | 441 |

The GitHub App read-only sync used a disposable local fixture for workspace
linkage. The installation grant covered all repositories. Reads were limited
to the designated playground. Initial counts were 33 issues, 13 pull requests,
26 comments, two reviews and six commits with zero review refresh failures.
Independent GitHub totals matched issues and PRs. An incremental pass processed
13 pull requests. These direct calls bypassed browser authorization and queue
dispatch. The local fixture was removed. No live write or removal was attempted.

### Remaining release gates

- [ ] B and G. Use an isolated playground-only installation with separate App
  OAuth credentials. Verify callback and reauthorization, signed webhooks,
  queued sync, live intelligence, care, policy shadow evidence and revocation.
  Obtain separate permission for human write, reconciliation, undo and removal.
- [ ] E and F. Finish manual interaction and assistive technology review,
  confirm isolation across nested reads and worker boundaries, exercise
  rate limits and incident monitoring, and revisit historical synthetic
  readiness misses. Review parallel pg client query deprecation warnings.
- [ ] H. Rehearse [deployment and rollback](../beta-operations.md) on staging.
  Confirm TLS, backups, restore objectives, alerts, asset provenance,
  third-party notices and project licensing before opening enrollment.

### Deferred automation milestones

1. Define authorized configuration and auditable revision changes. Observe
   and Suggest remain non-executing. Act with undo requires verified rollback
   capability. Act is unsupported.
2. Add scheduling, budgets, concurrency limits, rate control and emergency
   disablement. Keep add/remove issue label as the only candidate allowlist.
3. Revalidate policy, authority, permissions, evidence, trust, state and
   reversibility at worker claim. Prove expiry, crashes and duplicate recovery
   before exposing dispatch. Continue using MaintenanceAction and its outbox.
4. The database trigger mirrors terminal success, failure and unknown remote
   outcomes and clears the execution lock. Unknown is not permission to retry.
   Test reconciliation, compensation failure and management history before
   enabling any execution. Require a separate security review and approval.

### Synthetic browser evidence

[Mobile Inbox](beta/inbox320.webp) · [Workspace session](beta/session.webp) ·
[Project session](beta/project-session.webp) · [Completion](beta/complete.webp) ·
[Empty](beta/empty.webp) · [Loading](beta/loading.webp) ·
[Recovery](beta/error.webp) · [Policy](beta/audit-repositories-core-policy320.webp)
