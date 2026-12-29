# Design consolidation review

## Proposed PR

**Consolidate workspace design and audited maintenance fixes**

Base `main` at `cb7b2ba`. Head `integration/design-consolidation`. Local candidate only. No push, remote PR, deployment or merge as part of this review.

This brings the approved workspace home, navigation, responsive triage, repository health, activity and audit fixes into one change set. It preserves the existing landing composition, artwork, animation and navigation. The only edits inside the landing directory are three copy changes from Today to Inbox. Shared shell CSS and fonts also affect the application. Compare the [desktop](design/after-desktop.webp) and [mobile](design/after-mobile.webp) captures before approval.

The inherited server diff limits serialized repository metadata and orders activity by event time, retaining unknown actors. See the [audit ledger](end-to-end-audit.md) for the original findings and tests. No package dependency, migration, auth, automation capability or permission changes. No migration rollout required. Review server contracts and UI together. If a rollback is necessary after approval, revert the integration through a reviewed PR and rebuild the affected services.

## Provenance

Fetched main and checked remote heads. The original worktree stayed on `feat/public-documentation` at `0d146a8` with its pre-existing `apps/web/next-env.d.ts` edit and untracked audit material. [PR 19](https://github.com/prithq/backtrack/pull/19) was open at inspection. It is separate. Reconcile its references to Today and the recorded main baseline before publishing those docs.

- `merge/landing-design-only` at `70c8823` is in main.
- `audit/end-to-end-production-readiness` at `f2ad3c2` was 17 ahead and zero behind main. The integration worktree starts there. No conflict resolution or duplicate workspace merge was necessary.
- Workspace commits `e495ab8`, `9e73697`, `421df05`, `d5fefee`, `dffa20a` are already ancestors. The other 12 audit commits cover audit evidence, scope, navigation, notifications, activity, copy and checks.
- Verified the tips of graduated-autopilot, contributor-care-focused-sessions, landing, landing-page-redesign, landing-page-v3 and public-documentation are not ancestors of this head. No branches deleted.
- Consolidation commits include `44e4c3c` for account branding, `e0e4931` for project headings and compact tables, `f9fe526` for focused review and dismissal labels, `72f46d2` for semantics and `9f676be` for browser regression coverage.

## Visual evidence

[Before desktop](design/before-desktop.webp) · [After desktop](design/after-desktop.webp) · [Before mobile](design/before-mobile.webp) · [After mobile](design/after-mobile.webp) · [Drawers, dialogs, review and recovery](design/interactions.webp) · [Missing workspace](design/missing.webp)

Before means the audit tip with its existing workspace redesign. After means the consolidated frontend. The sheets show the first viewport. Triage, read state and saved views changed during the exercises. All records are synthetic and confined to the test database. The browser used reduced motion. Screenshots of the supplemental interactions are from the consolidation run, including the intermediate build before the final semantic corrections.

## Page matrix

All 26 page templates plus a missing action rendered in Chromium. Each row below was checked at 320, 375, 390, 768, 1024, 1440 and 1920 CSS pixels using resizing, URL matching, heading counts and document width. All 189 final cases stayed on the intended route, had one h1 and had no document-level horizontal overflow. Each row had desktop and mobile screenshot review and axe-core 4.10.3 scans at 1440 and 375. These are layout checks of the listed states only. A locally scrolling tab strip or table can exceed its own viewport. The scans cannot establish complete contrast over imagery, screen reader compatibility or every possible content length.

W denotes the synthetic workspace and R denotes W/repositories/core.

| Route | State inspected | Result or limitation |
|---|---|---|
| / | Approved landscape, mobile menu, workflow and FAQ | Rendered, interactive smoke passed |
| /sign-in | Email form, registration, invalid and valid login | Rendered, workspace mark and editorial heading aligned |
| /onboarding | Name and slug, owner creation, sign out | Rendered, creation and switching exercised |
| /states | Example empty, loading, success and error states | Rendered, loading container semantics fixed |
| W | Dashboard, counts, sparse snapshots and navigation | Rendered, no populated trend history |
| W/inbox | Active, deferred, dismissed, review and evidence | Rendered, filter persisted after reload |
| W/overview | Portfolio summary with incomplete coverage | Rendered, no connected live data |
| W/repositories | Project list | Rendered, separately switched between two fixture projects |
| R | Repository summary and tabs | Rendered, missing snapshot |
| R/health | Maintenance index and window controls | Rendered, empty history |
| R/contributors | Project contributor list | Rendered, empty state |
| R/issues | Selectable issues and disabled actions | Rendered, select-all preserved |
| R/pulls | Project PR row | Rendered, compact metadata |
| R/policy | Shadow Mode with unsynced configuration | Rendered, execution unavailable |
| W/issues | Cross-project issues, filters, saved view | Rendered, empty compact header band removed |
| W/pull-requests | Cross-project PR list | Rendered, compact row |
| W/contributors | Workspace contributors | Rendered, empty state |
| W/insights | Contributions and review evidence | Rendered, no live inference |
| W/comparison | Priority metrics and portfolio table | Rendered, definition list semantics fixed |
| W/views | Empty and populated personal views | Rendered, save and reopen passed |
| W/autopilot | Policy status and restricted preview | Rendered, no automated actions |
| W/activity | Synchronized fixture events | Rendered, pagination covered separately by server tests |
| W/actions | Failed request history | Rendered, no delivery scheduled |
| W/actions/design-history | Failed action detail | Rendered, no remote undo |
| W/actions/missing | Nested missing resource | Rendered, account fallback |
| W/notifications | Unread, read and reload | Rendered, single unlinked mark-read persisted |
| W/settings | Installation access and workspace settings | Rendered, no permission changes |

Additional checks included a missing workspace at 390px, missing repository fallback, account isolation and protected redirects. A temporary test-only wrapper delayed and interrupted the local inbox fetch. The loading skeleton and error boundary appeared. Removing the fault and using Try again recovered the queue. The deliberate interruption produced a React server-render error and the invalid login and unavailable workspace produced expected 401 and 404 responses. No page or console errors were recorded during normal matrix navigation. The states gallery intentionally includes error copy.

The first automated pass flagged an invalid aria-label on the generic loading wrapper and paragraphs inside a comparison definition list. Added status roles to repository and policy loading wrappers and used description elements for comparison notes. The repeated 54 scans reported zero violations for WCAG 2.0/2.1 A/AA tagged rules. The mobile navigation trigger was checked by accessible name and keyboard focus return. The compact regression exercises focus return, the compact table header, selection controls and focused review navigation. Manual screen-reader, cross-browser, animation timing, root error boundary and every nested loading/error variant remain outside verified coverage.

## Functional evidence and limits

- Authenticated via email in an isolated instance, created a workspace, verified sign-out, protected redirects, invalid credentials, a returning user and rejection of a different account. Switched to a second workspace. Switched project lists at 320px and checked that an issue from core was absent in tools.
- Opened issue and pull evidence, deferred a reminder, dismissed another, verified persistence, restored it and filtered to pull requests after reload. Two early automation selectors timed out on a non-submit save button and combined label/count text. Both workflows passed when targeted by accessible role and name.
- The read-only installation exposed disabled controls for all six issue operations and confirmation. No live mutation, installation, webhook, approval, AI request or remote undo. Policy validation, provider-independent intelligence, action state guards, outbox handling, notifications and tenant isolation were exercised through existing controlled suites. Webhook and write simulations do not establish live reliability.
- The audit’s BT03 preview limitation remains. Readiness classified 20/22 outcomes in each evaluation mode with one false clarification and one false-ready. The separate gate regression set returned 19/19 outcomes. No thresholds or fixtures were weakened. Live installation onboarding, queued synchronization, webhook delivery, remote write/undo, real deployment parity and independent intelligence validation remain open.

## Commands and results

Used isolated PostgreSQL and Redis on loopback, distinct test and browser databases, a test-only auth secret and no running external-action worker for the browser session. Fresh migration deployment applied 20 migrations. The repeat found no pending migration. Both drift checks reported no difference. The complete database package is unchanged from main.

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
for f in packages/intelligence/test/*evaluation.mjs; do node "$f"; done
node scripts/smoke-routes.mjs
```

Both repository passes succeeded. The final workspace build completed 10 tasks including nine cache hits. The following checks were repeated after the last frontend-only accessibility corrections, with a direct production build outside the Turbo cache.

```sh
pnpm lint
pnpm --filter @backtrack/web typecheck
pnpm --filter @backtrack/web build
pnpm --filter @backtrack/web test
node scripts/smoke-routes.mjs
```

| Suite | Earlier audit | Consolidation |
|---|---:|---:|
| Intelligence | 61 | 61 passed |
| Web | 38 | 38 passed |
| Server unit | 128 | 128 passed |
| Required integration, including unit files | 369 | 369 passed |

No failures or skips in these suites. All four evaluation commands exited successfully, subject to the classification errors above. Browser checks used production Next.js, a local API and Playwright Chromium with the [audit helpers](browser-regression.mjs) and a temporary fixture runner. The menu, route, compact-table and focus assertions passed. Test credentials and storage state are excluded from Git.

## Merge gate

Suitable for integration review. Recheck remote ancestry, changed paths and required GitHub checks before merging. Keep the docs PR separate and review the terminology and navigation against the resulting main. No production-readiness claim. Do not publish or merge without approval.

## Changed files against main

- `apps/server/src/github/query.ts`
- `apps/server/src/github/repositories.ts`
- `apps/server/test/intelligence-api.test.ts`
- `apps/web/src/app/(app)/[workspace]/comparison/page.tsx`
- `apps/web/src/app/(app)/[workspace]/inbox/page.tsx`
- `apps/web/src/app/(app)/[workspace]/not-found.tsx`
- `apps/web/src/app/(app)/[workspace]/overview/page.tsx`
- `apps/web/src/app/(app)/[workspace]/page.tsx`
- `apps/web/src/app/(app)/[workspace]/repositories/[repo]/policy/loading.tsx`
- `apps/web/src/app/(app)/[workspace]/settings/page.tsx`
- `apps/web/src/app/globals.css`
- `apps/web/src/app/landing/demos.tsx`
- `apps/web/src/app/landing/home.tsx`
- `apps/web/src/app/layout.tsx`
- `apps/web/src/app/not-found.tsx`
- `apps/web/src/app/onboarding/page.tsx`
- `apps/web/src/app/sign-in/page.tsx`
- `apps/web/src/app/workspace.css`
- `apps/web/src/components/auth/sign-in-form.tsx`
- `apps/web/src/components/dashboard/activity.tsx`
- `apps/web/src/components/dashboard/controls.tsx`
- `apps/web/src/components/dashboard/hill.webp`
- `apps/web/src/components/data/issue-table.tsx`
- `apps/web/src/components/data/pull-table.tsx`
- `apps/web/src/components/icons.tsx`
- `apps/web/src/components/inbox/focused-review.tsx`
- `apps/web/src/components/inbox/inbox-client.tsx`
- `apps/web/src/components/inbox/inbox-filters.tsx`
- `apps/web/src/components/inbox/inbox-item.tsx`
- `apps/web/src/components/inbox/today-context.tsx`
- `apps/web/src/components/notifications/notification-item.tsx`
- `apps/web/src/components/repository/portfolio-list.tsx`
- `apps/web/src/components/shell/app-shell.tsx`
- `apps/web/src/components/shell/mobile-nav.tsx`
- `apps/web/src/components/shell/page-header.tsx`
- `apps/web/src/components/shell/page-search.tsx`
- `apps/web/src/components/shell/sidebar.tsx`
- `apps/web/src/components/shell/tabs.tsx`
- `apps/web/src/components/shell/topbar.tsx`
- `apps/web/src/components/shell/wordmark.tsx`
- `apps/web/src/components/ui/metric-grid.tsx`
- `apps/web/src/components/ui/section-heading.tsx`
- `apps/web/src/components/ui/skeleton.tsx`
- `apps/web/src/components/ui/state-panel.tsx`
- `apps/web/src/components/ui/tag.tsx`
- `apps/web/src/lib/fonts.ts`
- `apps/web/src/lib/navigation.ts`
- `docs/audits/browser-regression.mjs`
- `docs/audits/design-consolidation.md`
- `docs/audits/design/after-desktop.webp`
- `docs/audits/design/after-mobile.webp`
- `docs/audits/design/before-desktop.webp`
- `docs/audits/design/before-mobile.webp`
- `docs/audits/design/interactions.webp`
- `docs/audits/design/missing.webp`
- `docs/audits/end-to-end-audit.md`
- `docs/audits/screenshots/activity.webp`
- `docs/audits/screenshots/evidence.webp`
- `docs/audits/screenshots/home-mobile.webp`
- `docs/audits/screenshots/home.webp`
- `docs/audits/screenshots/inbox-mobile.webp`
- `docs/audits/screenshots/inbox.webp`
- `docs/audits/screenshots/landing-mobile.webp`
- `docs/audits/screenshots/landing.webp`
- `docs/audits/screenshots/navigation.webp`
- `docs/audits/screenshots/not-found.webp`
- `docs/audits/screenshots/policy-after.webp`
- `docs/audits/screenshots/policy-before.webp`
- `docs/roadmap.md`
- `scripts/smoke-routes.mjs`
