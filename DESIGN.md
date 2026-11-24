# Backtrack — Design System

**Status:** Part 5 visual direction. This document supersedes the warm-paper / editorial direction recorded in the earlier Part 4 prototype. The application architecture, routes, API seams, and component boundaries from Part 4 are retained; the visual layer and shell are new.

The implementation pass of 23 Nov 2026 keeps this visual system and wires it to
the authenticated API. Sign-in, workspace onboarding, real repository data,
issues, pull requests, contributors, insights, and settings now exist. The
"implemented today / planned" notes below describe the Part 5 baseline; see
[`docs/FRONTEND_IMPLEMENTATION_AUDIT.md`](./docs/FRONTEND_IMPLEMENTATION_AUDIT.md)
for the current status and remaining limitations.

---

## 0. What Backtrack is

Backtrack is an open-source maintenance intelligence platform. It turns persisted GitHub activity into a small number of decisions a maintainer can act on: what is drifting, what is blocked, what is waiting on a review, and what can wait.

The interface has one primary output: **needs attention**. Activity charts, backlog shape, contributor load, and health signals are evidence for that output, not decoration.

### Implemented today

- Better Auth workspace/organisation model, GitHub App installation, repository activation.
- Repository, issue, pull request, contributor, activity, and metric snapshot read endpoints.
- Synchronization triggers and sync-run history.
- A Next.js 16 App Router frontend with routes, API clients, auth client, and server-rendered data.
- Sign-in, workspace onboarding, the authenticated shell, repository and workspace overviews, health, issues, pull requests, contributors, insights, and settings.
- Server-owned deterministic health and attention read models with explicit evidence, confidence, warnings, and structured reasons.
- URL-driven filters and pagination on issue and pull-request lists.
- Installation reconciliation reporting and a safe apply route.
- Confirmed, idempotent, audited triage actions for issue close/reopen,
  assign/unassign, label add/remove, and pull-request close/reopen.
- Capability gating when the GitHub App lacks `issues: write`.
- Saved personal/shared triage views with filters, sorting, selected
  repositories, defaults, duplication, and a management page.
- Workspace action history with filters, pagination, detail, and linked undo.
- A refresh-safe action watcher in the top bar with terminal-state cleanup.
- Bulk issue triage with per-target preview, partial success, and independent
  validation.

### Action interface rules

- Destructive operations never execute from a single click. The Triage menu,
  selection, expected-result panel, and explicit Confirm action are separate
  steps.
- Disabled actions print the missing permission or state reason.
- Success, failure, pending, and running are text plus colour.
- Undo is shown only when the server says the action succeeded, is reversible,
  and has no pending reversal.
- Review actions (approve / request changes) are not offered; they need broader
  permissions and have no reliable automatic reversal.
- Saved views are visible as chips above issue/PR tables; the current URL remains
  the filter source of truth. Personal and shared views are labelled, not hidden
  behind colour.
- Bulk actions use a two-step preview/confirm flow. Eligible, skipped, and
  failed targets are reported separately; successful work is never silently
  rolled back.
- The action watcher is a quiet top-bar control, not a toast storm. Terminal
  actions stop polling and leave the tracker.

### Planned, not implemented

- Action completion notifications / SSE.
- Review actions and bulk retry.
- Notifications transport.
- AI-assisted triage, summaries, and repository insights. **No AI endpoint exists in the backend.**
- A dedicated `90d`/`all` metric snapshot feed (the current feed writes `30d` rows).

The product should never make a planned capability look live. There is no AI or notification contract in this phase.

---

## 1. Design references and what was extracted

| Reference | Useful principle | Rejected |
| --- | --- | --- |
| **treg.to** | Dense comparison tables, monospace identifiers, direct labels, no ceremony around data. | The marketing hero and catalogue density. |
| **openside.pro** | Calm section rhythm and a single strong product artefact per section. | Large landing-page typography and sponsor blocks. |
| **dusk.bot** | Conversational microcopy, compact cards, small details that feel authored. | Playful artwork and the feature carousel. |
| **gyotaku.app** | Honest measurement, visible method, utilitarian tables, restrained colour. | The artwork-as-background device and launch-page pacing. |

The resulting direction is **GitHub-familiar without copying GitHub**: a light application surface, neutral chrome, one functional blue, semantic state colours, system sans typography, and dense but readable data presentation. The identity comes from the **attention-first hierarchy**, the **segmented health ruler**, the **backtrack wordmark**, and the discipline of the layout — not from a decorative theme.

---

## 2. Product design principles

1. **State first, action second.** Every page opens with the current condition and its evidence, then names the next action.
2. **Attention is the product.** The attention ledger is the primary surface. Charts explain it; they do not compete with it.
3. **Name the missing prerequisite.** Empty, paused, partial, and unauthenticated states are designed, not treated as errors.
4. **Use colour for meaning.** Blue is action and focus. Green is healthy or successful. Amber is work that needs a person. Red is failure. Purple is review load or a planned intelligence surface. Nothing else earns those colours.
5. **Numbers are evidence.** Every number has a label, a unit, and, where possible, a table equivalent. No invented growth charts.
6. **Compact, not cramped.** 14px body, 13px UI, 12px metadata, 1px rules, 6px controls, 8px panels. Density is a feature; illegibility is not.
7. **Familiar mechanics, authored details.** Native links, tabs, details/summary, and dialogs. The distinctiveness is in hierarchy, typography, and the health ruler, not in novel navigation.
8. **Open by default.** The method behind the health index and the limits of each state are legible in the interface.

### Reading order

```
Where am I?        breadcrumb + workspace + repository context
What is this?      title + one-sentence description + metadata
How is it?         vitals + health summary
What needs me?     attention ledger
Why?               flow, backlog, contributors
What changed?      sync state and annotations
```

---

## 3. Colour tokens

### Surfaces and text

| Token | Value | Role |
| --- | --- | --- |
| `paper` | `#FFFFFF` | Default application surface. |
| `paper-sunk` | `#F6F8FA` | Sidebar, table hover, quiet fills. |
| `paper-inset` | `#EAEEF2` | Active navigation, tracks, skeletons. |
| `rule` | `#D1D9E0` | Default 1px hairline. |
| `rule-soft` | `#E6EAEF` | Secondary row rules. |
| `rule-strong` | `#AFB8C1` | Control boundaries and hover borders. |
| `ink` | `#1F2328` | Primary text. |
| `ink-soft` | `#424A53` | Body and secondary text. |
| `ink-muted` | `#656D76` | Metadata, labels, captions. |
| `ink-faint` | `#8C959F` | Dots and non-text marks only. |
| `ink-invert` | `#FFFFFF` | Text on ink/blue fills. |

### Functional colour

| Token | Value | Role |
| --- | --- | --- |
| `blue` | `#0969DA` | Primary action, links, focus, active tab. |
| `blue-deep` | `#0757BA` | Primary hover/pressed. |
| `blue-soft` | `#DDF4FF` | Informational tint. |
| `green` | `#1F883D` | Healthy state, success, resolved work. |
| `green-deep` | `#1A7F37` | Green text on soft green. |
| `green-soft` | `#DAFBE1` | Success tint. |
| `amber` | `#9A6700` | Work that needs a maintainer decision. |
| `amber-soft` | `#FFF8C5` | Attention tint. |
| `rust` | `#CF222E` | Failure and destructive action only. |
| `rust-soft` | `#FFEBE9` | Failure tint. |
| `purple` | `#8250DF` | Review load and planned intelligence surfaces. |
| `purple-soft` | `#FBEFFF` | Purple tint. |

### Contrast (computed)

| Pair | Ratio | Result |
| --- | --- | --- |
| ink on white | 15.80:1 | AAA |
| ink-soft on white | 8.99:1 | AAA |
| ink-muted on white | 5.25:1 | AA |
| blue on white | 5.19:1 | AA |
| green on white | 4.52:1 | AA |
| amber on white | 4.87:1 | AA |
| rust on white | 5.36:1 | AA |
| purple on white | 5.05:1 | AA |
| white on blue | 5.19:1 | AA |
| white on rust | 5.36:1 | AA |
| green-deep on green-soft | 4.56:1 | AA |
| amber on amber-soft | 4.52:1 | AA |
| blue-deep on blue-soft | 5.99:1 | AA |
| purple on purple-soft | 4.54:1 | AA |

`ink-faint` is never used for normal text. Status is always text plus a dot or badge; colour is never the only carrier.

### Why these decisions

- **White, not warm paper.** The product is an operational tool used alongside GitHub. A neutral white canvas and a `#F6F8FA` rail are immediately legible and let functional colour carry meaning.
- **Blue is the only action colour.** Green is reserved for health and success. If green were also the primary button colour, a healthy repository and a safe action would compete.
- **Amber and rust are fixed.** Amber means a maintainer decision is needed. Rust means something failed. Neither is used for general emphasis.
- **Purple is review/intelligence.** It marks review load and planned AI-assisted surfaces. It is not decoration.
- **No gradients, no glass, no resting shadows.** Depth comes from 1px rules, surface changes, and spacing.

---

## 4. Typography

### Families

| Role | Family | Notes |
| --- | --- | --- |
| Interface and headings | System sans: `ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif` | Familiar, fast, no network request, consistent with developer tools. |
| Identifiers | System mono: `ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace` | Repository handles, issue numbers, branches, SHAs. Not decorative. |

No serif display face is used. The previous Newsreader/Instrument Sans direction is retired for this phase.

### Scale

| Role | Size / line height | Weight | Usage |
| --- | --- | --- | --- |
| Display | 44–52px / 0.9 | 600 | Health score only, used once per page |
| H1 | 24px mobile → 28px desktop / 1.15 | 600 | Page title |
| H2 | 15px / 1.3 | 600 | Section heading |
| Panel title | 16px / 1.35 | 600 | Empty/error state title |
| Body | 14px / 1.5 | 400 | Default body |
| UI | 13px / 1.5 | 400–500 | Rows, controls, navigation |
| Metadata | 12px / 1.5 | 400–500 | Labels, captions, axis text |
| Identifier | 12px / 1.4 | 400 | `harbor-labs/tideway`, `#4821` |

Rules:

- One family per element. No mixing of display and interface families inside a sentence.
- Sentence case everywhere. No all-caps eyebrow labels.
- Numbers that can be compared use `font-variant-numeric: tabular-nums`.
- Body copy is 14px minimum. Metadata is 12px minimum. Chart axis text may be 10.5–11px inside SVG where 12px would collide; the HTML equivalent remains 12px.
- Long paragraphs max at ~72ch; descriptions inside panels max at ~58ch.
- The health score is the only display-scale number. Everything else uses the UI scale.

---

## 5. Spacing and layout

### Spacing scale

A 4px base with a limited set:

```
4, 8, 12, 16, 20, 24, 32, 40, 48, 56, 64, 80
```

| Context | Space |
| --- | --- |
| Inside a control | 6–10px |
| Inside a table row | 10–14px vertical |
| Between a heading and its rule | 8–12px |
| Between a section heading and content | 16–20px |
| Between modules | 32–40px |
| Between major page bands | 40–56px |
| Page top / bottom | 24–32px / 80–96px |

Spacing is the primary separator. Borders are secondary. A new card is added only when the content is a distinct object, not to create separation.

### Application shell

```
┌──────────────────────┬──────────────────────────────────────────────┐
│  Backtrack           │  top bar · 56px · context / sample / account │
│  workspace switcher  ├──────────────────────────────────────────────┤
│                      │                                              │
│  Workspace           │  content · max 1280px · 16/24/32px gutters   │
│  Overview            │                                              │
│  Repositories        │  page header + tabs                          │
│  Issues              │  vitals + health summary                     │
│  Pull requests       │  attention ledger + evidence                 │
│  Contributors        │                                              │
│                      │                                              │
│  Current repository  │                                              │
│                      │                                              │
│  Settings            │                                              │
│  sample data status  │                                              │
└──────────────────────┴──────────────────────────────────────────────┘
```

- **Desktop ≥1024px:** 264px light rail, 56px sticky top bar, content max 1280px.
- **Tablet 640–1023px:** rail becomes a native `<dialog>` drawer. Content gutters 24px.
- **Mobile <640px:** 16px gutters, stacked modules, 44px primary controls, horizontally scrollable repository tabs.
- The rail is `#F6F8FA` with a 1px right rule. It is not dark. The page surface is white.
- The top bar is solid white with a 1px bottom rule. No blur, no translucency.

### Composition rules

- One strong horizontal composition per page (the health summary on repository pages, the portfolio strip on the workspace page), then asymmetric evidence pairs.
- Avoid identical three-up card rows. Column ratios follow content weight.
- Tables and ledgers span the reading width and rely on hairlines.
- The main column is left-aligned. Only standalone 404 and empty-state content may be centred.
- No horizontal page scroll at any width.

---

## 6. Borders, radii, shadows

- **Hairlines:** 1px `rule` on white, `rule-soft` for inner row separators, `rule-strong` for control edges.
- **Radii:** 4px for small marks, 6px for buttons/inputs/tags-with-square-edges, 8px for panels and cards, 12px for dialogs, pill only for status chips and avatars. Tables and chart frames are square.
- **No resting shadows.** `--shadow-overlay` is used only for the workspace switcher, notification popover, account menu, and future dialogs.
- Focus is a 2px blue outline with 2px offset. Focus is never removed.
- Double borders, inset shadows, and decorative outlined insets are forbidden.

---

## 7. Iconography

- Custom 24×24 stroke set in `apps/web/src/components/icons.tsx`, 1.5px stroke, round caps and joins, `currentColor`.
- 16px in navigation, 12–15px inline. Never below 12px.
- Icons support text; they do not replace it. Icon-only controls (mobile menu, dialog close, notifications, account) have explicit accessible names.
- No emoji, no filled decorative icons, no brand logos as interface icons.
- Status is a dot plus text, or a labelled badge.
- The wordmark is a drawn path: a line that turns back on itself, with a blue node at the origin.

---

## 8. Motion

| Moment | Behaviour | Duration / easing |
| --- | --- | --- |
| Page entrance | Header and primary panel rise 6px and fade once | 360–420ms, `cubic-bezier(0.22, 1, 0.36, 1)` |
| Chart line | Single stroke draw on first paint | 900ms, `cubic-bezier(0.33, 1, 0.68, 1)`, 120ms delay |
| Chart points / area | Fade in after the line | 300–500ms |
| Navigation / hover | Background and colour change | 120–150ms |
| Row hover | Blue 2px marker scales in; background changes | 140ms |
| Skeleton | Quiet opacity pulse, no moving gradient | 1.6s infinite |
| Overlay | Native `<details>` or `<dialog>` behaviour | No custom scale or bounce |

Rules:

- One orchestrated entrance per page. No scroll reveals, no staggered card animations, no hover lift.
- Do not animate width, height, or layout.
- `prefers-reduced-motion: reduce` removes chart drawing and collapses entrances to the final state.
- No parallax, autoplay carousels, or decorative loops. The live sync dot is the only repeating element.

---

## 9. Responsive behaviour

| Name | Width | Behaviour |
| --- | --- | --- |
| Mobile | `<640px` | 16px gutters; drawer navigation; single-column modules; 44px primary controls; tabs scroll horizontally; tables get contained horizontal scroll with keyboard access |
| Small tablet | `640–1023px` | 24px gutters; 2-up vitals; drawer navigation |
| Desktop | `1024–1279px` | Persistent 264px rail; 4-up vitals; evidence columns stack until `xl` |
| Wide | `≥1280px` | Full asymmetric evidence grids; sparklines and inline chart labels return |

- Tailwind `sm` (640), `lg` (1024), and `xl` (1280) only. No custom breakpoint soup.
- Charts measure their container with `ResizeObserver` and render at real pixel dimensions. The SVG is absolutely positioned inside a measured box to avoid layout feedback.
- Tested at 390×844, 1024×900, and 1440×1000.

---

## 10. Accessibility requirements

1. **Contrast:** normal text ≥4.5:1, large text ≥3:1, control boundaries ≥3:1. Verified pairs are in §3.
2. **Focus:** 2px blue outline with 2px offset on every interactive element. Skip link is the first tab stop.
3. **Keyboard:** navigation, tabs, disclosures, dialogs, and table scroll containers are reachable in DOM order. The mobile drawer uses native `<dialog>` for focus trapping and Escape.
4. **Landmarks and headings:** one `<h1>` per page; sections use `<section aria-labelledby>` with `<h2>`; navigation has `aria-label`; current page uses `aria-current`.
5. **Data visualisation:** every chart has a text description and an adjacent expandable table of the same data. Series differ by line style as well as hue.
6. **Status:** text plus shape. `role="alert"` for attention/error, `role="status"` for success/info.
7. **Touch:** primary controls are 44px tall on mobile. Row links exceed 44px.
8. **Motion:** `prefers-reduced-motion` respected globally and in charts.
9. **Content:** errors state what failed and what did not change. Empty states name the prerequisite. Buttons use the result verb.
10. **Zoom:** no fixed heights on text containers; layout survives 200% text zoom.

---

## 11. Component rules

### Shell

| Region | Rule |
| --- | --- |
| Workspace switcher | Light bordered control in the rail. Shows workspace name, repository count, current marker. Switching is a real route change. |
| Primary navigation | Grouped: Workspace, Triage, Intelligence. 32px rows on desktop, 44px on mobile. Active state is `paper-inset` plus a 2px blue bar and blue icon. |
| Repository context | A compact card in the rail when inside a repository: name, full name, health score, health report link, switch link. |
| Top bar | 56px. Workspace context, sample-data badge, notifications popover, account menu. |
| Breadcrumbs | Page header, 12px, `/` separators. Repository pages add the repository and section. |
| Account | Avatar + name in the top bar, menu with workspace settings and design review. Prototype session is stated. |
| Notifications | Designed popover with one sample attention notification; states that live notifications are not connected. |

### Buttons

- Height 32px desktop, 40px mobile (primary), 28px compact.
- 6px radius. 1px border. 13px medium. Sentence case.
- **Primary:** blue fill, white text. One per view.
- **Secondary:** white fill, `rule` border, ink text. Hover `paper-sunk`.
- **Ghost:** text only, used for dense actions.
- **Danger:** rust fill, used only for destructive actions.
- **Disabled:** 50% opacity, no pointer events. Never hide a disabled action without explanation.
- Icons appear only when they add meaning (sync, external, lock).

### Inputs and dropdowns

- 32px height, 6px radius, 1px `rule` border, white fill.
- Hover `rule-strong`; focus blue border with a soft blue ring.
- Placeholder uses `ink-muted`, not a lighter grey.
- Dropdowns use native `<details>` for the prototype. Panels are white, 8px radius, 1px rule, `--shadow-overlay`, and 4px inner padding.
- Menus close on route change or by toggling the summary. A future command palette should use a native dialog.

### Tabs

- 40px tall, 13px. Inactive `ink-muted`; hover `ink`.
- Active: `ink` text, 2px blue underline, `aria-current="page"`.
- Horizontal scroll on mobile, clipped at the viewport edge to signal more tabs.

### Badges and status

- 12px medium, pill radius, 1px tinted border, tinted background only for semantic states.
- Status is 6px dot + text. `pulse` appears only for live sync state, never for attention.
- Severity is written: "Act now", "This week", "Watch". Colour reinforces, never replaces.
- Health labels: "Healthy", "Steady", "Strained", "At risk".

### Tables and ledgers

- Header row 12px `ink-muted`, bottom rule.
- Rows separated by a single bottom rule; last row has none. No zebra stripes.
- Names left-aligned; numbers right-aligned and tabular.
- Row links have a 44px+ hit area, hover `paper-sunk`, and a 2px blue marker at the left edge.
- On mobile, secondary columns collapse into a meta line instead of shrinking.
- Every table has a caption (visible or `sr-only`). Wide tables live in `overflow-x-auto` with `tabIndex={0}` and an accessible label.

### Cards and panels

- Panels are white, 1px `rule`, 8px radius, no shadow.
- The panel is used for the vitals strip, health summary, health report, state panels, and notices.
- Section headings are not cards. They sit on a hairline.
- The one dark surface in the system is the avatar circle and the wordmark mark; there is no dark content plate in this direction.

### Dialogs and popovers

- Native `<dialog>` for the mobile drawer. Native `<details>` for menus and notifications.
- Overlay surface: white, 8px radius, 1px rule, `--shadow-overlay`.
- Popovers are right-aligned and must fit within the mobile viewport.
- No custom focus trap for native dialogs.

### Charts

- **Anatomy:** optional legend → plot → axis → direct label at the last point → caption → data table disclosure.
- **Colour:** blue for the primary series, green for resolved/closed work, amber for attention, rust only for failure.
- **Line styles:** solid vs dashed; never colour alone.
- **Grid:** horizontal only, 0.75px, axis floor labelled. No vertical grid except annotations.
- **Scale honesty:** the health time series uses a 40–100 axis only when every value clears 45; the floor is printed.
- **No 3D, gradients, rounded bar caps, shadows, or donut charts.**
- **Every chart has a table.** The table is the accessible equivalent, not a debug view.
- Sparklines are `aria-hidden`; the value and change are the accessible content.

### Health ruler

- A scalar ruler, not a radial gauge.
- Four state zones: At risk 0–40, Strained 40–60, Steady 60–80, Healthy 80–100.
- Marker is a 2px ink line with a diamond. Zone labels are 11px and printed on desktop.
- The ruler always shows the full 0–100 range in the health report; the marker shows the position.
- The health summary states that the index is deterministic and names the weighting.

### States

| State | Treatment |
| --- | --- |
| Empty | White panel, small icon in a neutral square, a plain explanation of the missing prerequisite, one primary action, and a details column. |
| Loading | Layout-preserving skeletons in `paper-inset` with a slow opacity pulse. |
| Error | Rust border/mark, a statement of what failed and what did not change, retry beside the message, reference id in the details column. |
| Success | Quiet green notice, one sentence. No confetti, no modal. |
| Paused / unavailable | Amber or neutral status plus an explicit next step. History is not deleted; this is stated. |

### Copy

- Labels name the thing ("Open issues"), not the formula.
- Descriptions explain the decision, not the implementation.
- Every number has a unit or a clear noun.
- No "learn more", "click here", or "submit".
- Dates: "16 Nov 2026" for snapshots; relative time for sync status.
- Avoid internal words in primary UI: pipeline, outbox, reconciliation, worker, job, payload.

---

## 12. Implementation map

| Concern | Location |
| --- | --- |
| Tokens, base styles, motion | `apps/web/src/app/globals.css` |
| Shell | `apps/web/src/components/shell/` |
| Primitives | `apps/web/src/components/ui/` |
| Icons | `apps/web/src/components/icons.tsx` |
| Charts | `apps/web/src/components/charts/` |
| Health summary / ruler | `apps/web/src/components/health/` |
| Repository components | `apps/web/src/components/repository/` |
| Sample data (isolated) | `apps/web/src/lib/sample-data.ts` |
| Route model | `apps/web/src/lib/navigation.ts` |
| API client | `apps/web/src/lib/api/` |
| Design proposal / audit | `docs/part5-design-direction.md` |

---

## 13. Open questions

1. **Health index formula.** The four signals and weights (35/30/20/15) are now a server-owned `maintenance-index/v1` contract with unit and integration tests. They still need product validation against real repository data before being treated as an external truth.
2. **AI surfaces.** AI-assisted triage, summaries, and insights are planned. The backend has no AI endpoint, so no AI surface is implemented. A future design must distinguish generated text from deterministic metrics and must cite the source records.
3. **Attention ranking.** The rules and deterministic ordering are defined and tested in `apps/server/src/intelligence/attention.ts`; threshold validation with maintainers is still useful.
4. **Notifications.** The popover is a designed prototype. Decide between polling, SSE, and digest email before wiring it.
5. **Data confidence.** "98%" is currently sample coverage. It may be better expressed per signal rather than as one percentage.
6. **Health axis truncation.** The report uses a 40–100 axis when values clear 45. The floor is labelled; confirm with maintainers and data reviewers.
7. **Dark mode.** Deferred. A future theme should re-map surfaces deliberately, not invert tokens.
8. **Mobile table strategy.** The signal table scrolls horizontally on mobile. Validate whether a stacked definition list is faster for maintainers.
9. **Auth and sign-in.** Sign-in, onboarding, and the server-side guard are implemented. Cross-origin cookie policy for production still needs an explicit deployment decision.
10. **Density validation.** Metadata is 12px and UI text is 13px. Validate reading speed with maintainers; move metadata to 12.5–13px before changing layout.
