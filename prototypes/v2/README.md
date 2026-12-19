# Backtrack · founder review

Design study only, based on fix/frontend-quality 569000e. Open index.html directly from this checkout. No server, credentials or network needed. Reload resets synthetic decisions. Use the gallery for empty and scoped examples. The font is referenced from the workspace's installed Next package, with a system fallback.

## Audit before prototyping

The shell asks maintainers to choose a data source before they know the problem. Overview, Insights and Inbox each offer an attention list. Repository tabs then repeat workspace queues. Even ordinary rows invite comparison of severity, age, state, labels and actions when a single reason would do. The current small button variants, mixed type families and repeated metadata give context and decisions similar weight. Some Insights notices even deny capabilities available elsewhere.

Disposition by daily usefulness and decision value follows. Keep means visible at the relevant moment. Disclose means available on demand. Remove applies only to primary navigation. Retain routes, permissions and deep links pending separate approval.

| Existing pages or features | Keep visible | Progressively disclose | Move to Settings | Delegate to GitHub | Remove from primary navigation |
|---|---|---|---|---|---|
| Root, sign-in, onboarding, workspace redirect | Sign in, create or resume workspace, first connection when needed | Workspace switch, sign out | Account and access details | Authorization | Setup after entry |
| Shell, states | Workspace and current destination, actionable failures | Account menu, quiet notification link | Preferences | — | Interface specimens |
| Inbox | Ordered title, project, leading reason, review, incomplete coverage | Up next, Watch, filters, search where supported, pagination, deferred and dismissed with restore, session recap | — | — | Separate Inbox entry |
| Detail and row menu | Resource link, defer, dismiss, skip in review | Dates, labels, ownership, other reasons, suggested step, safe confirmed actions | — | Conversation and review | Repeated row actions |
| Intelligence detail | Relevant waiting reason | Contribution context, first contribution, related work, certainty and sources, confirm/correct/dismiss, waiting override | — | Request changes or information | Standalone findings feed |
| Overview and Insights | Attention in Today, coverage exceptions | Portfolio comparison, attention rules, workload and response signals under Projects | Workspace metadata | — | Both destinations, obsolete future notices |
| Repositories and repository home | Project selection, attention, paused or unavailable state | Branch, privacy, sync time, vitals, trends, backlog, resource tabs | Activation and sync controls | Source and branch administration | Duplicate portfolio |
| Health | Trust warnings beside conclusions | Score, formula, history, components, confidence, evidence and accessible tables | — | — | Global scores |
| Contributors at both scopes | First contribution when relevant | Participation, concentration and review load in Projects, paginated lists | — | Profiles | Contributor directory |
| Issues at both scopes | Decision in review | Project or cross-project triage, state, search, label, assignee, sorting, saved filters, bulk eligibility preview and partial retry | — | Full search, editing and replies | Issue queue |
| Pull requests at both scopes | Review need | Triage by project, state, draft, author, base, sort and saved filters | — | Diffs, review, merge | Pull queue |
| Views | Applied scope | Apply from triage | Manage shared views and defaults | — | Views |
| Repository policy | Simulation status and blocks in Autopilot | Rules, revision, evaluation, sync and rerun in project context | Access prerequisites | Edit .backtrack.yml | Global policy editor |
| Actions and action detail | Outcome and target in Activity, uncertain outcomes explicit | Actor, dates, status and target filters, audit chain, related history, safe undo | — | Inspect remote result | Separate log links |
| Notifications and center | Quiet Activity entry | Read state, filters and linked context | In-app preferences | — | Competing notification stream |
| Settings | Connection problems and next step | Role, installation report, reconciliation preview/apply, disconnect confirmation | GitHub installations, repository access, preferences | App permissions | Setup controls elsewhere |

Keep manual label, assignment, close and reopen operations in eligible triage contexts with confirmation, asynchronous tracking and audit. Never imply a queued write succeeded. Preserve 569000e and preceding fixes for immediate Escape, nested modal isolation and announcements, focus restoration, wrapping long content, reachable filters, scoped empty states and retry after failed reads.

## Navigation hypotheses

- **Today** asks what needs me. Use server order, a short first slice and access to the remainder. A clean empty state requires complete, successful, unfiltered data from connected projects. Show setup, partial coverage, stale data, retry or clear filters when appropriate.
- **Projects** asks where maintenance is drifting. Start with one repository per project. Show direct detail for one, searchable full names and scoped triage for many. Health and contributor experience belong here. Contribution evidence belongs beside the affected conversation. A future contribution gate could explain missing requirements here.
- **Autopilot** asks what my rules would do. Test whether simulations justify a permanent destination. If users expect live writes, prefer project policy under Projects with configuration in Settings.
- **Activity** asks what changed and who acted. Keep notifications separate from confirmed outcomes and link to immutable policy evidence.
- **Settings** asks what is connected and how I configure it. Expose advanced controls according to authority.

## Visual plan

Use Geist where installed, 16px body, 14px secondary, 32–40px headings. Canvas #fafafa, paper #fff, ink and action #171717, secondary #666, rules #e5e5e5. Left-align reading and keep a single strong action. Replace generic summary tiles with the actual reason a maintainer is needed.

    A  [rail]  Today            Start review
               scope sentence / short reading list → dedicated review
    B  [horizontal navigation]
       Today / scope / compact rows → expand in place
    C  [compact header]       position
       one conversation → evidence → decision → next

A supports orientation before commitment but costs a click. B rewards selective scanning and returning to the same place but invites cherry-picking and reflows on mobile. C eliminates selection cost but hides relative priority and may feel prescriptive. Test with solo and team maintainers by asking them to find the first blocked item, switch projects, explain what Skip changed and check whether a rule ran. Compare time to a correct decision and false completion assumptions.

## Contract boundaries

Read apps/web/src/lib/api/{types,paths,queries}.ts, lib/inbox.ts, components/inbox and apps/server/src/inbox/{source,ranking}.ts alongside the route files. Prefer the typed API over stale roadmap copy in PRODUCT.md and Insights.

- InboxPage supplies an ordered, cursor-paged, bounded scan. Keep severity then age and server tie-breaks. Never infer workspace totals from a page. Use summaryComplete, scan.truncated, nextCursor and repository availability to qualify a briefing. The fixtures assume a complete December 19, 2026 scan. A counts all active items including lower urgency work. Its first item is a 21-day non-draft pull followed by an ownerless 16-day issue, a 10-day non-draft pull and an assigned issue quiet for 64 days.
- Use InboxItem.reason and reasons for observed and threshold days, signals for context and htmlUrl for handoff. Age alone cannot establish review history. Inferences need explicit provenance. No estimated effort, generated briefing or implied external resolution.
- Personal workflow supports defer, dismiss and restore. InboxSession aggregates review and action outcomes. Position in these examples refers to the current pass only. Skip is local and leaves the item active. No durable skip or ordered session resume assumed. B uses list position instead of a session counter. The prototypes simulate removal from the active list only. They do not save, schedule or execute anything.
- Health evidence, intelligence corrections, personal notifications, manual actions and policy evaluations exist on this base. Autopilot is a proposed name for inspecting shadow evaluations. Stage 11 caps rules at suggest, never executes them and requires Contents read access for refresh. Graduated execution, a contribution gate, AI and grouping multiple repositories into one project are future possibilities here. No controls for enabling them.
- Autopilot, Activity and Settings are contextual sketches only. Projects demonstrates navigation into repository-scoped work. No live integration, full reports, advanced triage, settings edits or new application routes. Before shipping, test assistive technology, long localized content, coverage exceptions, keyboard return paths and large portfolios with the actual application primitives.

## Recommendation for approval

Start with A. The short briefing makes the size of the current queue legible and the list lets a maintainer challenge the suggested order before committing to a pass. Keep the focused session optional. Validate the Autopilot name independently. No selection has been made.
