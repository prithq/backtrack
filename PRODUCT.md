# Backtrack — Product Context

**Backtrack is the maintenance operating system for growing open-source projects.**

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

Primary context: a maintainer on a laptop, between other work, with a specific repository in mind. Secondary context: a program lead reviewing several repositories. Mobile supports the same decisions, including issue selection and bulk preview.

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
- Not an AI summariser today. Metrics, attention items, and Stage 10 evidence findings are deterministic and derived from persisted GitHub data. Only explicit synthetic previews provide generated commentary. Live repository processing remains disabled.
- Not a contributor scoring or reputation system. Stage 10 findings describe context, relationships, and waiting states, not the quality or worth of a person.
- Not an automation platform. Stage 11 policy rules are declarative, bounded, and shadow-only. Backtrack does not auto-close issues, auto-merge pull requests, auto-comment, or auto-assign reviewers.
- Not a code-quality or security scanner. The health index explicitly does not measure those.
- Not a social network for maintainers.
- Not a general-purpose GitHub client. Read and triage first; write actions must be explicit and confirmed.

## Product principles

1. **Determine, then explain.** Every score is reproducible from stored data. Every visualisation has a definition and a table.
2. **Attention is the primary output.** Activity is context; a decision is the product.
3. **Name the missing prerequisite.** Empty, paused, and partial states are part of the product, not exceptions.
4. **Do not manufacture urgency.** Use amber for attention and red for failures, always paired with text. Nothing else earns those colours.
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

## Production experience

A typical visit should take less than ten minutes. Sign in or create an account, choose or create a workspace, and connect the GitHub App through Settings. An authorized member activates repositories. Synchronization and snapshot coverage determine which findings are available. A missing connection, pending sync and incomplete reading each need different guidance.

| Destination | Question | Workflow |
| --- | --- | --- |
| Today | What needs me? | Scan priority groups, filter by repository, type or severity, inspect evidence or start a focused review. Return to deferred or dismissed work. |
| Projects | Where is maintenance falling behind? | Compare projects, inspect health history and contributors, triage issues or pulls, reuse views and inspect the repository policy. |
| Contributions | Who needs a response? | Examine supported findings, waiting states, missing information and related work. Inspect evidence before giving feedback. |
| Autopilot | What would our rules recommend? | Select a project, inspect its policy, run a shadow evaluation and read the evidence and safety blocks. |
| Activity | What happened? | Follow manual actions and their outcomes, inspect eligible reversals, browse synchronized events and read notifications. |
| Settings and account | What is connected and who has access? | Manage installations, project sync, notification preferences and workspace selection. |

A ten-minute focused session keeps up to five personal tasks across refreshes. The separate loaded-item review follows the current queue filters. Skip and GitHub handoff leave the item active. Defer and dismiss are personal decisions. GitHub remains the place for discussion, code review and merges. The separate session summary reflects persisted decisions and actions.

## Constraints

- The backend, database schema, authentication, and GitHub integration are already implemented and must not be rebuilt.
- The frontend consumes existing endpoints. It does not create backend functionality.
- Sample data used in the design prototype is isolated, labelled, and never written back.
- Accessibility is a requirement, not a finishing pass: contrast, keyboard access, reduced motion, and data-table equivalents for charts are part of "done".

## Current phase

Today uses the maintenance inbox contract. It presents a bounded,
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
GitHub. This evidence layer does not use AI, contributor scores, account age, popularity,
or automatic contribution actions.

### Workspace AI intelligence

Settings lets workspace owners and administrators choose independent providers for embeddings, decisions and generation. Members have read-only access. AI starts disabled. Bring your own key (BYOK) is the primary option when enabled by the operator. Managed slots appear only when provisioned. Each operation can remain off. Saving a model records configuration without testing the connection or starting analysis.

Use synthetic credentials and examples only. Workspace consent covers synthetic processing and grants no repository access. No real issue, pull request or comment is sent to a model. Deterministic rules remain authoritative for permissions and actions. See [Stage 15A.1](docs/stage15a1-workspace-intelligence.md) for provider support, privacy and limits.

### Related contributions

[Stage 15B](docs/stage15b-semantic-maintenance.md) lets maintainers inspect possible duplicate issues, related work and repeated requests in an offline sample project. Choose the project in Contributions, analyze the sample, refresh and classify the retrieved pairs. Today and project details link to outstanding comparisons. Each comparison shows source revisions and evidence. Administrators and owners can confirm, reject or dismiss locally. Similarity alone never proves duplication. No GitHub action follows a review. Real repository processing remains unavailable.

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
success without rolling back successful work. In-app notifications support read state, dismissal and category preferences.

CI covers lint, typecheck, builds, backend unit and integration tests, frontend
unit tests, and a built-route smoke check. Database migrations remain an explicit
deployment step.

See [DESIGN.md](DESIGN.md) and the [production review](docs/product-experience-v2/README.md) for the approved interface and capability map.

## Future work

Real-repository semantic duplicate detection and intent clustering, AI assistance, clarification requests, expertise matching, contribution gates, digests, graduated execution, release preparation and specialized agents remain future directions. Any generated findings must be identified and grounded in evidence. Preserve explicit authorization and accountability for actions.

## Contribution readiness

The [Contribution Gate](docs/stage15c-contribution-gate.md) previews how maintainers can check whether a contribution has enough context for triage. Only fixed synthetic examples are eligible. Missing information can prompt a question. Conflicts need human judgment. Similarity stays separate from readiness. The gate never assesses authorship or contributor worth and cannot act on GitHub.

## Briefings and contextual drafts

[Maintenance communication](docs/stage15d-maintenance-writing.md) lets maintainers explicitly request a synthetic workspace or project briefing and inspect its supporting evidence. Contributions offers eligible sample-specific replies to edit locally and copy. No reply is sent and no repository is changed.
