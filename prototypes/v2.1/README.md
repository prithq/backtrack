# Backtrack V2.1 · Founder review

[Open the interactive study](index.html) · [Compare 54 rendered screens](screens/index.html) · [Previous concepts](../v2/index.html)

Open index.html directly from this checkout. No server, authentication or setup is needed. Geist uses the installed Next package, with a sans-serif fallback. Every record is synthetic. Reload resets the study, including personal decisions and saved views. The GitHub button demonstrates a handoff without contacting GitHub.

## Try a short session

1. In Today, filter priority to Now. Expand a title or start a two-item review. Open GitHub, return and skip. Defer the next item and check Deferred. Neither step resolves a conversation.
2. Open Saved views and choose Core bugs. Select two issues, open Bulk actions and preview adding the label triage. Confirm to see pending entries in Activity. Undo is available on Sam’s successful label action.
3. Open Projects → core. Compare daily values with the health components. Switch to Pull requests, exclude drafts, then save a personal view. Settings also opens view management.
4. In Contributions, expand the evidence on #451 and inspect related work. Compare it with Autopilot → core. A simulated rule match and a confirmed manual action have different histories.
5. Open Notifications from the bell and mark everything read. In Settings, change an in-app preference or queue a sample sync.

## Why these destinations

Today answers what to handle next. The list stays dominant and supports direct inspection and optional guided review. Projects answers how a repository is doing and owns triage. One project maps to one repository. Contributions answers where a person needs a response or more context. Autopilot answers what the configured rules would recommend. Activity answers what actually happened. Settings and account controls stay at the foot of desktop navigation and in the mobile menu.

Contributions earns a separate destination for a bounded reading of workspace findings. WorkspaceInsights returns first response, review bottleneck, waiting review, missing context and unanswered feedback, with counts, recommendations, examples, limitations and scan coverage. ItemIntelligence supplies deeper evidence where available. The prototype explores three of these groups. The endpoint does not guarantee an exhaustive queue of every incoming contribution. For sparse workspaces, test placing these groups under Projects → Overview with links from relevant Today items. Avoid a second general-purpose pull request list.

## Capability coverage

The original column refers to fix/frontend-quality at 569000e, including secondary pages reachable outside the main navigation. V2 means the studies at c8109d4. A dash means absent from that study. V2.1 locations are interactive unless marked **Partial** or **Placement**. Partial describes a representative subset. Placement identifies the proposed home for behavior outside this offline prototype. Nothing here changes the original routes.

| Original frontend and capability | V2 | V2.1 location and coverage |
|---|---|---|
| Root, email/password sign-in, account creation and authenticated redirects | — | **Placement** · Pre-workspace entry remains unchanged |
| Onboarding, workspace name and slug, workspace selector, account and sign-out | Workspace name | **Partial** · Sidebar account and workspace identity. Creation, switching and sign-out remain live-session flows |
| Shell, deep links, breadcrumbs, active location, mobile navigation, skip link | Navigation and menu | **Partial** · Sidebar, mobile dialog, skip link, project return, tabs. No browser route history in the study |
| Interface states, skeletons, errors, retry, missing prerequisites, access and sync warnings | Empty queue | **Partial** · Empty queue, empty scope, no notifications, missing policy, paused project. Production error and retry states stay with each data source |
| Inbox ordering, sections, age, headline reason, suggestions, summary and cursor | Short list | **Partial** · Today ordered list and briefing. Priority filter replaces expanded sections. Fixed sample fits one page |
| Inbox repository, resource kind and priority filters | Repository only | Today → Filters, with visible applied scope and Clear |
| Detail drawer, assignees, labels, dates and multiple matched reasons | Basic evidence | **Partial** · Expand a row or choose focused review. Shows context, author, label and primary threshold. Additional reasons and exact timestamps belong in evidence |
| Personal defer presets, dismiss with note, restore, separate deferred and dismissed lists | Tomorrow and dismiss | Today → item actions, Deferred, Dismissed. Sample dates do not advance |
| Session reviewed, completed, pending, failed, deferred and dismissed counts | Pass position | **Partial** · Today → Personal summary and review position. Offline counts describe sample state, without refresh persistence |
| Overview portfolio, attention, Insights, workload and response signals | Briefing only | **Partial** · Today for priority, Projects for health, Contributions for response examples. No separate dashboards |
| Repository directory, availability and sync freshness | Project counts | Projects directory → trends, workload, paused state, sync access |
| Repository vitals, branch, privacy, archive, snapshots and synchronization | Scoped Today | **Partial** · Project Overview, open work and Synchronization. Privacy, archive and source gaps belong beside identity when applicable |
| Issue flow, backlog, contributors and recent repository events | — | Overview → Issue flow and backlog, Contributors tab and Activity → GitHub |
| Index, weighted components, interpretation, trend and table | — | Overview → How it works and Daily values. Project comparison uses the same seven snapshots |
| Health windows, history, confidence, data warnings, formula notes, limitations | — | **Partial** · Fixed 30-day assessment, seven daily values, component weights, missing-component explanation and paused warning. Other windows and detailed confidence belong in health disclosure |
| Workspace issue and pull queues, multiple repositories, saved defaults | — | **Partial** · Today → Triage or Projects → Cross-project triage. All or one repository in this sample. Defaults apply when entering triage |
| Project issue search, state, label, assignee, sorting and pagination | — | **Partial** · Issues → Filters and inline detail. Small fixed set, no pagination |
| Project pull state, draft, author, base, sorting, diff and review metadata | — | **Partial** · Pull requests → Filters and inline context. Sample uses open and closed scopes. Merged state, change counts and branch details belong in expanded rows |
| Issue and pull links, discussion, code, review and merge | Handoff preview | GitHub handoff from review, rows, recommendations via findings, events and project context. Conventional repository work stays external |
| Saved issue and pull views, name, description, visibility, default, edit, delete | — | Saved views in Today and triage, Save view in triage, management in Settings. Filters change by saving a new view |
| Confirmed issue close/reopen, assign/unassign, add/remove label, pull close/reopen | — | Row menu → Manual GitHub actions → Preview changes → Confirm. Only a simulated pending entry is created |
| Bulk issue selection, eligibility, confirmation, partial success, retry | — | **Partial** · Project Issues → checkboxes → Bulk actions. Preview includes eligible and skipped targets. Server replay, worker failures and retry belong in batch results |
| Contribution quality, missing information, suggested next step, evidence and finding feedback | — | Contributions → Missing context → Evidence and feedback. Dismiss or mark not applicable |
| Contributor context, waiting states, first response, review load and unanswered feedback | — | **Partial** · Contributions, project review backlog and contributor experience. Correct a waiting state or return to Computed. Aggregate bottleneck and response history belong in Contributions |
| Relationship suggestions, evidence, confirmation and rejection | — | **Partial** · Contributions → #451 → Related work. One inferred relationship illustrates feedback |
| Workspace and project contributor lists, participation counts, dates | — | **Partial** · Project Contributors → participation counts. Portfolio rollup and first/last seen belong in expanded participation |
| Policy status, file, permissions, validation, mode, rules, revisions, sync and configuration | Static description | **Partial** · Autopilot or Project Policies → Inspect policy, Refresh and external file handoff. Invalid YAML diagnostics belong alongside revision status |
| Shadow run, recommendation, matched evidence, blocks and evaluation history | Example text | Autopilot → Run simulation, Evidence and safety checks, Earlier results. Project Policies reuses this inspection experience |
| Workspace action ledger, status, actor, project, kind, target and date filters | One example | **Partial** · Activity → Actions → Filters for project, actor and outcome. Kind, target, dates and pagination remain additional ledger filters |
| Action detail, execution status, actor, linked targets, conversation history, safe undo | — | **Partial** · Expand an action for outcome, handoff and conditional undo. Full per-target audit chain and live status polling belong there |
| GitHub events, comments, merged requests, reviews and issue changes | — | **Partial** · Activity → GitHub. Representative chronological events, separate from maintenance writes |
| Notification center, unread count, list, read states, mark read, mark all, dismiss, linked targets | — | **Partial** · Quiet bell → Activity → Notifications, read filters and actions. Linked-target routing remains contextual |
| In-app notification categories | — | Settings → In-app notifications for all three categories |
| Installation connection, disconnection, reconciliation report, apply, role and access | Static connection | **Partial** · Settings → GitHub connection, Check access, Manage installations. No-difference report means no apply action. Live permissions and connection flows remain server-owned |
| Repository activation, pause, incremental sync, last sync | — | Settings → Repository synchronization, linked from Projects and Overview |

## Contract and safety notes

Source inventory included the 23 page files under apps/web/src/app, lib/navigation.ts, lib/api/types.ts, paths.ts, queries.ts, lib/inbox.ts and the auth, onboarding, shell, inbox, data, views, actions, policy, notifications and settings components. Server references include inbox/source.ts, inbox/ranking.ts, intelligence/health.ts, intelligence/evidence and policy/schema.ts. Where old explanatory copy disagrees with implemented actions and notifications, the typed contracts take precedence.

- The sample assumes a complete scan on December 19, 2026. Preserve server ranking, cursors, summaryComplete, scan.truncated, data quality and availability before claiming an empty queue or complete counts. Issue and pull saved views open triage. There is no saved inbox-filter contract.
- Project health comes from assessments and history. The prototype uses fixture values, including sample weights and daily readings. In production the server computes the score. A paused repository must retain its warning.
- Quality and relationship findings are contextual and revisable. Age and draft state alone cannot establish review completion. Comments and prior participation are bounded by synchronized history. No contributor rating, spam classifier, AI detector or contribution gate is implied.
- Inbox workflow changes are personal. Skip is local. Opening GitHub does not advance the pass or establish completion. Real writes require permission, capability checks, idempotency, confirmation, worker results and an audit record. Only eligible successful actions may offer reversal. Preview eligibility here is illustrative.
- Shadow evaluations use repository policy revisions with a maximum effective permission of suggest. Executed remains false. Contents read access is necessary to refresh. Graduated execution, automatic changes and gate enforcement remain outside this base. Simulations and queued manual actions are separate.
- No production auth, storage, API requests or background processing. This study cannot verify permission handling, pagination, asynchronous updates, live failures, data coverage or assistive technology support. The original frontend and V2 files remain intact.
