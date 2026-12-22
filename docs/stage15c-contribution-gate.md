# Contribution Gate · synthetic preview

Use the [offline fixture setup](stage15b-semantic-maintenance.md) with the API, built frontend and worker on the same revision. Enable `AI_PROVIDER=fake` and `SEMANTIC_DECISIONS=on` on both backend processes. Leave hosted credentials unset. Only the active, opted-in, available and unarchived fixture repository under an active installation qualifies. A WorkspaceAI record blocks the simulator, including if consent was withdrawn. No provider fallback is allowed.

Choose the fixture project in Contributions. **Assess samples** requests up to nine fixed examples. **Refresh** reads progress. Expand a report to check its description, missing information and proposed next step. Project overview links to coverage. Today shows unreviewed judgment calls within its existing project window. Examples have no live GitHub target. The normal contribution workflow retains its existing handoff.

## Evidence and decisions

The readiness/v4 contract separates issue or pull identity from intent. It carries the source revision, profile, scoped line references, missing and partial fields, outcome, abstention, coverage and optional decision. Processing status and completion time accompany current readings.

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

The Stage 15A decision adapter asks about internal consistency and the evidence for each satisfied criterion. It supplies untrusted source data separately and permits only fixed choices or abstention. Reference selection stays deterministic. The worker reconstructs the task from the fixture. Reads validate the stored task, revision, context digest, model, choices and question definitions. A judgment may escalate uncertainty but cannot fill missing fields. Only offline rules run. No generated replies, authorship predictions, contributor ranking or automatic GitHub actions occur.

### Corrected evidence rules

The gate normalizes CRLF and CR to LF for analysis. A reference such as `body:7` counts logical lines from one, including blank lines. Raw source text and revision remain bound to the decision context digest, so equivalent newline representations can have different identities. An oversized source causes deterministic abstention and is refused at the decision boundary. The structured task is limited to 32,000 context characters and the worker also enforces its configured byte limit.

The gate recognizes explicit headings, common action verbs and short command forms. One instruction can suffice. Frequency and success claims alone cannot satisfy reproduction. Conflicting absolute statements must share the same recognized scope. Intermittence alone is not a conflict. The simulator uses criterion states and consistency, without searching titles for informal wording. It cannot independently resolve vague language.

A satisfied criterion retains up to four lines selected after excluding recognized placeholders, empty fields and unsupported claims. Partial fields can cite attempted answers. A contradiction retains the opposing statements, which may share one line. The task builder rederives the assessment from raw evidence and rejects mismatched states or references before decision validation or replay. These checks enforce the extractor's rules. They cannot prove arbitrary semantic entailment or that the claims are true.

## Processing and review

The workspace repository endpoint ends in `/gate`. Members read with GET. Owner and admin POST commands are strictly limited to assess, profile and review. Only assess admits work. It shares the workspace lock, deduplication, transactional outbox, BullMQ analysis consumer, deadlines, usage reservations and interruption recovery with [semantic processing](stage15b-semantic-maintenance.md). A budget snapshot checks room for one request. The worker enforces actual limits per delivery. Only explicit resubmission may retire an eligible configuration refusal or prior UTC day's budget refusal with zero attempts and no ledger entry. Original rows and usage remain. Uncertain calls are excluded.

Identity binds tenant, repository, kind, number, revision, source and evidence digest, profile, representation and task versions, and fixed fake decision configuration. Bump versions when changing meaning or representation. Existing semantic pairs and reviews are joined at read time by current source identity. Missing comparisons never start work or lower readiness.

The corrected representation uses `readiness/v4`, `gate-task/v4` and `synthetic-readiness-v4`. Previously completed v1, v2 and v3 results are historical. They cannot supply a current recommendation or receive new reviews. Their records, reviews and ledger entries remain intact. Obsolete pending work cannot publish a v4 result. Matching v4 results are reused. Reassessment requires **Assess samples**. No backfill or schema change is needed.

Relationship evidence requires a compatible embedding for the exact contribution, content and revision. Both endpoints must be current. Coverage for another report cannot imply a negative result. The UI distinguishes missing or stale evidence, embeddings without comparisons, pending and completed comparisons, and reviews. A distinct result describes one selected pair only. The retrieval window is bounded. Example #8 includes a placeholder followed by a documented correction and has no semantic counterpart.

Workspace reviews append accept, disagree or dismiss with the authenticated reviewer and timestamp. The latest review on the exact successful analysis is shared. A separate history is needed because relationship reviews overwrite a pair and Stage 10 decisions refer to stored resources. Deleting a repository cascades to analyses and their reviews. Usage follows the existing ledger retention rules. Feedback never trains a model.

## Evaluation and release limits

After building, run `node packages/intelligence/test/gate-evaluation.mjs`. The development samples are separate from the 22 annotated readiness-eval/v1 cases. Each mode runs once per case. False recommendations use cases outside the target class as denominator. Reference checks verify line existence. Timings include local preparation and validation. Simulated token counts approximate transport size.

Both corrected modes matched 20/22 outcomes. Both missed the actionable informal report without headings and accepted an unclear maintenance purpose. Removing wording rules eliminated the simulator's earlier extra match on the latter example. The structural reference denominator changed from 45 to 44 because the conflicting case retains only the opposing statements.

Run `node packages/intelligence/test/gate-regression-evaluation.mjs` for the separate corrections corpus. Each mode assesses 19 reports and checks six coverage scenarios independently. Manually annotated line sets specify which lines support each satisfied criterion. All returned satisfied references must belong to the corresponding set. The evaluator also checks expected satisfaction, counts unsupported and placeholder-only criteria, and compares equivalent style and newline variants to the first member of each group. These are controlled regression cases, separate from the original held-out annotations.

The sample set is small, mostly labeled and structured. These results cannot establish provider performance, fairness or calibration. Future comparisons can replay captured Jev and structured responses against identical tasks with replayGate. Record missing evidence, disagreement, provider probabilities when supplied, usage and latency separately. Provider probabilities are estimates.

Real processing remains blocked on independent installation authorization and reliability work. Verify current installation ownership, grants, membership, repository opt-in, permissions, consent by content category, provider and credential eligibility, budget, retention and exact source revision at admission, delivery, publication and read. Fence changes, transfers and revocation. Validate with independently reviewed diverse contributions before rollout. A repository name or configured key cannot establish authorization.

## Extraction regression checks

The v4 extraction contract uses a bounded scan of logical lines. Recognition proceeds in six steps.

1. **Boundaries.** Hash headings and letter-led colon fields can include emphasis, list markers, ampersands, hyphens and parenthesized qualifiers. Unknown fields interrupt a reproduction section. Colon-space labels take priority over action verbs except for recognized literal or structured inputs. The parser protects common URI schemes, drive paths, host ports, HTTP requests and colons inside recognized instructions. This is a line grammar, not a Markdown or shell interpreter.
2. **Ownership.** Only recognized reproduction headings (Steps, Steps to reproduce, Reproduction and Repro) establish or resume procedure ownership. A populated inline observed or expected fact can precede a standalone numbered action or HTTP request. Another section cannot lend its commands to a reproduction.
3. **Actions.** The instruction view removes list markers and supported introductory phrases. It recognizes common imperative verbs, command tools, relative executables and HTTP requests. Actions such as reload and submit can stand alone.
4. **Arguments.** Operand-taking actions require a letter or number beyond missing markers such as TODO, TBD, N/A, unknown, none and unavailable, including wrapped or combined markers. Nonempty quoted punctuation can be a literal input. HTTP requests allow a root path. The check does not validate command execution or interpret arbitrary syntax.
5. **Claims.** Absolute frequency claims conflict when their normalized scope text matches or both are unqualified. Terminal punctuation is separated at whitespace or end of line so dotted versions remain intact. Different scope strings, a single missing scope or explicitly unknown environments cannot establish a conflict. These rules do not establish environment equivalence or general semantic support.
6. **Selection.** Only eligible supporting lines compete for the four references. A conflict retains opposing references. Partial fields may cite an attempted answer. Decision reconstruction repeats the same extraction against the unchanged source.

After building, run `node --test packages/intelligence/test/gate-extraction.test.mjs`. The separate gate-extraction/v1 checks combine six introductions, five list formats, two layouts and three newline encodings into 180 equivalent reports. Additional controls cover changed evidence, scope pairs, unrelated sections and forged witnesses. Each report checks both modes against expected criterion states, outcomes and source lines. These are deterministic regressions, independent of the held-out evaluation and unsuitable for estimating model accuracy.

After building, run `node --test packages/intelligence/test/gate-validation.test.mjs` for gate-validation/v1. It combines argument markers and wrappers, explicit literal targets, newline and list variants, unfamiliar field formats, re-entry, reference displacement and forged witnesses. Each case asserts both deterministic and offline-assisted evidence. These synthetic checks measure regression behavior only.
