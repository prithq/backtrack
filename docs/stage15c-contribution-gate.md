# Contribution Gate · synthetic preview

Use the [offline fixture setup](stage15b-semantic-maintenance.md) with the API, built frontend and worker on the same revision. Enable `AI_PROVIDER=fake` and `SEMANTIC_DECISIONS=on` on both backend processes. Leave hosted credentials unset. Only the active, opted-in, available and unarchived fixture repository under an active installation qualifies. A WorkspaceAI record blocks the simulator, including if consent was withdrawn. No provider fallback is allowed.

Choose the fixture project in Contributions. **Assess samples** requests up to nine fixed examples. **Refresh** reads progress. Expand a report to check its description, missing information and proposed next step. Project overview links to coverage. Today shows unreviewed judgment calls within its existing project window. Examples have no live GitHub target. The normal contribution workflow retains its existing handoff.

## Evidence and decisions

The readiness/v1 contract separates issue or pull identity from intent. It carries the source revision, profile, scoped line references, missing and partial fields, outcome, abstention, coverage and optional decision. Processing status and completion time accompany current readings.

| Contribution | Evidence sought |
| --- | --- |
| Bug report | Observed result, expected result and steps. Project maintainers may require environment details. |
| Feature | Problem, motivation or use case plus the desired outcome |
| Documentation | Proposed correction |
| Maintenance | Purpose and change |
| Pull request | Purpose, changes and testing details. Linked context is optional. Documentation pulls skip testing. |
| Unclear issue | Abstain and inspect the original |

Stage 10 quality classification, numbered steps and findings are shared with the existing evidence surface. The gate checks explicit sections and inline headings. Empty fields, placeholders and unsupported testing claims can be partial. Opposing always/never reproduction statements prompt judgment. Missing descriptions supplied as null, unavailable test evidence and inputs outside the bounded scan prompt abstention. The scan limits are 512 title characters, 8,000 body characters and 64 label characters. Body references start at line one. Satisfied means documented evidence was found. No confirmation of factual accuracy, CI, templates, external links, repository guidelines or diffs is implied.

The strict profile/v1 environment switch lives under Project requirements and budget in the selected project's Contributions view. Changing it excludes incompatible readings across the sample set. Returning to a compatible profile can reuse results. No policy execution or free-form instructions are accepted.

The Stage 15A decision adapter asks categorical clarity questions about the problem and supported criteria together. It supplies untrusted source data separately and permits only fixed choices or abstention. Reference selection stays deterministic. The worker reconstructs the task from the fixture. Reads validate the stored task, revision, context digest, model, choices and question definitions. A judgment may escalate uncertainty but cannot fill missing fields. Only offline rules run. No generated replies, authorship predictions, contributor ranking or automatic GitHub actions occur.

## Processing and review

The workspace repository endpoint ends in `/gate`. Members read with GET. Owner and admin POST commands are strictly limited to assess, profile and review. Only assess admits work. It shares the workspace lock, deduplication, transactional outbox, BullMQ analysis consumer, deadlines, usage reservations and interruption recovery with [semantic processing](stage15b-semantic-maintenance.md). A budget snapshot checks room for one request. The worker enforces actual limits per delivery. Only explicit resubmission may retire an eligible configuration refusal or prior UTC day's budget refusal with zero attempts and no ledger entry. Original rows and usage remain. Uncertain calls are excluded.

Identity binds tenant, repository, kind, number, revision, source and evidence digest, profile, representation and task versions, and fixed fake decision configuration. Bump versions when changing meaning or representation. Existing semantic pairs and reviews are joined at read time by current source identity. Missing comparisons never start work or lower readiness.

Workspace reviews append accept, disagree or dismiss with the authenticated reviewer and timestamp. The latest review on the exact successful analysis is shared. A separate history is needed because relationship reviews overwrite a pair and Stage 10 decisions refer to stored resources. Deleting a repository cascades to analyses and their reviews. Usage follows the existing ledger retention rules. Feedback never trains a model.

## Evaluation and release limits

After building, run `node packages/intelligence/test/gate-evaluation.mjs`. The development samples are separate from the 22 annotated readiness-eval/v1 cases. Each mode runs once per case. False recommendations use cases outside the target class as denominator. Reference checks verify line existence. Timings include local preparation and validation. Simulated token counts approximate transport size.

The deterministic baseline matched 20/22 outcomes and synthetic assistance matched 21/22. Both missed the actionable informal report without headings. The baseline also accepted an unclear maintenance purpose. The sample set is small, mostly labeled and structured. These results cannot establish provider performance, fairness or calibration. Future comparisons can replay captured Jev and structured responses against identical tasks with replayGate. Record missing evidence, disagreement, provider probabilities when supplied, usage and latency separately. Provider probabilities are estimates.

Real processing remains blocked on independent installation authorization and reliability work. Verify current installation ownership, grants, membership, repository opt-in, permissions, consent by content category, provider and credential eligibility, budget, retention and exact source revision at admission, delivery, publication and read. Fence changes, transfers and revocation. Validate with independently reviewed diverse contributions before rollout. A repository name or configured key cannot establish authorization.
