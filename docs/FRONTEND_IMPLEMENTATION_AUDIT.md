# Frontend Implementation Audit

**Date:** 23 November 2026  
**Scope:** `apps/web` and the read API contract it consumes.  
**Method:** source inspection of every route, component, library, and style file, plus
`git` state, backend route handlers, Prisma models, and the existing design
documents (`DESIGN.md`, `PRODUCT.md`, `docs/part4-design-foundation.md`,
`docs/part5-design-direction.md`). Browser verification is recorded in
§7 after the implementation pass.

---

## 1. Executive summary

The frontend is a **complete, high-quality visual prototype** and an
**incomplete product implementation**.

What exists is real and worth keeping: a Next.js 16 App Router application, a
coherent design system, a light application shell, a segmented health ruler,
hand-built accessible SVG charts, a typed API client, a cookie-forwarding
server fetch helper, and a Better Auth browser client.

What does **not** exist is the part that makes it a product: authentication UI,
a route guard, workspace resolution from the API, and any page that reads real
data. Every live route imports `src/lib/sample-data.ts`. Issues, pull requests,
contributors, insights, settings, and every repository surface are designed
placeholders. The workspace and repository names (`harbor-labs`, `tideway`) are
hard-coded. The shell's workspace switcher, notifications, and account menu are
prototypes.

The backend is materially ahead of the frontend. Workspaces, repositories,
issues, pull requests, contributors, activity, metric snapshots, sync runs,
installation management, repository activation, and sync triggers all have
authenticated read or write endpoints. There is no health-index endpoint, no
attention endpoint, and no notifications transport. The frontend must therefore
derive health and attention **deterministically from persisted metric and
GitHub rows**, label that derivation, and never fabricate a value.

### Headline status

| Area | Status |
| --- | --- |
| Design system and visual direction | **Complete and verified** (static review; browser review pending) |
| Application shell | **Implemented**, but fed by sample workspace data |
| Authentication and route protection | **Not implemented** |
| Workspace resolution | **Not implemented** (hard-coded slug) |
| Workspace overview | **Partially implemented** — real layout, sample data |
| Repository overview | **Partially implemented** — real layout, sample data, only `tideway` |
| Health report | **Partially implemented** — real layout, sample data, client-side hypothesis |
| Issues / pull requests | **Not implemented** — designed placeholders; read API exists |
| Contributors | **Not implemented** — designed placeholder; read API exists |
| Insights | **Not implemented** — designed placeholder; no backend endpoint |
| Settings | **Not implemented** — designed placeholder; installation/activation APIs exist |
| Loading / empty / error states | **Implemented as components**; not wired to real request failures |
| Accessibility | **Strong foundations**; needs keyboard/route verification |
| Testing | Typecheck only. No lint, unit, integration, or visual tests for `apps/web`. |

**The prototype renders, but almost none of its displayed functionality is
connected.** Rendering successfully is not the same as working.

> **Implementation pass completed on the same day.** This document began as a
> read-only audit. §13 records what was then implemented, verified, and left
> outstanding. The findings in §2–§12 describe the starting state and remain the
> rationale for the changes; where a finding was resolved, §13 says so.

---

## 2. Frontend architecture

```
apps/web
├─ next.config.ts                 React strict mode, no dev overlay
├─ postcss.config.mjs             Tailwind 4 via @tailwindcss/postcss
├─ src/app
│  ├─ layout.tsx                  Root shell, metadata, viewport
│  ├─ globals.css                 Tailwind 4 @theme tokens + base + motion
│  ├─ page.tsx                    Hard-coded redirect to /harbor-labs
│  ├─ not-found.tsx               Standalone 404 (sample-specific copy)
│  └─ (app)
│     ├─ layout.tsx               AppShell wrapper (no auth guard)
│     ├─ error.tsx                Client error boundary
│     ├─ states/page.tsx          Public design-state gallery
│     └─ [workspace]
│        ├─ page.tsx              Workspace overview (sample)
│        ├─ loading.tsx
│        ├─ repositories/…        List + repo overview + health + 3 placeholders
│        ├─ issues|pull-requests|contributors|insights|settings/page.tsx
├─ src/components
│  ├─ shell/                      AppShell, Sidebar, Topbar, MobileNav, PageHeader, Tabs, Wordmark
│  ├─ ui/                         Button, Tag/Status, Notice, SectionHeading, StatePanel, Skeleton
│  ├─ health/                     HealthPlate, HealthRuler, ComponentBar
│  ├─ repository/                 PortfolioList, AttentionList, VitalStrip, ContributorList, SyncPanel
│  ├─ charts/                     ActivityChart, HealthTrendChart, BacklogBars, Sparkline, DataTableToggle
│  ├─ sections/                   PlannedSurface, MissingSurface
│  └─ icons.tsx                   Hand-built 24×24 icon set
└─ src/lib
   ├─ navigation.ts               Route builders + hard-coded workspace list
   ├─ sample-data.ts              All prototype data (547 lines)
   ├─ format.ts                   Number, duration, percent, relative-day formatting
   ├─ chart.ts                    SVG path helpers + nice axis maximum
   ├─ use-measured-width.ts       ResizeObserver hook for responsive SVG
   ├─ fonts.ts                    Unused self-hosted font definitions
   ├─ api/client.ts               Browser fetch + envelope unwrap + ApiError
   ├─ api/server.ts               Cookie-forwarding server fetch (unused by pages)
   ├─ api/types.ts                Minimal wire types (incomplete)
   └─ auth-client.ts              Better Auth React client with organization plugin
```

### Runtime and build facts

- **Framework:** Next.js `16.4.6`, React `19.2/19.3`, App Router, server
  components by default.
- **Styling:** Tailwind CSS 4.3 CSS-first `@theme` tokens. No CSS-in-JS, no
  component library.
- **Routing:** Filesystem App Router. The first path segment is the workspace
  slug; repository routes use the repository name.
- **State:** None. No store, no query cache. Server components read static
  modules; three leaf components are client-side for pathname, measured width,
  or native dialog.
- **Data:** Two API seams exist (`apiFetch`, `serverApiFetch`) but **no page
  calls either one**.
- **Auth:** `authClient` exists. No sign-in route, no session check, no guard,
  no sign-out.
- **Charts:** Hand-built SVG. Every chart has an accessible `<table>` equivalent
  through `DataTableToggle`.
- **Fonts:** The design system uses system fonts. Six `.woff2` files and
  `lib/fonts.ts` remain from the retired editorial direction and are unused.

### Backend contract available to the frontend

All API routes require a Better Auth session except the webhook and OAuth
callback routes. Responses use `{ success: true, data }`.

| Capability | Endpoint |
| --- | --- |
| List workspaces | `GET /api/v1/workspaces` |
| Workspace + role | `GET /api/v1/workspaces/:organizationId` |
| Membership probe | `GET /api/v1/workspaces/:organizationId/membership` |
| List repositories | `GET /api/v1/workspaces/:organizationId/repositories` |
| One repository | `GET /api/v1/workspaces/:organizationId/repositories/:repositoryId` |
| Activate / deactivate | `PATCH …/repositories/:repositoryId` |
| Issues | `GET …/repositories/:repositoryId/issues?state&label&author&assignee&search&kind&limit&offset` |
| Pull requests | `GET …/pulls?state&author&draft&base&head&since&limit&offset` |
| Contributors | `GET …/contributors?includeBots&limit&offset` |
| Activity | `GET …/activity?kind&since&limit&offset` |
| Metrics (latest/history) | `GET …/metrics?window=30d&mode=latest|history&limit` |
| Sync runs | `GET …/sync-runs` |
| Trigger sync | `POST …/sync` with `{ type: "initial"|"incremental" }` |
| Installations | `GET /api/v1/workspaces/:organizationId/github/installations` |
| Start install | `POST …/github/installations/start` |
| Remove install | `DELETE …/github/installations/:installationId` |
| Create workspace | `POST /api/v1/workspaces` |
| Better Auth | `/api/auth/*` (session, email/password, GitHub OAuth, organization) |

**Important gaps in the contract**

1. No health-index endpoint. Only raw `RepositoryMetricSnapshot` rows are
   exposed. A score must be derived and labelled as derived.
2. No attention endpoint. An attention ledger must be derived from open issues,
   pull requests, labels, assignees, and age.
3. No notification transport.
4. No AI endpoint.
5. No issue/PR mutation endpoints.
6. Only the `30d` metric window is written by the worker. The API's `window`
   regex accepts `\d+d`, but 90-day snapshots are not produced. History must be
   read from the `30d` series and filtered by date.
7. Repository list rows do not include issue/PR counts. Counts come from the
   latest metric snapshot.
8. Workspace-level issue/PR/contributor queues require fan-out across
   repositories; there is no aggregate endpoint.
9. There is no member-list route in the Express API. Members can be read from
   Better Auth's organization endpoints.

---

## 3. Implemented pages

| Route | File | Purpose | Current state |
| --- | --- | --- | --- |
| `/` | `app/page.tsx` | Redirect | **Placeholder** — hard-coded `/harbor-labs` |
| `/sign-in` | — | Authentication | **Not implemented** |
| `/onboarding` | — | First workspace | **Not implemented** |
| `/{workspace}` | `(app)/[workspace]/page.tsx` | Workspace overview | **Partial** — sample data; empty state only for hard-coded `open-atlas` |
| `/{workspace}/repositories` | `repositories/page.tsx` | Repository inventory | **Partial** — sample data; empty state hard-coded |
| `/{workspace}/repositories/{repo}` | `repositories/[repo]/page.tsx` | Repository overview | **Partial** — only `tideway`; all evidence from sample data |
| `…/{repo}/health` | `health/page.tsx` | Health report | **Partial** — only `tideway`; sample score and history; `?window` and `?state=empty` work |
| `…/{repo}/issues` | `issues/page.tsx` | Repository issues | **Not implemented** — designed placeholder |
| `…/{repo}/pulls` | `pulls/page.tsx` | Repository pull requests | **Not implemented** — designed placeholder |
| `…/{repo}/contributors` | `contributors/page.tsx` | Repository contributors | **Not implemented** — designed placeholder |
| `/{workspace}/issues` | `issues/page.tsx` | Workspace triage queue | **Not implemented** — designed placeholder |
| `/{workspace}/pull-requests` | `pull-requests/page.tsx` | Workspace review queue | **Not implemented** — designed placeholder |
| `/{workspace}/contributors` | `contributors/page.tsx` | Workspace contributor load | **Not implemented** — designed placeholder |
| `/{workspace}/insights` | `insights/page.tsx` | Maintenance insights | **Not implemented** — designed placeholder |
| `/{workspace}/settings` | `settings/page.tsx` | Installation, access, members | **Not implemented** — designed placeholder |
| `/states` | `(app)/states/page.tsx` | Design-state gallery | **Complete** — renders the real primitives |
| unmatched | `app/not-found.tsx` | 404 | **Partial** — copy refers only to the sample workspace |

### Route-level gaps

- Unknown workspace slugs render an in-shell “not found” panel instead of a real
  404. There is no `notFound()` call.
- `generateMetadata` uses sample lookups.
- `/states` sits inside the application group but is not a product route.
- Error and loading boundaries exist for the workspace and repository segments
  only; the issue/PR/contributor/settings pages have no route-specific loading.
- `?window=all` is advertised, but the API only accepts `\d+d`.

---

## 4. Component inventory and status

### Shell (`components/shell`)

| Component | Status | Notes |
| --- | --- | --- |
| `AppShell` | Complete | Skip link, sidebar offset, 1280px content. |
| `Sidebar` | Partial | Uses hard-coded workspace list and sample repository lookup. Contains a “Sample data” status card. No real workspace switcher. |
| `WorkspaceSwitcher` | Prototype | Native `<details>`; two hard-coded workspaces; copy says “Prototype workspaces”. |
| `RepositoryContext` | Prototype | Looks up `sample-data.ts`; shows the sample health score. |
| `Topbar` | Prototype | Hard-coded user, fake notification, “Sample data” badge, no sign-out. |
| `MobileNav` | Complete | Native `<dialog>`; Escape and focus trapping from platform; links close it. |
| `Tabs` | Complete | Pathname-driven `aria-current`; horizontally scrollable on mobile. |
| `PageHeader` | Complete | Breadcrumb, title, description, metadata, actions, tabs slot. |
| `Wordmark` | Complete | Accessible inline SVG. |

### UI primitives (`components/ui`)

| Component | Status | Notes |
| --- | --- | --- |
| `Button` / `ButtonLink` | Complete | Five variants; `accent` is identical to `primary` for historical reasons. |
| `Tag` / `Status` | Complete | Tone tokens; status always has a dot; text carries meaning. |
| `Notice` | Complete | Success / info / attention; `role=alert` for attention. |
| `SectionHeading` | Complete | Hairline heading, optional description and aside. |
| `StatePanel` | Complete | Empty / error / info; optional two-column detail. |
| `Skeleton` / `TextSkeleton` / `PageSkeleton` | Complete | Layout-preserving neutral skeletons. |

Missing primitives needed by real pages: table shell, pagination, filter
controls (input/select), empty table row, inline form error, confirmation
dialog, and a deterministic attention explanation.

### Repository and health (`components/repository`, `components/health`)

| Component | Status | Notes |
| --- | --- | --- |
| `PortfolioList` | Partial | Renders sample metrics; tight coupling to `RepositorySummary`. |
| `AttentionList` | Partial | Renders sample items; ranking and reasons are invented. |
| `VitalStrip` | Partial | Renders sample vitals with sparklines. |
| `ContributorList` | Partial | Renders sample contributors; role is invented. |
| `SyncPanel` | Partial | Reads `syncInfo` directly; unused by any page. |
| `HealthPlate` | Partial | Strong signature component; all inputs sample. |
| `HealthRuler` / `ComponentBar` | Complete | Deterministic 0–100 segmented ruler and weighted bars. |

### Charts (`components/charts`)

| Component | Status | Notes |
| --- | --- | --- |
| `ActivityChart` | Complete (visual) | Hand-built SVG, label thinning, release marker, accessible label. Data type is sample-specific. |
| `HealthTrendChart` | Complete (visual) | Focused 40–100 axis, steady band, last-value label, marker. Data type is sample-specific. |
| `BacklogBars` | Partial | Hard-coded to sample backlog and four age buckets that cannot be produced from the metric API. |
| `Sparkline` | Complete | Small trend line, no external dependency. |
| `DataTableToggle` | Complete | Native `<details>` table alternative. |

### Sections

| Component | Status | Notes |
| --- | --- | --- |
| `PlannedSurface` | Complete | Honest “designed, not connected” placeholder. Used by six routes. |
| `MissingSurface` | Partial | Copy is prototype-specific; should become real `notFound()` or a product empty state. |

### Library

| Module | Status | Notes |
| --- | --- | --- |
| `navigation.ts` | Partial | Good route builders; static workspace list must be removed. |
| `sample-data.ts` | Prototype | 547 lines of fabricated product data. Must stop being imported by live routes. |
| `api/client.ts` | Complete for current use | Envelope unwrap, typed `ApiError`, credentials included. Missing pulls/contributors/activity/sync/installation methods. |
| `api/server.ts` | Complete helper, unused | Forwards cookies and disables caching. No session helper. |
| `api/types.ts` | Partial | `Repository` lacks availability and sync fields; no issue/PR/contributor/activity/sync/installation types. |
| `auth-client.ts` | Complete | Organization plugin mirrors the backend. No consumer. |
| `format.ts` | Complete | Needs date/relative-time helpers for real timestamps. |
| `chart.ts` | Complete | SVG helpers. |
| `use-measured-width.ts` | Complete | Safe fallback width; no SSR mismatch. |
| `fonts.ts` | Dead code | Retired editorial fonts; not imported. |

---

## 5. Design system

The canonical system is `DESIGN.md`. The implementation matches it.

### Visual foundations

- **Canvas:** white page and panel surface; `#F6F8FA` rail and quiet fill;
  `#EAEEF2` active tracks; `#D1D9E0` hairlines.
- **Ink:** `#1F2328` primary, `#424A53` body, `#656D76` metadata,
  `#8C959F` non-text marks.
- **Functional colour:** blue `#0969DA` is the only action colour; green
  `#1F883D` health/success; amber `#9A6700` needs a person; rust `#CF222E`
  failure; purple `#8250DF` review/planned intelligence.
- **No gradients, glass, or resting elevation.** One overlay shadow token for
  popovers and dialogs.
- **Radii:** 4px marks, 6px controls, 8px panels, 12px dialogs, pill for status.
- **Spacing:** 4px base; sections separated by whitespace and hairlines, not
  nested cards.

### Typography

- System sans for interface and headings; system mono for identifiers.
- 28px H1 desktop / 24px mobile, 15px H2, 14px body, 13px UI, 12px metadata.
- Tabular numerals for every comparable number.
- The health score is the only display-scale number.
- No serif, no all-caps labels.

### Shell and responsive rules

- Desktop ≥1024px: 264px rail, sticky 56px top bar, 1280px content.
- Tablet/mobile: native dialog drawer, 16–24px gutters, 44px mobile controls,
  scrollable tabs.
- Current implementation already respects these rules; it has not been
  re-verified in a browser during this audit (see §7).

### Accessibility foundations

- Skip link, semantic landmarks, one H1 per page, breadcrumb navigation.
- `aria-current` on navigation and tabs.
- Focus-visible outline token; overlays use native `<dialog>`.
- Charts have `role="img"` labels and table equivalents.
- Reduced-motion media query disables all animation.
- Contrast pairs documented and computed in `DESIGN.md`.
- Known gap: the mobile health signal table scrolls horizontally without a
  visible cue (keyboard focus and caption are present).
- Native `<details>` popovers do not close on outside click.

---

## 6. Feature implementation status

| Feature | Classification | Evidence |
| --- | --- | --- |
| Design tokens and base styles | Complete and verified (static) | `globals.css`, `DESIGN.md` |
| App shell and navigation chrome | Implemented, not fully tested | Shell components; hard-coded workspaces |
| Workspace switcher | Placeholder | `workspaces` constant in `navigation.ts` |
| Notifications | Placeholder | Static `<details>` popover, copy says prototype |
| Account menu | Placeholder | Sample user; no sign-out |
| Sign-in | Not implemented | No route; `authClient` unused |
| Session guard | Not implemented | `(app)/layout.tsx` renders for everyone |
| Workspace resolution | Not implemented | Slug matched against hard-coded list |
| Workspace overview | Partially implemented | Layout complete; sample data |
| Repository inventory | Partially implemented | Layout complete; sample data |
| Repository overview | Partially implemented | Only `tideway`; sample data |
| Health report | Partially implemented | Client-side hypothesis; sample history |
| Issue list | Not implemented | Designed placeholder; API ready |
| Pull-request list | Not implemented | Designed placeholder; API ready |
| Contributor list | Not implemented | Designed placeholder; API ready |
| Workspace triage queues | Not implemented | No aggregate endpoint; fan-out required |
| Insights | Not implemented | No backend endpoint |
| Settings / GitHub App | Not implemented | Installation and activation APIs ready |
| Sync trigger | Not implemented | API ready |
| Repository activation | Not implemented | API ready |
| Loading states | Implemented as components | Only two route loading files |
| Empty states | Implemented as components | Sample-specific conditions |
| Error states | Implemented as component | Not driven by API errors |
| Forms and validation | Not implemented | No real form exists |
| API integration | Not implemented | No page calls the client |
| Pagination / filters | Not implemented | List endpoints support them |
| Real dates and relative time | Not implemented | Sample strings only |
| Health/attention derivation | Not implemented | Must be added over real rows |
| AI surfaces | Not implemented (correctly absent) | No endpoint; must stay labelled |

---

## 7. Verified functionality

### Static verification performed for this audit

- Read every file under `apps/web/src` (5,602 lines).
- Read the backend read/query services and all route handlers the frontend
  consumes.
- Read the Prisma models for repositories, issues, pull requests, contributors,
  metrics, sync runs, installations, and auth.
- Confirmed `pnpm --filter @backtrack/web typecheck` passes on the unmodified
  prototype (recorded in `docs/part5-design-direction.md`; re-run in the
  implementation pass).
- Confirmed the working tree contains an **untracked** `apps/web`, plus
  uncommitted design documents. Nothing was overwritten or discarded.

### Browser verification

Browser verification of the prototype was performed in the Part 5 pass at
390×844, 1024×900, and 1440×1000. The repository overview, workspace overview,
health report, empty health state, planned surface, state gallery, mobile
drawer, and notification popover were reviewed; no horizontal overflow was
found and tabs exposed the correct `aria-current`.

**This audit did not treat that as proof of product functionality.** The
screens were rendering sample data. Real-route verification is recorded after
the implementation pass, with the exact commands and results.

### Not verifiable without a session

The deployed database currently contains only old integration-test fixture
organisations and no repositories or users with credentials. Populated states
cannot be reached without seeding a disposable QA workspace. The implementation
pass will verify unauthenticated, empty, error, and (where possible)
authenticated states, and will document anything it cannot verify.

### Image-request limit note

The earlier failure `A request may carry at most 16 images; this one has 17` is
not produced by this application's request pipeline: the web client sends no
image payloads and the API has no image upload route. It originates in agent
context assembly (too many screenshots attached to one model request). The
implementation pass therefore uses source inspection, textual reports, and a
small number of targeted screenshots rather than bulk image capture.

---

## 8. Known bugs and limitations

### Correctness and runtime

1. Every live page displays fabricated data without a machine-readable marker;
   the “Sample data” badges are visual only.
2. The root redirect ignores the session and always goes to `/harbor-labs`.
3. Unknown workspaces are not real 404s.
4. `HealthPlate` computes its delta from the first history point but labels it
   from a hard-coded date.
5. `BacklogBars` exposes four age buckets that the metric API cannot produce.
6. The top bar and sidebar duplicate the sample-data badge and prototype copy.
7. `STATUS` and `sync-panel` are dead or sample-only components.
8. `lib/fonts.ts` and six font files are dead weight.
9. `Repository` wire type omits fields the API actually returns
   (`availability`, `lastSuccessfulSyncAt`, `syncCheckpointAt`, and others).
10. The API exposes `window=30d` snapshots only, so a 90-day request would
    return an empty series.

### Accessibility and interaction

11. `<details>` popovers stay open on outside click and on route change.
12. The mobile signal table has no visible horizontal-scroll affordance.
13. Chart SVGs render with a measured fallback width on first paint; acceptable
    but should be rechecked for layout shift.
14. Notification and account popovers are not keyboard-verified after the
    implementation changes.
15. No form exists, so error association, labels, and validation are unproven.

### Architecture

16. The sample-data module is imported by domain components, so replacing data
    requires type changes in `attention-list`, `contributor-list`,
    `portfolio-list`, `vital-strip`, `health-plate`, `backlog-bars`,
    `activity-chart`, and `health-trend-chart`.
17. Workspace identity is duplicated between `navigation.ts` and page copy.
18. No request cache or de-duplication layer; the first real implementation
    must avoid a fan-out waterfall.
19. No test harness for the web app.
20. No environment validation for `NEXT_PUBLIC_API_URL`; an invalid value fails
    at request time.

---

## 9. Missing features

1. Sign-in, sign-up, sign-out, and a server-side session guard.
2. Workspace onboarding (create the first workspace) and workspace switching
   from real memberships.
3. Real workspace, repository, metric, issue, PR, contributor, activity, and
   sync-run data.
4. URL-driven filters, search, sorting, and pagination for issue/PR lists.
5. Workspace-level triage queues that fan out across repositories.
6. Repository activation, sync trigger, installation connect/disconnect, and
   role-aware controls in settings.
7. A deterministic, documented health derivation and attention ranking.
8. Honest partial-data states: no snapshot, never synced, suspended
   installation, removed repository, permission denied, API unavailable.
9. Real relative dates and timezone policy.
10. Lint configuration and automated tests for pure derivation functions.
11. Playwright visual regression after the route set stabilises.

---

## 10. Recommended improvements

### Must do before the frontend can be called complete

- Authenticate and guard every product route.
- Replace every sample-data import with the real API.
- Keep empty/loading/error/partial states for every data surface.
- Make health and attention deterministic and explain them in the interface.
- Keep the existing visual system; do not redesign working pages.
- Remove prototype-only copy and dead sample code from product routes.

### Should do

- Add a small shared query layer with React `cache()` so a page does not fetch
  the same workspace/repository twice.
- Extend `lib/api/types.ts` to the exact wire shapes, or move DTOs into
  `@backtrack/shared` when the read surface stabilises.
- Add pure-function tests for health, attention, date bucketing, and pagination
  URL building.
- Add lint (ESLint flat config) and a CI script that runs typecheck, tests, and
  build.
- Add a visible skip link target check and keyboard traversal after every route.
- Add a scroll hint to the mobile signal table.

### Nice to have

- Server-computed health and attention endpoints (the correct long-term home).
- Notifications transport.
- Saved views.
- AI surfaces, only after a labelled backend contract exists.

---

## 11. Prioritized implementation roadmap

### P0 — Make the application real

1. Add `lib/api` methods and wire types for every endpoint the UI needs.
2. Add server session resolution and `/sign-in`.
3. Add root workspace resolution and `/onboarding`.
4. Add a route guard for the workspace subtree.
5. Replace static workspace data in the shell with real memberships and user.
6. Replace repo and workspace pages with real API data, loading, and empty
   states.
7. Add deterministic health and attention derivations with explicit method
   copy.

### P1 — Complete the product surfaces

8. Repository issues, pulls, contributors with URL filters and pagination.
9. Workspace issues, pulls, contributors via bounded fan-out.
10. Settings: installation connect/disconnect, repository activation, sync
    trigger, role-aware disabled states.
11. Insights: deterministic portfolio comparison and attention ledger; leave
    AI explicitly absent.

### P2 — Quality

12. Pure-function unit tests.
13. ESLint configuration.
14. Browser route matrix at 390/1024/1440, keyboard traversal, focus order,
    reduced motion, 200% zoom.
15. Production build and bundle review.

### P3 — Deferred by contract

16. Server-side health and attention endpoints.
17. Notifications.
18. Issue/PR write actions.
19. AI-assisted features.

---

## 12. Design direction to preserve

Future sessions must reproduce this direction unless the product explicitly
changes it:

- **Position:** professional, minimalist, developer-focused. GitHub-familiar
  mechanics with a distinct attention-first reading order.
- **Surfaces:** white; `#F6F8FA` rail; `#EAEEF2` active tracks; 1px `#D1D9E0`
  hairlines. No card grids.
- **Type:** system sans; system mono for identifiers; 14/13/12px scale; one
  display-scale health number; sentence case.
- **Colour:** blue only for action; green health/success; amber needs a person;
  rust failure; purple review/planned intelligence.
- **Shape:** 6px controls, 8px panels, 12px dialogs, pill only for status.
- **Motion:** one entrance, one chart draw, meaningful hover; reduced motion
  fully supported.
- **Reading order:** where am I → what is this → how is it → what needs me →
  why → what changed.
- **Honesty:** every derived number names its inputs and limits; no planned
  capability is presented as live; empty and partial states are product states.

The canonical documents are `DESIGN.md` (visual system), `PRODUCT.md` (product
context), and `docs/part5-design-direction.md` (IA and staged plan). This audit
supersedes the implementation status in those documents, not their design
direction.

---

## 13. Implementation pass results — 23 November 2026

### 13.1 What was implemented

**Authentication and access**

- `/sign-in` with email/password sign-in, account creation, and GitHub OAuth
  through Better Auth.
- Server-side session resolution (`lib/auth.ts`) and a guard on every product
  route through `[workspace]/layout.tsx`.
- `/onboarding` for creating the first workspace through the existing
  `POST /api/v1/workspaces` endpoint.
- `/` resolves the landing workspace from the caller's real memberships and the
  session's active organisation. No slug is hard-coded.
- Real account menu, sign-out, workspace switcher, and mobile navigation.

**Real data**

- Added typed server read functions for every endpoint the UI needs
  (`lib/api/queries.ts`, `lib/dashboard.ts`).
- Extended wire types to the actual serialized response shapes.
- Workspace overview, repository inventory, repository overview, health, issues,
  pull requests, contributors, workspace queues, insights, and settings now read
  the API.
- Every sample-data import was removed from product routes. The unused
  prototype fixture is retained on disk for design history but is not imported.

**Deterministic readings**

- `lib/health.ts` derives the maintenance index from persisted
  `RepositoryMetricSnapshot` rows. Components are rounded, missing samples are
  excluded, and remaining weights are renormalised. The formula and limitations
  are printed on the health page.
- `lib/attention.ts` derives the attention ledger from open issues and pull
  requests using five printed rules:
  security-labelled for 7+ days, unassigned for 14/30+ days, waiting 7/14+ days
  for review, idle 60+ days, and drafts open 30+ days.
- Unit tests cover both derivations, label thresholds, history mapping, duration
  formatting, and relative time.

**Product surfaces**

- Repository issues and pulls: URL-driven state, search/label/assignee/author,
  draft/base filters, pagination, external GitHub links, accessible tables.
- Repository contributors: real contribution mix, bot toggle, totals, and
  sensitivity-reviewed copy.
- Workspace issues, pulls, and contributors: bounded fan-out across repositories,
  merged deterministically, with the bound printed.
- Insights: portfolio comparison, attention ledger, and an explicit statement
  that no AI or notifications contract exists.
- Settings: installation list, install/disconnect, repository activation,
  sync trigger, member list from Better Auth, and role-aware controls.
- Loading, empty, error, paused, removed, never-synced, and no-snapshot states
  are rendered from real conditions.

**Consistency and cleanup**

- Shell no longer claims to be running on sample data; prototype notification
  and fake account copy were removed.
- Removed the fabricated “2 block a release”, age-bucket backlog, and sample
  repository context.
- Fixed `formatDuration` hour/day formatting and rounded signal scores.
- Added a real in-shell 404 and a generic root 404.
- Extracted shared filter, pagination, issue-table, and pull-table components.

### 13.2 Files added or changed

Added:

- `apps/web/src/app/sign-in/page.tsx`
- `apps/web/src/app/onboarding/page.tsx`
- `apps/web/src/app/(app)/[workspace]/layout.tsx`
- `apps/web/src/app/(app)/[workspace]/not-found.tsx`
- `apps/web/src/components/auth/sign-in-form.tsx`
- `apps/web/src/components/auth/sign-out-button.tsx`
- `apps/web/src/components/onboarding/create-workspace-form.tsx`
- `apps/web/src/components/data/filter-bar.tsx`
- `apps/web/src/components/data/issue-table.tsx`
- `apps/web/src/components/data/pagination.tsx`
- `apps/web/src/components/data/pull-table.tsx`
- `apps/web/src/components/settings/installation-controls.tsx`
- `apps/web/src/components/settings/repository-access.tsx`
- `apps/web/src/lib/api/paths.ts`
- `apps/web/src/lib/api/queries.ts`
- `apps/web/src/lib/attention.ts`
- `apps/web/src/lib/attention.test.ts`
- `apps/web/src/lib/auth.ts`
- `apps/web/src/lib/dashboard.ts`
- `apps/web/src/lib/dates.ts`
- `apps/web/src/lib/health.ts`
- `apps/web/src/lib/health.test.ts`
- `apps/web/src/lib/view.ts`
- `apps/web/src/lib/workspace.ts`
- `README.md`
- `docs/FRONTEND_IMPLEMENTATION_AUDIT.md`

Rewritten or updated:

- All pages under `apps/web/src/app/(app)/[workspace]/**`.
- `apps/web/src/app/page.tsx`, `not-found.tsx`, `(app)/layout.tsx`,
  `(app)/error.tsx`, `(app)/states/page.tsx`.
- Shell components (`AppShell`, `Sidebar`, `Topbar`, `MobileNav`).
- Repository components (`PortfolioList`, `AttentionList`, `ContributorList`,
  `VitalStrip`, `SyncPanel`).
- Health plate and component bar.
- Charts now accept generic series instead of sample types.
- `lib/api/client.ts`, `lib/api/server.ts`, `lib/api/types.ts`,
  `lib/auth-client.ts`, `lib/format.ts`, `lib/navigation.ts`.
- `apps/web/package.json` and `pnpm-lock.yaml` (test runner).
- `docs/part5-design-direction.md` status note.

Not touched: backend source, Prisma schema or migrations, auth server
configuration, GitHub integration, environment files, `docker-compose.yml`,
`turbo.json`.

### 13.3 Verification performed

Commands:

```bash
pnpm --filter @backtrack/web typecheck   # PASS
pnpm --filter @backtrack/web test        # PASS, 11 tests
pnpm --filter @backtrack/web build       # PASS, 16 routes, 7 static
pnpm lint                                # no web lint script exists; no task executed
```

Browser (Chrome headless, authenticated against a disposable local PostgreSQL
with all seven migrations applied):

| Check | Result |
| --- | --- |
| `/` unauthenticated | 307 → `/sign-in` |
| `/onboarding` unauthenticated | 307 → `/sign-in` |
| `/states` | 200, real components |
| Sign-in form | Rendered and submitted successfully |
| Workspace overview | 200, real repository, attention, coverage |
| Repository inventory | 200 |
| Repository overview | 200, vitals, index, attention, flow, backlog, contributors, sync |
| Health report (`30d`) | 200, score, signals, history table |
| Repository issues (`state=closed`) | 200, filter round-trip, correct closed issue |
| Repository pulls (`state=all`) | 200, filter round-trip, correct pull |
| Repository contributors | 200, both recorded people |
| Workspace issues / pulls / contributors | 200 with repository context |
| Insights | 200, portfolio comparison and ledger |
| Settings | 200, installation, activation, sync, members |
| Pause / activate repository | Success message and refreshed tag verified |
| Trigger incremental sync | Queued message verified |
| Empty workspace overview / repositories | Correct prerequisite states |
| Missing workspace | 404 fallback content |
| Sign out | Redirected to `/sign-in` |
| Horizontal overflow | 0 at 390px and 1440px on tested routes |
| Console errors / page errors / failed requests | None on the full route matrix |
| Skip link | First Tab focus |
| Mobile drawer | Opens; Escape closes |
| Active navigation | Correct `aria-current` on shell and tabs |

The browser run used a disposable local database and QA workspace. The QA rows
were removed after verification; the shared remote database was not migrated or
seeded.

### 13.4 Remaining known limitations

1. **The shared remote database is missing six Part 3 migrations.** It only has
   `20261115120000_auth_workspaces_github`. Authenticated routes cannot be
   exercised against it until `prisma migrate deploy` runs in that environment.
   This is an environment state, not a frontend defect.
2. **Health and attention are still client-derived.** They are deterministic and
   reproducible, but the correct long-term home is a server endpoint. This is the
   next backend phase.
3. **No lint configuration exists for `apps/web`.** `pnpm lint` is a no-op across
   the monorepo. Add ESLint before treating CI as authoritative.
4. **No Playwright visual-regression suite.** The route matrix was verified
   manually with a script; it is not checked in.
5. **404 responses stream as HTTP 200 in Next dev** because a route-level
   `loading.tsx` commits the response before `notFound()` resolves. The 404
   fallback content is correct. Re-check status codes against a production
   build.
6. **Popovers still use native `<details>`** and do not close on outside click.
   Keyboard and Escape behaviour for the drawer are verified; popover outside
   click is not.
7. **No notifications transport, saved views, bulk actions, or write actions.**
   These remain planned and are not presented as live.
8. **AI surfaces remain absent.** No endpoint exists and no generated commentary
   is shown.
9. **Workspace queues are bounded.** Workspace issues, pulls, and contributors
   read a page per repository; full pagination requires an aggregate endpoint.
10. **No server-side date policy.** Formats are `en-GB` and UTC in the client.

### 13.5 Next recommended phase

The roadmap does not name a Part 6 explicitly. The highest-value next phase is
**server-owned read models and write safety**:

1. Move health and attention derivation into the API, with the same formula and
   rules, covered by unit and integration tests.
2. Add `GET /workspaces/:id/health` and `GET /workspaces/:id/attention` (or
   repository-scoped equivalents) so clients cannot fork the definition.
3. Add installation repository reconciliation to settings (the endpoint exists
   but is not surfaced), and an operation log for sync runs.
4. Add lint and a Playwright route matrix to CI.
5. Only after those: saved views and issue/PR write actions, with explicit
   confirmation and undo.

Notifications and AI remain blocked on contracts that do not exist.
