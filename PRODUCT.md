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
- Not an AI summariser today. Metrics, attention items, and Stage 10 evidence findings are deterministic and derived from persisted GitHub data. AI-assisted triage, summaries, and insights remain **planned**, but no AI endpoint exists in the backend and no generated commentary is presented as live.
- Not a contributor scoring or reputation system. Stage 10 findings describe context, relationships, and waiting states, not the quality or worth of a person.
- Not an automation platform. Stage 11 policy rules are declarative, bounded, and shadow-only. Backtrack does not auto-close issues, auto-merge pull requests, auto-comment, or auto-assign reviewers.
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

- **Operate** is the dominant mode: the maintenance inbox, workspace overview, repositories, activity, and settings. Precision, scanability, and predictable navigation outrank expression.
- **Read** applies to the inbox detail drawer and the health report: structure for comprehension, with a typographic reading experience worth staying in.
- **Persuade** is not part of this phase. No marketing site, pricing page, or sign-up flow is designed yet.
- Backtrack is not a GitHub client. Repository issues, pull requests, reviews, contributors, and labels are evidence for the inbox, not screens to reproduce in full.

## Constraints

- The backend, database schema, authentication, and GitHub integration are already implemented and must not be rebuilt.
- The frontend consumes existing endpoints. It does not create backend functionality.
- Sample data used in the design prototype is isolated, labelled, and never written back.
- Accessibility is a requirement, not a finishing pass: contrast, keyboard access, reduced motion, and data-table equivalents for charts are part of "done".

## Current phase

The maintenance inbox is the primary product experience. It presents a bounded,
deterministically ordered reading of open conversations, one factual reason per
item, and one next step. A maintainer can inspect evidence progressively, act
through the existing confirmed/audited GitHub action flow, or defer and dismiss
the item personally without changing GitHub. A refresh-safe maintenance session
reports reviewed work, successful actions, deferrals, dismissals, and remaining
items; queued or failed writes are never counted as completed.

The frontend is wired to the authenticated API, and the backend owns the
deterministic maintenance index and attention ledger. Health responses include
formula metadata, components, evidence, history, confidence, and explicit
warnings for missing, stale, paused, and empty states. Attention responses
include structured reasons, severity, matched rules, and deterministic ordering.
The inbox reuses this reading rather than building a second intelligence engine.

Stage 10 adds an evidence layer for contribution context, bounded relationship
suggestions, context-aware waiting states, and operational contributor/review
insights. Every finding shows its evidence and distinguishes observed facts,
deterministic rule results, and inferences. Maintainers can dismiss, confirm, or
correct a finding; decisions are append-only, tenant-scoped, and never mutate
GitHub. The system does not use AI, contributor scores, account age, popularity,
or automatic contribution actions.

Stage 11 adds repository policy-as-code and a safety layer. `.backtrack.yml`
declares shadow-mode rules over the existing intelligence findings. Four trust
levels are modeled, but Stage 11 caps every action at `suggest` and never writes
to GitHub. Policy revisions are immutable; evaluations record the exact revision,
evidence references, simulated recommendation, blocked safety reasons, and
`executed = false`. Hard safety invariants cannot be overridden by YAML. Policy
sync requires the GitHub App to have Contents: Read; without it the last policy
is inspectable but not refreshable and evaluation fails closed.

Installation reconciliation has a read-only report and a safe apply route.
Repository metadata is never deleted; repositories that disappear from GitHub
are deactivated and marked unavailable while their history is kept.

Maintainers can perform a deliberately narrow set of GitHub writes: close and
reopen issues, assign and unassign contributors, add and remove labels, and
close or reopen pull requests. Every action is confirmed, idempotent, rate
limited, audited, and executed by the worker through the outbox. Actions are
capability-gated on the GitHub App's `issues: write` permission, and undo is
offered only for actions with a safe, explicit reversal.

Saved views make recurring triage configurations reusable across sessions and
workspace members. Workspace action history exposes the existing audit ledger in
one place. Bulk issue actions preview per-target eligibility and support partial
success without rolling back successful work. Review actions, merges, comments,
and notifications remain unimplemented.

CI covers lint, typecheck, builds, backend unit and integration tests, frontend
unit tests, and a built-route smoke check. Database migrations remain an explicit
deployment step.

The visual direction and information architecture remain those of Part 5. See
`docs/part5-design-direction.md`, `DESIGN.md`, and
`docs/part6-backend-intelligence.md`.

AI-assisted triage, summaries, and repository insights are part of the product
vision, not the current implementation. No AI endpoint exists in the backend.
Notifications and write actions also have no contract yet. Any future AI surface
must be labelled, must cite deterministic evidence, and must not replace the
persisted metrics.
