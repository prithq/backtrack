# Part 5 — Product UI/UX Direction, Application Shell, and Repository Overview

> Historical snapshot. For current behavior, styling and checks see the
> [README](../README.md), [design system](../DESIGN.md) and [testing guide](testing.md).

**Status:** design foundation implemented. The subsequent implementation pass
(23 Nov 2026) wired every product route to the authenticated API, added sign-in
and a server-side session guard, and replaced sample data. This document remains
the design-direction and IA record; see
[`FRONTEND_IMPLEMENTATION_AUDIT.md`](./FRONTEND_IMPLEMENTATION_AUDIT.md) for the
current implementation status, verification, and remaining limitations.

Companion documents:

- [`DESIGN.md`](../DESIGN.md) — the current design system.
- [`PRODUCT.md`](../PRODUCT.md) — product context, users, principles, vocabulary.
- [`docs/part4-design-foundation.md`](./part4-design-foundation.md) — the original frontend audit and architecture. Its structural work is retained; its warm-paper visual direction is superseded.
- `apps/web/` — the working prototype.

---

## 1. Codebase audit

### 1.1 Monorepo and stack

The repository is a pnpm workspace monorepo (pnpm 11.1.1, Node ≥24, Turbo 2, TypeScript 5.9.3 strict).

```
backtrack/
├─ apps/
│  ├─ server/      Express 5 API, Better Auth, GitHub App webhooks
│  ├─ worker/      BullMQ processors, reconciliation, metrics
│  └─ web/         Next.js 16.4.6 App Router, React 19.2, Tailwind 4.3.5
├─ packages/
│  ├─ config/      zod-validated environment
│  ├─ database/    Prisma 7 schema, generated client, migrations
│  ├─ github/      GitHub App client / Octokit helpers
│  ├─ logger/      structured logging
│  ├─ queue/       BullMQ connection and queue names
│  └─ shared/      zod envelope + id/slug schemas
├─ docs/
├─ DESIGN.md
├─ PRODUCT.md
└─ pnpm-workspace.yaml
```

`apps/web` was added in the previous Part 4 pass. It already contained:

- Routes for the workspace, repositories, repository overview, health report, issues, pull requests, contributors, insights, settings, and a state gallery.
- A hand-built component set (shell, primitives, charts, health components, repository ledgers).
- Tailwind 4 CSS-first tokens, self-hosted fonts, a custom icon set.
- A typed browser API client, a cookie-forwarding server API helper, and a Better Auth browser client.
- An isolated `sample-data.ts` used by every prototype page.
- A shell with a dark editorial rail, warm paper surfaces, and a serif display face.

### 1.2 What the backend actually supports

Read endpoints already exist:

| Surface | Endpoint | Notes |
| --- | --- | --- |
| Workspaces | `GET /api/v1/workspaces` | Better Auth organisations the caller belongs to. |
| Workspace | `GET /api/v1/workspaces/:organizationId` | Includes member role(s). |
| Membership | `GET /api/v1/workspaces/:organizationId/membership` | Role probe. |
| Repositories | `GET /api/v1/workspaces/:organizationId/repositories` | Includes inactive/suspended/never-synced. |
| Repository | `GET .../repositories/:repositoryId` | Scoped by organisation. |
| Issues | `GET .../repositories/:repositoryId/issues` | Paginated envelope. |
| Pull requests | `GET .../pulls` | Paginated envelope. |
| Contributors | `GET .../contributors` | Paginated envelope. |
| Activity | `GET .../activity` | Paginated envelope. |
| Metrics | `GET .../metrics?window=30d|90d|all` | Daily `RepositoryMetricSnapshot` rows. |
| Sync runs | `GET .../sync-runs` | History of synchronization attempts. |

Write/operational endpoints exist for workspace creation, GitHub installation start/removal, installation repository reconciliation, repository activation, and sync triggers. There is **no** backend endpoint for saved views, notifications, issue/PR mutations, AI summaries, or a computed health index.

### 1.3 Consequences and constraints

1. **The prototype must not invent backend behaviour.** It uses sample data and labels it in the top bar, sidebar, and affected pages.
2. **The health index is a design hypothesis.** It is computed from persisted metric fields in the sample dataset. It is not an API field. Before shipping, the formula must be agreed and computed server-side.
3. **AI features are planned.** They are part of the product vision but have no backend contract. No AI surface is implemented; any future surface must be labelled and must cite deterministic evidence.
4. **Auth is not wired into the UI.** The API client and session cookie architecture exist. The sign-in screen and route guard remain Part 6 work.
5. **The API is the source of truth.** The frontend must not duplicate workspace membership, repository scoping, or sync state.
6. **Preserve the existing architecture.** The route model, API clients, sample-data isolation, and component boundaries are sound. This pass changes the visual layer and shell rather than rebuilding infrastructure.

### 1.4 What changed in this pass

- Replaced the warm-paper/serif direction with a light, GitHub-familiar system.
- Rebuilt the application shell: light rail, workspace switcher, grouped navigation, repository context, top bar with notifications and account menu.
- Rebuilt the repository overview around vitals, a light health summary, attention ledger, flow, backlog, and contributors.
- Converted the health report's dark plate to the same light panel system.
- Updated shared primitives (buttons, tags, notices, section headings, state panels, skeletons, tabs) and charts to the new tokens.
- Updated the workspace overview's stat strip to match the new panel system.
- Left all existing routes and placeholder pages in place.

Untouched: `apps/server`, `apps/worker`, `packages/**` source, Prisma schema/migrations, auth configuration, environment files, `docker-compose.yml`.

---

## 2. Product understanding

Backtrack helps maintainers answer one question: **what needs me next?**

GitHub already provides the raw data. Backtrack provides the reading of that data:

- Is the project keeping up with incoming work?
- What is old, unowned, blocked, or waiting on a review?
- Who is carrying the review and maintenance load?
- Which repository in the workspace needs attention first?
- Where did a health score come from, and what does it not measure?

The primary persona is a maintainer on a laptop, between other work, with a specific repository in mind. The secondary persona is a program lead reviewing several projects. Mobile is for checking status and reading the attention list, not for bulk triage.

**Primary output:** the needs-attention ledger.
**Supporting evidence:** vitals, health signals, issue flow, backlog shape, contributor load, sync state.
**Not the product:** code review, project management, security scanning, a general GitHub client, or an AI summariser that replaces the numbers.

### Implemented vs planned

| Capability | State |
| --- | --- |
| Workspace/repository navigation, overview, health report | Implemented with sample data |
| Repository health summary and signals | Implemented as a design hypothesis over persisted metric fields |
| Attention ledger | Implemented with sample items; deterministic ranking is not defined by the backend |
| Issue/PR/contributor lists | Routes and placeholders; read endpoints exist |
| Triage actions, assignment, labels, review | Planned; no backend mutation endpoints |
| Saved views, filters, pagination UI | Planned; list endpoints support pagination |
| Sign-in and route guard | Planned; auth client exists |
| Notifications | Designed prototype; no transport |
| AI triage, summaries, insights | Planned; no backend endpoint |

---

## 3. Information architecture

### 3.1 Primary journey

1. **Sign in** with GitHub OAuth or email/password through Better Auth. *(Planned UI.)*
2. **Resolve workspace.** One organisation lands directly; several show the workspace switcher; none shows the GitHub App prerequisite.
3. **Read the workspace overview.** Portfolio condition, attention digest, coverage, repository ledger.
4. **Choose a repository.** Repository header establishes identity and state.
5. **Read the repository overview.** Vitals → health summary → attention → flow → backlog → contributors → sync state.
6. **Open the health report.** Change window, read the trend, inspect the weighted signals, read the method and limitations.
7. **Act.** Attention items lead to the repository issues/PR surfaces. Those are designed placeholders in this pass.

### 3.2 Navigation structure

```
Workspace switcher
│
├─ Workspace
│  ├─ Overview              portfolio condition + attention digest
│  └─ Repositories          every repository, including paused / never synced
│     └─ Repository
│        ├─ Overview        vitals, health summary, attention, flow, backlog, contributors
│        ├─ Health          index history, signals, method, annotations
│        ├─ Issues          planned
│        ├─ Pull requests   planned
│        └─ Contributors    planned
│
├─ Triage
│  ├─ Issues                workspace triage queue (planned)
│  ├─ Pull requests         workspace review queue (planned)
│  └─ Contributors          people and review load (planned)
│
├─ Intelligence
│  └─ Maintenance insights  attention ledger, portfolio comparison, AI insights (planned)
│
├─ Settings                 GitHub App, activation, members, retention (planned)
│
└─ Current repository       compact context card on repository routes
```

Why this structure:

- **Overview before repositories.** The workspace overview answers "where should I look first?" instead of forcing a repository choice.
- **Repository detail is a dossier.** Overview, Health, Issues, PRs, and Contributors are peer tabs. Health is a first-class destination because it is the differentiator.
- **Workspace triage is separate.** A maintainer with five repositories should not open each one to find every unowned issue.
- **Settings is operational.** It lives at the bottom of the rail.
- **No "dashboard" label.** The language is maintenance work, not generic analytics.

### 3.3 Route map

| Route | Purpose | State |
| --- | --- | --- |
| `/` | Redirect to the default workspace | Implemented (sample redirect) |
| `/{workspace}` | Workspace overview | Implemented with sample data |
| `/{workspace}/repositories` | Repository list | Implemented with sample data |
| `/{workspace}/repositories/{repo}` | Repository overview | Implemented with sample data |
| `/{workspace}/repositories/{repo}/health?window=30d\|90d\|all` | Health report | Implemented with sample data |
| `/{workspace}/repositories/{repo}/issues` | Repository issues | Designed placeholder |
| `/{workspace}/repositories/{repo}/pulls` | Repository pull requests | Designed placeholder |
| `/{workspace}/repositories/{repo}/contributors` | Repository contributors | Designed placeholder |
| `/{workspace}/issues` | Workspace issues | Designed placeholder |
| `/{workspace}/pull-requests` | Workspace pull requests | Designed placeholder |
| `/{workspace}/contributors` | Workspace contributors | Designed placeholder |
| `/{workspace}/insights` | Maintenance insights | Designed placeholder |
| `/{workspace}/settings` | Workspace settings | Designed placeholder |
| `/states` | Interface state gallery | Implemented (design review) |

Filters, windows, and pagination belong in the URL. The health window is already URL-driven. Future issue filters should follow the same rule.

### 3.4 Route responsibilities

| Route | Owns |
| --- | --- |
| `/{workspace}` | Portfolio condition, repository ledger, attention digest, coverage/sync health. |
| `/{workspace}/repositories` | Full repository inventory including inactive states. |
| `/{workspace}/repositories/{repo}` | Current repository condition and the evidence behind it. |
| `/{workspace}/repositories/{repo}/health` | The index definition, history, weighted signals, method, limitations. |
| `/{workspace}/issues` | Cross-repository triage queue, ordered by attention. |
| `/{workspace}/pull-requests` | Cross-repository review queue, ordered by wait time. |
| `/{workspace}/contributors` | Contribution and review load across repositories. |
| `/{workspace}/insights` | Attention ledger and portfolio comparison; planned AI surfaces live here, labelled. |
| `/{workspace}/settings` | GitHub App, repository activation, members, retention. |

---

## 4. Visual direction

### 4.1 Position

A professional, minimalist, developer-focused SaaS interface. GitHub-familiar mechanics, but a distinct product identity:

- **Familiar:** light surfaces, 1px rules, compact tables, tabs, native disclosures, blue links, status badges.
- **Distinct:** the attention-first reading order, the segmented health ruler, the compact repository context card, and the backtrack mark.
- **Not:** a generic analytics dashboard, a dark “AI product” shell, a card grid, or a GitHub clone.

### 4.2 Colour

Light-first with a neutral canvas and functional colour:

- **White** is the page and panel surface.
- **`#F6F8FA`** is the rail and quiet fill.
- **`#EAEEF2`** is the active navigation and track fill.
- **`#D1D9E0`** is the structural hairline.
- **Blue** is the only action colour.
- **Green** is health and success.
- **Amber** is work that needs a person.
- **Rust** is failure.
- **Purple** is review load and planned intelligence.

The complete token table and contrast calculations are in [`DESIGN.md`](../DESIGN.md).

### 4.3 Typography

- System sans for all interface text and headings.
- System mono for repository handles, issue numbers, branches, and SHAs.
- 14px body, 13px UI, 12px metadata, 24–28px H1, 15px H2.
- The health score is the only display-scale number.
- No serif display face. No all-caps eyebrow labels.

### 4.4 Shape and density

- 6px controls, 8px panels, 12px dialogs, pill only for status chips.
- 1px rules instead of shadows.
- No gradients, glass, or resting elevation.
- Compact rows with 44px mobile targets.
- Tables use hairline rows, right-aligned tabular numbers, and no zebra stripes.

### 4.5 Motion

One page entrance, one chart draw, meaningful hover and navigation transitions. Reduced motion is fully supported. No scroll reveals, parallax, or decorative loops.

---

## 5. Design tokens

The canonical token list is in [`DESIGN.md`](../DESIGN.md). Summary:

| Group | Tokens |
| --- | --- |
| Surfaces | `paper #FFFFFF`, `paper-sunk #F6F8FA`, `paper-inset #EAEEF2` |
| Rules | `rule #D1D9E0`, `rule-soft #E6EAEF`, `rule-strong #AFB8C1` |
| Text | `ink #1F2328`, `ink-soft #424A53`, `ink-muted #656D76`, `ink-faint #8C959F` |
| Action | `blue #0969DA`, `blue-deep #0757BA`, `blue-soft #DDF4FF` |
| Success | `green #1F883D`, `green-deep #1A7F37`, `green-soft #DAFBE1` |
| Attention | `amber #9A6700`, `amber-soft #FFF8C5` |
| Failure | `rust #CF222E`, `rust-soft #FFEBE9` |
| Review / planned | `purple #8250DF`, `purple-soft #FBEFFF` |
| Type | system sans, system mono |
| Radii | 4 / 6 / 8 / 12 / pill |
| Elevation | overlay only |
| Spacing | 4px base: 4, 8, 12, 16, 20, 24, 32, 40, 48, 56, 64, 80 |

---

## 6. Component architecture

| Layer | Components | Responsibility |
| --- | --- | --- |
| `components/shell/` | `AppShell`, `Sidebar`, `Topbar`, `MobileNav`, `PageHeader`, `Tabs`, `Wordmark` | Persistent frame, navigation, workspace context, breadcrumbs, account/notifications. |
| `components/ui/` | `Button`, `Tag`, `Status`, `Notice`, `SectionHeading`, `StatePanel`, `Skeleton` | Product-agnostic primitives driven by tokens. |
| `components/health/` | `HealthPlate`, `HealthRuler`, `ComponentBar` | The signature health composition. |
| `components/repository/` | `PortfolioList`, `AttentionList`, `VitalStrip`, `ContributorList`, `SyncPanel` | Ledgers and evidence shared by workspace and repository pages. |
| `components/charts/` | `ActivityChart`, `HealthTrendChart`, `BacklogBars`, `Sparkline`, `DataTableToggle` | Hand-built SVG with accessible table equivalents. |
| `components/sections/` | `PlannedSurface`, `MissingSurface` | Honest placeholders and in-shell missing states. |
| `lib/` | `navigation`, `format`, `chart`, `sample-data`, `api/*`, `auth-client` | Route model, formatting, sample data isolation, API/auth seams. |

Rules:

- Server components by default. Only `usePathname`, `ResizeObserver`, and native dialog interaction require `"use client"`.
- No generic `Card` component. Panels are explicit and token-driven.
- No chart library. Hand-built SVG keeps the visual system and accessible table pattern exact.
- Sample data is isolated in `lib/sample-data.ts` and labelled everywhere it appears.
- DTOs live in `lib/api/types.ts` for now; move them to `@backtrack/shared` when the read surface stabilises.

---

## 7. Page-by-page design plan

### 7.1 Workspace overview — implemented

- Header: workspace name, condition sentence, plan/members/last sweep metadata, settings and connect actions.
- Portfolio strip: median health, open issues, open PRs, needs attention.
- Repository ledger: every repository with health, issue/PR counts, sync state.
- Attention digest: top five items across repositories, with severity, repository, owner.
- Coverage aside: GitHub App status, repositories, sync interval, last sweep, members; paused installation notice.
- States: empty workspace (no installation), paused repository, never-synced repository.

### 7.2 Repository overview — implemented (representative page)

- Header: breadcrumb, repository name, description, language/visibility/branch/stars/sync metadata, sample-data tag.
- Actions: attention jump, all repositories, health report.
- Tabs: Overview, Health, Issues, Pull requests, Contributors.
- Vitals: open issues, open PRs, median first response, active contributors, each with a change and sparkline.
- Health summary: score, state, delta, full 0–100 ruler, four weighted signals, weighted score, threshold.
- Needs attention: five items with issue/PR type, number, title, severity, reason, assignee, arrow.
- Issue flow: opened vs closed over 12 weeks, solid/dashed lines, release annotation, data table.
- Backlog shape: age buckets, total, stale/unassigned counts.
- Contributors: top five with role, commits/reviews/issues bar, last activity.
- Sync footer: last synchronized, source counts, next sweep, open/stale counts.

### 7.3 Repository health report — implemented

- Header and tabs, window switch in the URL (30d/90d/all).
- Health index panel: score, state, delta, ruler, data confidence, source records.
- Index over time: 40–100 axis when values clear 45, green steady band, release marker, direct last label, data table.
- Signal table: weight, score, contribution, definitions, weighted total.
- Reading the trend: maintainer annotations, not generated commentary.
- Method: deterministic calculation and explicit limitations.
- Empty state: no snapshot, no estimate.

### 7.4 Issues and pull requests — designed placeholders

- Workspace and repository variants. Routes exist.
- Planned: attention-first queue, saved views per maintainer, URL-persistent filters, bulk actions with explicit confirmation and undo.
- Backend: list endpoints exist; mutation endpoints do not.
- Placeholder copy names the read endpoints and states that no write actions are wired.

### 7.5 Contributors — designed placeholder

- Planned: contribution load, review load, response time, quiet contributors.
- Sensitivity: stepping away is not failure. Copy must be reviewed with maintainers.
- Backend: contributor list endpoint exists; aggregation and trend definitions need product sign-off.

### 7.6 Maintenance insights — designed placeholder

- Planned: cross-repository attention ledger, portfolio comparison, maintenance risk.
- AI-assisted summaries/triage would live here, clearly separated from deterministic metrics and citing source records.
- Backend: no insights or AI endpoint.

### 7.7 Settings — designed placeholder

- Planned: GitHub App installation, repository activation, members/roles, retention.
- Backend: installation and activation endpoints exist; member management is Better Auth organisation functionality; retention policy is not implemented.

### 7.8 Sign-in — not designed in this pass

- GitHub OAuth primary, email/password secondary through Better Auth.
- Server-side session guard, not middleware authorisation.
- Cross-origin cookie strategy must be settled for production.

### 7.9 Interface states — implemented

- `/states` gallery: empty, loading, error, success, attention, paused, status badges.
- Built from the same components as the application.

---

## 8. Existing implementation constraints

1. **No backend changes.** The current pass reads sample data; the API is unchanged.
2. **No auth UI.** The app is intentionally unguarded. The auth client exists but no sign-in or guard is implemented.
3. **No health endpoint.** The score is a design hypothesis over persisted metric fields.
4. **No deterministic attention ranking.** The sample ledger demonstrates the surface; the backend rule is undefined.
5. **No AI endpoint.** AI-assisted features are planned and must remain labelled.
6. **No notifications transport.** The bell is a designed prototype.
7. **No issue/PR write actions.** Triage surfaces are placeholders.
8. **No date/locale strategy.** The prototype uses `en-GB` and UTC snapshots.
9. **Type sharing is local.** `lib/api/types.ts` describes the wire shapes; move to `@backtrack/shared` later.
10. **No automated visual tests.** Add Playwright visual regression after the page set stabilises.

---

## 9. Staged implementation plan

### Stage A — Audit (complete)

Codebase, API contract, auth, existing routes, components, sample data, and git state were inspected before changing anything.

### Stage B — Design proposal (this document)

IA, routes, navigation, visual direction, tokens, components, and page plans are recorded here and in `DESIGN.md`.

### Stage C — Foundation, shell, representative page (complete)

- Design tokens and base styles.
- Application shell: light rail, workspace switcher, grouped navigation, repository context, top bar with notifications and account menu.
- Repository overview with vitals, health summary, attention, flow, backlog, contributors, sync footer.
- Shared primitives and charts migrated to the new system.
- Health report and workspace stat strip migrated for cohesion.

### Stage D — Review and refinement (in progress)

- Browser review at 390×844, 1024×900, and 1440×1000.
- No horizontal page overflow at any tested width.
- Mobile drawer opens/closes with Escape; native focus trapping.
- Tabs and active states verified.
- Remaining refinement: mobile signal table affordance, wide empty-state balance, notification/account popover close behaviour.

### Stage E — Full frontend implementation (next)

1. Sign-in and server-side session guard.
2. Wire real workspaces, repositories, metrics, issues, pulls, contributors, activity, sync runs.
3. Replace sample pages with server-rendered data and route-level loading/error boundaries.
4. Build the issues and PR queues with URL-driven filters, sorting, and pagination.
5. Build the contributors surface with sensitivity-reviewed copy.
6. Build settings: installation, activation, members, retention.
7. Build maintenance insights with deterministic comparisons first; add AI only when the backend contract exists.
8. Add notifications only when a transport exists.

### Stage F — QA

- Route-by-route tests, keyboard traversal, focus order, reduced motion, 200% zoom, and contrast.
- Empty/loading/error/partial states for every data surface.
- Visual regression for the shell, repository overview, health report, and state gallery.
- Performance: server components, no unnecessary client bundles, no layout shift from charts.

---

## 10. Verification performed

### Build and types

```bash
pnpm --filter @backtrack/web typecheck   # PASS
```

### Browser review

Screenshots and checks at 390×844, 1024×900, and 1440×1000:

- Repository overview (full page) at all three widths.
- Workspace overview.
- Health report (90 days) and empty health state.
- Empty workspace.
- Planned issues surface.
- Interface state gallery.
- Mobile navigation drawer (native dialog; Escape closes).
- Notification popover.

Checks:

- No horizontal page scroll: `document.documentElement.scrollWidth === clientWidth` at 390, 1024, and 1440.
- Tabs expose the correct `aria-current`.
- Mobile drawer opens and closes with Escape.
- Contrast pairs computed; the lowest normal-text pair is 4.52:1.
- Chart area fill was corrected to use `fill-opacity` so the entrance animation does not make it opaque.
- Sidebar repository links were fixed to avoid wrapping in the narrow context card.

### Known issues to refine

- The mobile health signal table scrolls horizontally without a visible scroll hint. Keyboard access and a caption were added; a stacked layout may be better.
- Native `<details>` popovers do not close on outside click. Acceptable for the prototype; replace with a small disclosure primitive or native dialog later.
- The empty-state panel now uses a two-column detail area on wide screens; re-review after the next visual pass.

---

## 11. How to run

```bash
pnpm install
pnpm --filter @backtrack/web dev
# http://localhost:3000
```

Useful routes:

- `/harbor-labs` — workspace overview
- `/harbor-labs/repositories/tideway` — repository overview
- `/harbor-labs/repositories/tideway/health` — health report
- `/harbor-labs/repositories/tideway/health?window=30d`
- `/harbor-labs/repositories/tideway/health?state=empty`
- `/open-atlas` — empty workspace
- `/states` — interface state gallery
- `/does-not-exist` — in-shell missing state

The prototype does not require the API, database, Redis, or GitHub App. Pages read `src/lib/sample-data.ts` and display a "Sample data" marker.

---

## 12. Files changed in this pass

New or rewritten:

- `apps/web/src/app/globals.css` — new tokens, base styles, motion.
- `apps/web/src/app/layout.tsx` — removed self-hosted font loading; system typography.
- `apps/web/src/components/shell/*` — new light shell, workspace switcher, repository context, top bar, account/notifications.
- `apps/web/src/components/icons.tsx` — added notification, lock, star, sparkles, filter, more, activity icons.
- `apps/web/src/components/ui/*` — buttons, tags, notices, section headings, state panels, skeletons, tabs.
- `apps/web/src/components/health/*` — light health summary, ruler, component bars.
- `apps/web/src/components/repository/*` — attention list, portfolio list, vitals, contributors.
- `apps/web/src/components/charts/*` — blue/green series, corrected area fill, chart tokens.
- `apps/web/src/app/(app)/[workspace]/repositories/[repo]/page.tsx` — representative repository overview.
- `apps/web/src/app/(app)/[workspace]/repositories/[repo]/health/page.tsx` — light health report.
- `apps/web/src/app/(app)/[workspace]/page.tsx` — stat strip and link colour.
- `apps/web/src/app/(app)/[workspace]/states/page.tsx` — copy and components.
- `DESIGN.md` — new design system.
- `docs/part5-design-direction.md` — this document.
- `PRODUCT.md` — current phase and planned AI note.
- `docs/part4-design-foundation.md` — historical note that the visual direction is superseded.

Untouched:

- All backend source, database schema/migrations, auth configuration.
- `.env`, `.env.example`, `.gitignore`, `docker-compose.yml`, `turbo.json`.
- Existing API client contracts and sample-data shapes.

No commit and no push were performed.
