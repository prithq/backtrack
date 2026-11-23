# Backtrack — Product Context

**Backtrack is an open-source maintenance intelligence platform.**

It helps maintainers and open-source organisations understand repository health, issue and pull-request activity, contributor activity, maintenance backlog, repository trends, and the work that requires a maintainer's attention.

## The problem

Maintainers do not lack data. GitHub already exposes issues, pull requests, reviews, commits, and timestamps. What they lack is a **reading** of that data: what is drifting, what is blocked, what is only waiting for a decision, and what can wait.

Existing dashboards tend to report activity. Backtrack is built to support a decision.

## Who it is for

| Person | What they need |
| --- | --- |
| **Solo maintainer** | A fast answer to "what needs me this week?" without reading every notification. |
| **Maintainer team** | A shared view of review load, unowned work, and response time across repositories. |
| **Open-source program office / foundation** | A portfolio view of repository health and maintenance risk without auditing every project by hand. |
| **Contributor / reviewer** | A clear queue of work that is waiting on them, and the context to act. |

Primary context: a maintainer on a laptop, between other work, with a specific repository in mind. Secondary context: a program lead reviewing several repositories. Mobile is used for checking status and reading the attention list, not for bulk triage.

## Jobs to be done

1. **Understand a repository without reading its notifications.** "Is this project healthy, and what is the evidence?"
2. **Find the work that needs a person.** "What is blocked, unowned, ageing, or waiting on a review?"
3. **See the shape of the backlog.** "Is the project keeping up, or is old work accumulating?"
4. **Understand contribution load.** "Who is doing the maintenance, and where is review concentrated?"
5. **Compare repositories in a workspace.** "Which project needs attention first?"
6. **Trust the numbers.** "Where did this score come from, and what does it not measure?"

## What success looks like

- A maintainer can answer "what needs me?" in under a minute after opening the workspace.
- A repository's health report can be read without prior knowledge of the metric definitions.
- No user mistakes a missing or partial data state for a healthy repository.
- A maintainer can explain the health index to a contributor in one sentence.
- The product does not create work. It reduces the reading required to decide.

## What Backtrack is not

- Not a code review tool. It surfaces review load; it does not replace review.
- Not a project-management suite. No sprints, boards, or roadmaps.
- Not an AI summariser today. Metrics and attention items are deterministic and derived from persisted GitHub data. AI-assisted triage, summaries, and insights are **planned**, but no AI endpoint exists in the backend and no generated commentary is presented as live.
- Not a code-quality or security scanner. The health index explicitly does not measure those.
- Not a social network for maintainers.
- Not a general-purpose GitHub client. Read and triage first; write actions must be explicit and confirmed.

## Product principles

1. **Determine, then explain.** Every score is reproducible from stored data. Every visualisation has a definition and a table.
2. **Attention is the primary output.** Activity is context; a decision is the product.
3. **Name the missing prerequisite.** Empty, paused, and partial states are part of the product, not exceptions.
4. **Do not manufacture urgency.** Amber means a person is needed; rust means something failed. Nothing else earns those colours.
5. **Respect the maintainer's time and attention.** No streaks, no scores for the sake of engagement, no notifications without a clear action.
6. **Open by default.** The product is open source; its claims, formulas, and limitations should be legible.

## Vocabulary

| Term | Meaning |
| --- | --- |
| Workspace | A Better Auth organisation that owns GitHub App installations and repositories. |
| Repository | A GitHub repository the App can read, activated for analysis by a workspace owner/admin. |
| Synchronization | The deterministic ingestion of issues, pull requests, reviews, comments, and commits. |
| Snapshot | A persisted daily metric row for a repository and window. |
| Health index | A 0–100 weighted score built from four persisted signals. |
| Needs attention | Work where a decision, an owner, or a review unblocks something else. |
| Flow | Issues opened versus closed over a period. |
| Backlog pressure | How much open work is recent or owned versus old and unowned. |
| Coverage | The share of expected source data that has been collected. |

Avoid in the primary interface: pipeline, outbox, reconciliation, worker, job, payload. These belong in technical documentation.

## Surfaces and modes

- **Operate** is the dominant mode: overview, repositories, health, issues, pull requests, contributors, settings. Precision, scanability, and predictable navigation outrank expression.
- **Read** applies to the health report and insight summaries: structure for comprehension, with a typographic reading experience worth staying in.
- **Persuade** is not part of this phase. No marketing site, pricing page, or sign-up flow is designed yet.

## Constraints

- The backend, database schema, authentication, and GitHub integration are already implemented and must not be rebuilt.
- The frontend consumes existing endpoints. It does not create backend functionality.
- Sample data used in the design prototype is isolated, labelled, and never written back.
- Accessibility is a requirement, not a finishing pass: contrast, keyboard access, reduced motion, and data-table equivalents for charts are part of "done".

## Current phase

Part 5 establishes a GitHub-familiar, light-first design system, the application shell, and the representative repository overview. The repository health report and workspace overview are migrated to the same system. Issues, pull requests, contributors, insights, settings, and sign-in are explicit, designed placeholders rather than fake functionality.

The visual direction was revised from the earlier warm-paper editorial prototype. The architecture and audit remain valid; see `docs/part5-design-direction.md` for the current proposal, `DESIGN.md` for the visual system, and `docs/part4-design-foundation.md` for the original audit.

AI-assisted triage, summaries, and repository insights are part of the product vision, not the current implementation. No AI endpoint exists in the backend. Any future AI surface must be labelled, must cite deterministic evidence, and must not replace the persisted metrics.
