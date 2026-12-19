# Production V2 review

[Browse 70 production screenshots](index.html) · [Approved reference](../../prototypes/v2.1/README.md) · [Design foundations](../../DESIGN.md)

These are full-page Chromium captures from the built application with a disposable, synthetic workspace. Open the gallery locally in a browser. Select an image to inspect it at native resolution. Captures represent separate interactions and may show different queue states.

## Founder walkthrough

1. Sign in and open Orbit → Today. Filter to Needs attention, start review, inspect evidence and skip. Defer an item and restore it from Deferred. Opening GitHub is an external handoff. Avoid external links during the offline review.
2. Open Projects → core. Inspect Health, then Issues. Select two issues and review eligibility. Cancel before confirming. Open the saved Core triage view.
3. Explore Contributions → Evidence and examples. In Autopilot, select orbit/core and inspect the policy and simulated results. Compare with Activity → Actions, where the successful synthetic label change has an undo option.
4. Compare Clear with Setup using the workspace switcher. Stress contains deliberately long names. Settings shows installation and synchronization access. Live connections and worker execution are outside this preview.

## Capability preservation

This maps the original frontend at 569000e to production. Routes are relative to a workspace unless prefixed with a slash. Coverage describes implementation and placement. It does not imply every mutation was executed in a browser.

| Original capability | Production location and scope |
| --- | --- |
| Email authentication, registration, GitHub sign-in, protected redirects | /sign-in, including return destinations. OAuth requires external configuration. |
| Workspace creation, selection, membership, sign-out | /onboarding supports first and additional workspaces. New workspaces open Settings. Switcher and account menu in navigation. Members and roles in Settings. |
| Skip link, breadcrumbs, keyboard menus, responsive drawers, interface states | Shared shell, mobile dialog, /states, route loading, unavailable and retry screens. |
| Inbox ranking, severity, age, reasons, suggestions, pagination | Today (inbox), with Needs attention, Up next and Watch. Detail drawer retains dates, assignees, labels and all matched reasons. |
| Type, repository and severity filters, deep links | Today → Filter and item details. Server cursors bound each reading. |
| Defer presets, dismiss with note, restore, personal progress | Today detail and state tabs, session summary. Optional review has quick decisions and temporary progress. |
| Workspace overview, attention ledger, health comparison | Projects, overview and comparison. Portfolio comparison moved from insights to comparison. |
| Directory, freshness, availability, branch, privacy, activity and workload | Projects → repository overview with backlog, activity and contributor context. |
| Index, weights, confidence, warnings, time windows, historical data and chart alternatives | Project → Health, with snapshots, component explanations and underlying values. |
| Multi-project issue and pull queues, sorting and defaults | Projects → Issue triage and Pull requests. Cross-project results are bounded per repository. |
| Issue search, labels, assignees, state, ordering, pagination | Project → Issues and filters. |
| Pull author, draft, base, state, ordering, diff and review metadata | Project → Pull requests. Follow GitHub links for detailed discussion, code review or merges. |
| Named personal and shared views, descriptions, defaults, edit and delete | Today → Saved views, project queues and Settings → Manage saved views. |
| Close and reopen issues or pulls, assign and unassign, label changes | Contextual triage with server capability checks, confirmation and action status. |
| Bulk issue eligibility, confirmation, partial success and retry | Project → Issues → select rows → review. Individual outcomes remain visible. |
| Missing context, waiting party, first response, review bottlenecks and unanswered feedback | Contributions (insights), scoped by project, with recommendations and evidence. |
| Relationship suggestions, corrections, dismissal and confirmation | Inspect findings on supporting examples or open item intelligence from Today. |
| Contributor participation, counts and dates | Workspace contributors and Project → Contributors. |
| Policy file, permissions, validity, rules, revisions, refresh | Autopilot and Project → Policy share an inspector. Edit .backtrack.yml in GitHub. |
| Shadow recommendations, evidence, safety blocks and history | Autopilot → inspect project → shadow evaluations. No graduated execution. |
| History filters, target, actor, outcomes, execution record and safe reversal | Activity → Actions → details and undo, with links to execution history. |
| Review, merge, issue and comment events | Activity → GitHub, scoped to one project. |
| Bell, unread count, categories, read states, dismissal, linked targets | Activity → Notifications and header bell. Preferences in Settings. |
| Installation, disconnection, reconciliation report and apply | Settings → GitHub App installation, subject to existing role and access checks. |
| Activation, pause, incremental sync, last sync | Settings → Repository synchronization. Project status and Today warn about missing coverage. |

## Differences from the study

- Today keeps the server's priority groups and existing detail drawer. The briefing uses available counts. A bounded or incomplete reading cannot establish a clear workspace.
- The side column uses latest project scores and an available workspace insight. History requires a project request, so trends live in Projects. Policy simulations stay in Autopilot to avoid suggesting they are current actions.
- Saved views apply to issues and pulls. There is no saved Today filter contract. Bulk preview works within one project’s issue queue. The personal queue mixes resource types and repositories.
- Contributions reports bounded groups and examples. There is no exhaustive contribution gate, reputation model, AI assessment or semantic duplicate engine.
- Review progress covers the loaded items. Skips do not persist. Recorded actions and personal decisions feed the separate session summary. Queueing a change does not establish success.
- Native routes, account creation, access checks, error recovery and synchronization states replace the study's fixed records. The production workspace retains additional health and audit detail.

## Verification record

| Check | Result |
| --- | --- |
| Frozen dependency install, Prisma generation and validation | Passed |
| Fresh disposable PostgreSQL database | All 14 migrations applied |
| Migration-to-schema comparison | Prisma exit 2. Output identical to baseline at 0e37004. See below. |
| ESLint, type check, uncached production build | Passed. All nine build tasks succeeded. Baseline lint errors in prototype browser globals were addressed with a scoped ESLint configuration. |
| Frontend tests | 29 passed, up from 25 at baseline |
| Backend unit and full integration commands | 128 and 331 passed respectively. The full run includes unit coverage. |
| Built-route smoke script | Passed against Next production server and the compiled API app bound to loopback |
| Chromium | 320, 390, 768, 1024 and 1440px. No document overflow detected on checked screens. Gallery focuses on 390 and 1440px. |

Chromium checks included registration, workspace creation and the existing-member shortcut, email login, navigation dismissal, keyboard review, nested dialog focus return, evidence, filters, defer, dismiss, restore, saved view access, issue selection and bulk eligibility, contribution evidence, shadow results, audit detail and undo visibility. Temporary fixtures exposed pending and incomplete states. A delayed local read exercised loading. An invalid cursor exercised the error screen and a second request on retry. Long names and titles were checked in a separate synthetic workspace.

The baseline migration diff proposes renaming the intelligence_decision index ending in key_createdAt to key_creat_idx and removing three indexes. These cover maintenance_action (organizationId, status, updatedAt), outbox_event (organizationId, eventType, status) and outbox_event (status, updatedAt). No schema or migration changes were made.

The preview uses synthetic records and no worker. No live OAuth, installation, remote sync, GitHub mutation or real reversal was attempted. Existing manual action controls can queue requests. Use preview and cancel when inspecting them. Local coverage cannot establish production readiness or full accessibility conformance.
