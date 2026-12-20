# Part 4 — Design Foundation and Frontend Architecture

> Historical snapshot. For current behavior, styling and checks see the
> [README](../README.md), [design system](../DESIGN.md) and [testing guide](testing.md).

**Status:** historical record. The audit, API contract, route architecture, and accessibility findings remain valid. The warm-paper / serif visual direction described in §2 and in the original `DESIGN.md` has been superseded by the Part 5 light-first system. See `docs/part5-design-direction.md` and the current `DESIGN.md`.

No backend API, database schema, authentication behaviour, or protected file was modified. Nothing was committed or pushed.

Companion documents:

- `DESIGN.md` — the visual system and component rules.
- `PRODUCT.md` — product context, users, principles, vocabulary.
- `apps/web/` — the working prototype.

---

## 1. Frontend architecture audit

### 1.1 What existed

The repository is a pnpm workspace monorepo (pnpm 11.1.1, Node ≥24, Turbo 2, TypeScript 5.9.3 strict).

```
backtrack/
├─ apps/
│  ├─ server/      Express 5 API, Better Auth, GitHub App webhooks
│  ├─ worker/      BullMQ processors, reconciliation, metrics
│  └─ web/         EMPTY DIRECTORY — no package.json, no source
├─ packages/
│  ├─ config/      zod-validated environment
│  ├─ database/    Prisma 7 schema, generated client, migrations
│  ├─ github/      GitHub App client / Octokit helpers
│  ├─ logger/      structured logging
│  ├─ queue/       BullMQ connection and queue names
│  └─ shared/      zod envelope + id/slug schemas only
├─ docs/
│  └─ part3-github-pipeline.md
├─ docker-compose.yml
├─ turbo.json
└─ pnpm-workspace.yaml
```

### 1.2 Findings

| Question | Finding |
| --- | --- |
| Does a frontend application exist? | **No.** `apps/web` was an empty directory. There was no Next.js, React, Vite, or frontend package of any kind. |
| Next.js version / configuration | None existed. This phase establishes **Next.js 16.4.6** with the App Router and React **19.2**. |
| Tailwind and shadcn setup | None existed. No Tailwind config, no `components.json`, no Radix/shadcn dependencies, no global CSS. This phase establishes **Tailwind 4.3.5** with CSS-first `@theme` tokens. shadcn is intentionally not installed (see decisions). |
| Shared packages and design tokens | No design tokens existed anywhere. `packages/shared` exports only zod schemas for the API envelope and id/slug validation. No DTO types, no UI package, no chart package. |
| Authentication integration | Backend only. Better Auth 1.7.23 with the **organization** plugin, Prisma adapter, GitHub OAuth and email/password. Sessions are cookies. `trustedOrigins` is `FRONTEND_URL`, CORS uses `CORS_ORIGIN` with credentials. No client, sign-in screen, route guard, or session-aware shell existed. |
| API client / type sharing | No client. The API exposes `{ success: true, data }` / `{ success: false, message, code }`. Repository and metric shapes are defined by Prisma models and serializers, not exported as frontend DTOs. |
| Route conventions | None existed. The App Router structure, route helpers, and URL conventions in this phase are new and documented below. |
| Build/dev conventions | Turbo runs `build`, `dev`, `typecheck`, `test`, `clean`; `dev` depends on `^build`. The backend reads one root `.env`. The frontend uses `NEXT_PUBLIC_API_URL` only. |
| Existing design direction | None. The product had no logo, palette, typography, or UI primitives. |

### 1.3 Backend contract discovered (for the frontend, not changed)

- API base: `http://localhost:4000`, web dev origin: `http://localhost:3000`.
- Better Auth is mounted at `/api/auth/*splat` before JSON parsing.
- Workspace routes:
  - `POST /api/v1/workspaces`, `GET /api/v1/workspaces`
  - `GET /api/v1/workspaces/:organizationId`
  - `GET /api/v1/workspaces/:organizationId/membership`
  - `GET /api/v1/workspaces/:organizationId/repositories`
  - `GET /api/v1/workspaces/:organizationId/repositories/:repositoryId`
  - `PATCH /api/v1/workspaces/:organizationId/repositories/:repositoryId`
- Repository read/sync routes:
  - `GET .../repositories/:repositoryId/issues|pulls|contributors|activity|metrics`
  - `POST .../repositories/:repositoryId/sync`
  - `GET .../repositories/:repositoryId/sync-runs`
  - `POST .../github/installations/:installationId/sync`
- Metrics: `RepositoryMetricSnapshot` stores daily deterministic windows (`30d`, `90d`, `all`) with open/closed/stale/unassigned issues, open/draft/stale PRs, first-response, first-review, merge-cycle seconds, active contributors, and a contributor distribution JSON.
- List endpoints return `{ items, total, limit, offset, hasMore }` inside the envelope.
- All reads verify membership and scope every query by `organizationId` + `repositoryId`.
- BigInt values are serialized as decimal strings by the API.

### 1.4 Consequences for the frontend

1. A new application had to be created, not extended. The design system needed to be established from zero.
2. The API is already the source of truth for auth, workspaces, repositories, and metrics; the frontend must not duplicate or fake it.
3. Type sharing is an opportunity, not yet a reality. The web app defines the narrow DTOs it reads (`src/lib/api/types.ts`) and documents that they should move to `@backtrack/shared` once the read surface stabilises.
4. The API's cookie-based Better Auth session and credentialed CORS make a **server-first Next.js app** with forwarded cookies the simplest correct integration. No token storage, no auth proxy, no local session duplication.

---

## 2. Design system

The complete system is in [`DESIGN.md`](../DESIGN.md). Summary:

- **Direction:** a maintenance ledger. Editorial typography, warm paper, an ink spine, one restrained green.
- **Display:** Newsreader variable (self-hosted), used for page titles, section headings, and the health score.
- **Interface:** Instrument Sans variable (self-hosted), 15px body, 12–14px metadata.
- **Identifiers:** IBM Plex Mono, limited to repository handles, issue numbers, branches, and SHAs.
- **Colour:** `#F6F3EA` paper, `#101B2A` ink, `#2C6A4E` green, `#8A5A20` attention, `#96412F` failure. All normal-text pairs pass 4.5:1; see the contrast table.
- **Shape:** 1px hairlines, 0–4px radii, no resting shadows, no gradients.
- **Motion:** one page entrance, one chart draw, meaningful hover/nav transitions; full reduced-motion support.
- **States:** designed empty, loading, error, success, paused, and unavailable states.

---

## 3. Application information architecture

### 3.1 Navigation

```
Workspace switcher (organisation)
│
├─ Overview                 portfolio condition + attention digest
├─ Repositories             all repositories, including paused / never synced
│   └─ Repository detail
│       ├─ Overview         vitals, health plate, attention, flow, backlog, contributors
│       ├─ Health           index history, signals, method, annotations
│       ├─ Issues           (Part 5)
│       ├─ Pull requests    (Part 5)
│       └─ Contributors     (Part 5)
│
├─ Issues                   workspace triage queue (Part 5)
├─ Pull requests            workspace review queue (Part 5)
├─ Contributors             people and review load (Part 5)
│
├─ Maintenance insights     workspace attention ledger and portfolio comparison (Part 5)
└─ Settings                 GitHub App, repository activation, members, retention (Part 5)
```

The workspace switcher is a `<details>` disclosure in the rail. It lists the user's organisations with repository count and a current marker. Switching is a real route change (`/{workspace}`); in this prototype the workspaces are sample data.

### 3.2 Why this structure

- **Overview before repositories.** The workspace overview answers "where should I look first?" rather than forcing a repository choice. It is the maintainer's entry point after sign-in.
- **Repository detail is a dossier, not a settings page.** Overview, Health, Issues, PRs, and Contributors are peer tabs. Health is a first-class destination because it is the product's differentiator, not a sub-panel of a generic dashboard.
- **Workspace-level triage is separate from repository triage.** A maintainer with five repositories should not have to open each one to find all unowned issues. The workspace Issues/PRs/Contributors surfaces are the aggregated view.
- **Settings last.** It is operational, not daily. It lives at the bottom of the rail, separated by a rule.
- **No "dashboard" label.** The language is about maintenance work, not generic analytics.

### 3.3 Primary journey: sign in to understanding a repository

1. **Sign in.** GitHub OAuth (or email/password) through Better Auth. The user returns to the web origin with a session cookie.
2. **Resolve workspace.** The app lists the user's organisations. If there is exactly one, land on `/{workspace}`. If there are several, show the workspace switcher with the last-used workspace selected. If there are none, the empty workspace state explains that a GitHub App installation is required.
3. **Read the workspace overview.** The header states the portfolio condition in one sentence. The vitals strip gives median health, open issues, open PRs, and the number of items needing attention. The repository ledger shows every repository with its health and last sync.
4. **Choose a repository.** `tideway` is the sample. The repository header establishes identity (language, visibility, branch, stars) and offers the health report.
5. **Read the repository overview.** The vitals strip establishes the current numbers. The ink health plate gives the index, state, and contributing signals. The attention list names the five items a maintainer should act on. Flow and backlog explain why the numbers look the way they do.
6. **Open the health report.** The user changes the window, sees the trend, reads the weighted signal table, and reads the method and limitations. The health report is where trust in the index is established.
7. **Act.** Clicking an attention item leads to the repository issues or pull requests surface (Part 5), where assignment, labels, and review can happen. The prototype stops at the designed placeholder.

Secondary journeys:

- **Portfolio lead:** overview → sort repositories by health → open the strained repository → health report → backlog shape.
- **Reviewer:** workspace pull requests → waiting-on-maintainer queue → repository PR list.
- **Returning user:** direct link to `/{workspace}/repositories/{repo}/health?window=30d`; the URL carries the window so a report is shareable.

### 3.4 URL scheme

| Route | Purpose |
| --- | --- |
| `/` | Redirects to the last/default workspace (`/harbor-labs` in the prototype) |
| `/{workspace}` | Workspace overview |
| `/{workspace}/repositories` | Repository list |
| `/{workspace}/repositories/{repo}` | Repository overview |
| `/{workspace}/repositories/{repo}/health?window=30d\|90d\|all` | Health report |
| `/{workspace}/repositories/{repo}/issues` | Repository issues (placeholder) |
| `/{workspace}/repositories/{repo}/pulls` | Repository pull requests (placeholder) |
| `/{workspace}/repositories/{repo}/contributors` | Repository contributors (placeholder) |
| `/{workspace}/issues` | Workspace issues (placeholder) |
| `/{workspace}/pull-requests` | Workspace pull requests (placeholder) |
| `/{workspace}/contributors` | Workspace contributors (placeholder) |
| `/{workspace}/insights` | Maintenance insights (placeholder) |
| `/{workspace}/settings` | Workspace settings (placeholder) |
| `/states` | Interface state gallery (design review only) |

Filters, windows, and pagination belong in the URL. The health window is already URL-driven; issue filters will follow the same rule in Part 5.

---

## 4. Frontend architecture proposal

### 4.1 Stack

| Concern | Choice | Version |
| --- | --- | --- |
| Framework | Next.js App Router, React Server Components | 16.4.6 / React 19.2 |
| Language | TypeScript, strict | 5.9.3 |
| Styling | Tailwind CSS v4, CSS-first `@theme` | 4.3.5 |
| Fonts | `next/font/local`, self-hosted WOFF2 | — |
| Auth client | `better-auth/react` + organization client | 1.7.23 |
| Charts | Hand-built SVG components | — |
| Icons | Custom inline SVG set | — |
| State | RSC + URL search params + local component state | — |
| Package manager | pnpm workspace | 11.1.1 |

No new runtime library is used for UI, charts, dates, class merging, or state. `better-auth` is the only new runtime dependency beyond React/Next; it mirrors the existing backend auth.

### 4.2 File structure

```
apps/web/
├─ next.config.ts
├─ postcss.config.mjs
├─ tsconfig.json
├─ .env.example
└─ src/
   ├─ app/
   │  ├─ layout.tsx                 fonts, metadata, viewport
   │  ├─ globals.css                tokens, base, motion
   │  ├─ page.tsx                   redirect to the active workspace
   │  ├─ icon.svg
   │  ├─ not-found.tsx              standalone 404 (outside the shell)
   │  └─ (app)/
   │     ├─ layout.tsx              AppShell
   │     ├─ error.tsx               route error boundary (shell preserved)
   │     ├─ states/page.tsx         state gallery
   │     └─ [workspace]/
   │        ├─ page.tsx
   │        ├─ loading.tsx
   │        ├─ repositories/…
   │        ├─ issues/page.tsx
   │        ├─ pull-requests/page.tsx
   │        ├─ contributors/page.tsx
   │        ├─ insights/page.tsx
   │        └─ settings/page.tsx
   ├─ components/
   │  ├─ shell/                     rail, topbar, drawer, tabs, page header
   │  ├─ ui/                        button, tag, section heading, notice, state panel, skeleton
   │  ├─ charts/                    activity, health trend, sparkline, backlog, data table
   │  ├─ health/                    health plate, ruler, component bar
   │  ├─ repository/                attention list, portfolio list, vitals, contributors, sync
   │  ├─ sections/                  honest placeholder surfaces
   │  └─ icons.tsx
   └─ lib/
      ├─ fonts.ts
      ├─ navigation.ts              route helpers + nav model
      ├─ format.ts
      ├─ chart.ts                   path + scale helpers
      ├─ use-measured-width.ts      ResizeObserver hook
      ├─ sample-data.ts             the only sample dataset
      ├─ auth-client.ts             Better Auth browser client
      └─ api/
         ├─ types.ts                wire DTOs
         ├─ client.ts               browser fetch + envelope + typed error
         └─ server.ts               cookie-forwarding server fetch
```

### 4.3 Component organisation

- **`shell/`** owns the persistent frame and navigation. Only `Sidebar`, `Topbar`, `MobileNav`, and `Tabs` are client components because they read `usePathname` or use a dialog. The sidebar contents are shared between desktop and the mobile drawer so there is one navigation model.
- **`ui/`** contains small, product-agnostic primitives. They are hand-built and token-driven. There is no generic `Card` because the design avoids card containers.
- **`health/`** contains the signature composition. It is intentionally not generalised into a chart library.
- **`repository/`** contains the ledger components used by both the workspace and repository pages (`PortfolioList`, `AttentionList`) so the reading pattern is consistent.
- **`charts/`** contains a small set of visualisations with shared scale/path utilities. Each chart is independent and accepts typed data; no chart is a generic configurable component yet.
- **`sections/`** contains the explicit placeholder surface used by pages that are defined in the IA but not implemented.
- **Server by default.** Only `usePathname`, `ResizeObserver`, and native dialog interaction force `"use client"`. Sample data is read on the server and passed to client chart components.

### 4.4 API integration strategy

Current state:

- `src/lib/api/client.ts` is a real browser client for the existing endpoints. It unwraps the API envelope, sets `credentials: "include"`, and converts failures into a typed `ApiError` with status and code.
- `src/lib/api/server.ts` forwards the incoming cookie to the API for future server components. It disables caching for session-dependent reads.
- `src/lib/api/types.ts` describes only the fields the interface reads. It intentionally does not import Prisma types.
- `src/lib/sample-data.ts` is the only sample dataset. Every page that uses it displays a visible "Sample data" marker. It is not fetched, generated, or written back.

Part 5 seam:

1. Replace sample reads with `serverApiFetch` inside server components or `api` inside client interactions.
2. Keep one fetch per route segment; pass plain data to client charts.
3. Add `revalidate`/cache tags for public repository reads and `no-store` for membership-scoped reads.
4. Move the DTOs into `@backtrack/shared` when the read shapes are stable. Do not create a second copy of a type.

Why not a data-fetching library now:

- The prototype has no client cache, no optimistic writes, and no polling. A server-first fetch plus URL state is enough.
- If Part 5 adds interactive filtered tables, infinite scrolling, or background sync polling, add **TanStack Query** then; do not add Redux/Zustand for server data.

### 4.5 Authentication and session handling

Backend facts: Better Auth cookies, organization plugin, `trustedOrigins = [FRONTEND_URL]`, CORS with credentials. There is no bearer token in the current flow.

Proposed client/session architecture:

1. **Browser client:** `createAuthClient({ baseURL: NEXT_PUBLIC_API_URL, plugins: [organizationClient()], credentials: "include" })`. This is already in `src/lib/auth-client.ts`.
2. **Sign-in screen (Part 5):** GitHub OAuth primary, email/password secondary. Call `signIn.social({ provider: "github", callbackURL: "/{workspace}" })`. Do not build a custom OAuth flow.
3. **Server guard (Part 5):** a server component in the authenticated route group calls the session endpoint with the forwarded cookie. If there is no session, redirect to `/sign-in?next=<path>`. The guard is enforced on the server; the client session hook is only for rendering user menus.
4. **Workspace resolution:** validate the `{workspace}` slug against the user's organisations on the server. Never trust the URL as authorisation; the API already checks membership, but the UI should not flash another workspace's chrome.
5. **Active organisation:** Better Auth's organization plugin supports an active organisation on the session. Set it when the workspace switcher changes (`organization.setActive`), then navigate. The URL remains the source of truth for rendering.
6. **Middleware:** at most a cheap "no session cookie" redirect. It is not an authorisation boundary and must not be used to validate membership.
7. **Cross-origin development:** cookies require `credentials: "include"` and exact CORS origins. In production, serve the web and API on the same site (subdomains with a shared cookie domain, or a reverse proxy for `/api`) to avoid third-party cookie restrictions.

Nothing in this phase enables or changes auth; the prototype is intentionally unguarded and labelled as sample data.

### 4.6 Loading and error boundaries

| Boundary | Implementation |
| --- | --- |
| Route loading | `loading.tsx` for the workspace and repository segments, using a layout-preserving `PageSkeleton` (paper/ink surfaces, no gradient shimmer) |
| Route error | `app/(app)/error.tsx` — client boundary inside the shell, with retry and a reference digest |
| Unknown workspace/repo | In-prototype `MissingSurface` inside the shell. The production implementation will use `notFound()` so the response carries a real 404. |
| Suspense (future) | Wrap slow evidence panels individually so the header and vitals render immediately. Do not suspend the whole page. |
| Toast / write feedback | Not implemented. Part 5 will use inline notices, not toast stacks, for confirmations. |

An important practical note: calling `notFound()` from a dynamic page in Next 16.4.6 produced a development-only performance-measure exception that surfaced the framework overlay. The prototype uses a designed in-shell missing state instead. The production path remains `notFound()`; this should be rechecked in a later Next patch.

### 4.7 State management

- **Server state:** server components + `serverApiFetch`; no client cache in Part 4.
- **URL state:** the health window, and future filters, pagination, sorting, and search. This makes reports shareable and back-button correct.
- **Local UI state:** mobile drawer open/closed (native dialog), `<details>` disclosures, chart width measurement. No global store.
- **Form state:** none in this phase. Part 5 should use uncontrolled forms + server validation, with field-level errors near the field.
- **Write state:** plan for explicit pending/success/error states per action, not optimistic updates for destructive actions.

### 4.8 Charting approach

- Hand-built SVG, one component per chart, with typed data props.
- Real pixel coordinates from `ResizeObserver`; SVG is absolutely positioned inside a measured box so it cannot feed its width back into the grid. This was a real bug found during browser review: a 640px fallback SVG expanded a grid track and caused horizontal page overflow at 390px.
- Shared helpers: `linePath`, `areaPath`, `niceMax`.
- Every chart has:
  - an accessible name describing the series and endpoints;
  - direct labels and a legend with line-style samples;
  - a `<details>` data table with the same values;
  - reduced-motion-safe drawing;
  - a labelled axis floor when the axis does not start at zero.
- No chart library is added. If Part 5 needs crosshair tooltips, zoom, or brushing, evaluate `d3-scale` + custom SVG or `visx`; avoid importing a full themed chart kit that would override the visual system.
- The health trend uses a 40–100 axis when the minimum value clears 45, with the floor printed. A 0–100 axis made a 13-point improvement look flat and undermined the report.

### 4.9 Responsive layout strategy

- CSS Grid + Tailwind breakpoints, mobile-first.
- The 252px rail is fixed at ≥1024px and becomes a native dialog drawer below it.
- Two-column evidence modules use `xl` when each column needs at least ~400px; at 1024px they stack. This was corrected after the tablet review showed cramped attention rows.
- Tables use either a stacked ledger row (repository list) or a contained horizontal scroll with `min-w-0` on the grid parent (health signal table, data tables).
- Charts measure their container rather than relying on viewBox scaling.
- Primary controls are 44px on mobile and 36px on desktop.
- Verified at 390×844, 1024×900, and 1440×1000; also inspected at 768×1024 through CSS behaviour.

### 4.10 Accessibility and performance

- All normal text meets 4.5:1; see the verified table in `DESIGN.md`.
- Keyboard focus is visible on paper and ink; the sidebar and drawer use `on-ink` focus colours.
- The mobile drawer is a native `<dialog>` for focus trapping and Escape.
- Charts have text descriptions and data tables; status has text, not colour alone.
- The skip link is the first tab stop.
- Self-hosted fonts eliminate external requests. No client-side UI library, no chart library, no date library.
- A small number of client components (navigation chrome, tabs, charts) carry interactivity; pages are server-rendered.
- No layout shift from charts: containers have explicit heights and the SVG is absolutely positioned.
- `prefers-reduced-motion` is handled globally and in the chart draw.

---

## 5. Decisions and rationale

1. **Next.js 16 App Router rather than a Vite SPA.** The app is read-heavy and session-scoped; server components keep cookies on the server, reduce client JS, and give route-level loading/error boundaries for free. The backend already separates API and web origins.
2. **Tailwind v4 with CSS-first `@theme` tokens.** Tokens live in one CSS file and are consumed by both utility classes and plain CSS. No JS config drift, no second token source. `DESIGN.md` mirrors the values.
3. **No shadcn/Radix in Part 4.** The surface needs a small number of primitives (button, tag, notice, state panel, dialog). Hand-building them keeps the editorial radii, focus treatment, and token usage exact and avoids importing a second design language. Adopt Radix primitives selectively later if complex overlays or menus are needed.
4. **No chart library.** The signature charts are few and specific. A library would add bundle weight and default visual decisions that would need to be undone. The accessible data-table pattern is easier to guarantee with owned SVG.
5. **Self-hosted fonts.** Offline-safe, privacy-preserving, no layout shift from a blocking third-party request, and no dependency on Google Fonts at build time.
6. **Ink spine + paper workspace.** This is the main identity decision. A dark dashboard would be conventional; a fully warm page would lose structure. The split gives both, and reserves dark for the navigation and the one health plate.
7. **One dark content surface (the health plate).** Boldness is concentrated. The plate also establishes the reading order: condition before detail.
8. **No card grid.** Sections are separated by rules and spacing. Only genuinely elevated objects (state panels, notices, overlays) use a raised surface. This avoids the repeated-card tell.
9. **Asymmetric grids.** Column ratios follow content weight. Identical three-up rows are avoided on purpose.
10. **Sample data is isolated and labelled.** `sample-data.ts` is the only source; every page shows "Sample data". No fake mutations, no fake toasts, no simulated API calls.
11. **Honest placeholders.** Pages that are designed but not implemented say so and list what belongs there; they do not render empty widgets that look broken.
12. **URL-driven windows.** The health report's 30 / 90 / all-time state is in `searchParams`, not component state. Reports are shareable and the back button behaves.
13. **In-shell missing surface instead of `notFound()` in the prototype.** Avoids a Next 16.4.6 dev-overlay artifact. Production should return a real 404.
14. **A design-review state gallery at `/states`.** Empty, loading, error, success, and status treatments stay reviewable in one place and are built from the real components.
15. **A single route model in `lib/navigation.ts`.** The sidebar, tabs, and links use helpers instead of hand-written strings, so a route change is one edit.
16. **DTOs local to the web app for now.** The backend serializers are the contract; `packages/shared` is the eventual home. Importing Prisma types into the browser would be wrong, and duplicating the zod schemas would add bundle weight.

---

## 6. Verification performed

### Build and types

```bash
pnpm --filter @backtrack/web typecheck   # PASS
pnpm --filter @backtrack/web build       # PASS — 16.4.6 Turbopack
```

Routes produced: `/`, `/_not-found`, `/[workspace]`, `/[workspace]/repositories`, `/[workspace]/repositories/[repo]`, `/[workspace]/repositories/[repo]/health`, the repository sub-pages, workspace sections, `/states`, `/icon.svg`.

### Browser review

Screenshots captured at 1440×1000, 1024×900, and 390×844:

- workspace overview
- repository overview (full page)
- health report (90 days, 30 days, empty)
- empty workspace
- interface states
- mobile drawer (native dialog, Escape and focus trap verified)

Checks performed:

- No horizontal page scroll (`document.scrollWidth === clientWidth`) at 390px after fixes.
- Contrast ratios computed for every foreground/background pair; `ink-muted` was darkened from `#6D7684` (4.14:1) to `#5F6977` (5.02:1) as a result.
- The chart width feedback loop was found and fixed (measured SVG is absolutely positioned).
- The tablet two-column attention/flow layout was stacking too early at 1024 and was moved to `xl`.
- Vital values no longer wrap at 1024px.
- Health chart x-axis labels no longer collide at the right edge.
- The 30-day health window now hides annotations outside the window.
- The health time-series axis now starts at 40 when the data permits it, with the floor labelled.
- The 404 path no longer triggers the dev overlay artifact.

Final screenshots are in `docs/part4/screenshots/`.

---

## 7. Unresolved questions

### Product and data

1. **Health index formula.** The four signals, weights (35/30/20/15), and thresholds (60/80) are a design hypothesis built on the available metrics. They need product sign-off and validation against real repository data before they are treated as truth. The sample scores are illustrative.
2. **Is a truncated (40–100) health axis acceptable?** It makes small movements legible, but any non-zero baseline can mislead. The floor is labelled and the ruler always shows 0–100. Confirm with maintainers and data reviewers.
3. **What is "attention"?** The prototype ranks by age, blocking labels, and ownership. The exact ranking and which labels count as blocking need a deterministic backend definition.
4. **Do we need a confidence score?** "Data confidence 98%" is currently derived from coverage. It may be better expressed as completeness of each signal rather than one percentage.
5. **Contributor absence is sensitive.** The planned "quiet contributors" surface must avoid implying that stepping away is a failure. Copy needs review with maintainers.

### Design and brand

6. **The Qredible screenshot was missing.** I studied the live public landing page instead. If the screenshot contains a specific composition or detail, it should be shared before the direction is finalised.
7. **The wordmark is provisional.** The mark (a path that turns back on itself) and the Newsreader wordmark need a proper logo review; no favicon or social asset set exists beyond a simple SVG.
8. **No dark mode.** Intentionally deferred. A future theme needs deliberate surface re-mapping, not token inversion.
9. **The icon set is minimal (20 icons).** Expand as Part 5 surfaces are built; keep the 24px/1.5px rules.
10. **Density.** Metadata is 12px. Validate with real maintainers; if reading speed suffers, move metadata to 12.5–13px before changing layout.
11. **Ultra-wide empty states.** State panels are left-aligned with a 52ch measure. At very wide widths this leaves a large quiet area. Confirm whether that restraint is preferred or whether a secondary "what happens next" column should be added.

### Engineering

12. **Auth guard and sign-in screen** are not implemented. The proposed approach is a server-side session check, not middleware authorisation. The sign-in and callback screens need their own design.
13. **Pagination, filtering, and sorting** conventions are defined (URL state) but not built. Part 5 decisions: page size, saved views, and whether filters live in search params or a serialized view id.
14. **Chart interactivity.** No tooltips or zoom in Part 4. Decide whether the health report needs a crosshair and keyboard point navigation; if so, choose a minimal primitive (d3-scale or visx) rather than a full chart kit.
15. **Polling / live updates.** Sync status is static sample data. Decide between polling the sync-run endpoint, server-sent events, or manual refresh.
16. **Write actions and permissions.** Issue assignment, labels, and PR review actions need explicit role checks (owner/admin vs member) and confirmation semantics.
17. **Type sharing.** Move the web DTOs into `@backtrack/shared` once the read surface stabilises; do not let two shapes drift.
18. **The in-prototype missing state returns 200.** Production must use `notFound()` and a real 404. Re-test the Next 16 dev artifact before switching.
19. **Date, time, and locale.** The prototype hard-codes `en-GB` formatting and UTC snapshots. The product may need the workspace timezone and a locale strategy.
20. **Testing.** No Playwright or component tests are added in Part 4. Recommended next: unit tests for `format.ts` and chart scales, then visual regression for the three prototype pages and the state gallery.

---

## 8. How to run

```bash
pnpm install
pnpm --filter @backtrack/web dev
# http://localhost:3000
```

Optional environment file:

```bash
# apps/web/.env.example
NEXT_PUBLIC_API_URL="http://localhost:4000"
```

The prototype does not require the API, database, Redis, or GitHub App to run. Pages read `src/lib/sample-data.ts` and display a "Sample data" marker.

Useful routes:

- `/harbor-labs` — workspace overview
- `/harbor-labs/repositories/tideway` — repository overview
- `/harbor-labs/repositories/tideway/health` — health report
- `/harbor-labs/repositories/tideway/health?window=30d`
- `/harbor-labs/repositories/tideway/health?state=empty`
- `/open-atlas` — empty workspace
- `/states` — empty, loading, error, success gallery
- `/does-not-exist` — in-shell missing state

---

## 9. Files added or changed

New:

- `apps/web/**` (application, components, tokens, fonts, sample data, API client, auth client)
- `DESIGN.md`
- `PRODUCT.md`
- `docs/part4-design-foundation.md`
- `docs/part4/screenshots/**`
- `pnpm-lock.yaml` updated for the new workspace package

Untouched:

- All of `apps/server`, `apps/worker`, `packages/**` source
- Prisma schema and migrations
- Authentication configuration and provider settings
- `.env`, `.env.example`, root `.gitignore`
- `docker-compose.yml` and `turbo.json`

No commit and no push were performed.
