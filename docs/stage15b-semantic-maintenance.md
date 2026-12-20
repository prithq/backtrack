# Stage 15B · reviewing possible relationships

## Try the offline workflow

Use [disposable test services](testing.md), the built web app, API and analysis worker. Use the same environment on the API and worker. Leave all hosted credentials unset. Set `AI_PROVIDER=fake` in both processes. Use a synthetic workspace with no WorkspaceAI record, an active fixture installation, and the available, unarchived, opted-in `fixture-org/fixture-repo` created by the server test helper. Give the local test account an owner or admin membership. Do not connect a real installation. The API integration tests create their own disposable fixtures.

1. Open Contributions, choose the fixture project and apply the filter. The existing deterministic scan remains separate. Choose **Analyze sample** to enqueue up to seven document embeddings. Opening the page or selecting Refresh only reads results.
2. Refresh after the worker finishes. Inspect the similar pairs. Similarity measures a geometric relationship and does not establish duplication. Select **Classify pairs** to enqueue the bounded comparisons, then refresh. Set `SEMANTIC_DECISIONS=off` on both services to exercise similarity alone.
3. Expand a group, then choose a pair to move keyboard focus to the comparison. Check the source texts, status, dates, error codes, revisions and similarity. A suggested primary is the oldest still-open issue in a directly supported duplicate group. A reopened issue is eligible. No primary is suggested when every report is closed.
4. Owners and administrators can confirm, reject or dismiss a recommendation. Workspace members can read results. The latest review is shared and can be changed in Pair evidence. Rejected and dismissed edges leave the groups. Reviewed pairs leave the actionable count. Confirmation records agreement with the displayed assessment only. Feedback never trains a model or changes GitHub.
5. Today links to actionable samples for up to four projects from its existing health context. Project details link to their own comparisons. GitHub handoffs use sample issue and pull request addresses. They are ordinary links and may not resolve.

## Scope and authorization

There is no endpoint for submitting contribution text, arbitrary URLs, provider credentials or embeddings. The only inputs are fixed versioned reports. Both admission and execution check the project scope and fixture eligibility. The fixture name is a secondary precaution. Isolation relies on the closed corpus and offline provider, never on a repository name as proof of authorization. A settings record disables the fake path, including after consent withdrawal. There is no fallback from a configured provider to the simulator.

Before real processing, independently verify the installation's ownership, current repository grant and required permissions, the member's workspace role and repository access, explicit repository opt-in, consent for the actual content categories and provider, credential validity, budget, deletion policy and exact source revisions. Recheck these at delivery, result publication and read time, including after suspension, transfer, deletion and revocation. Resolve installation authorization and production reliability blockers first. Keep contribution content isolated as untrusted data. Workspace AI settings alone cannot authorize processing.

## Durable work and data boundaries

The membership-protected GET and POST route is
`/api/v1/workspaces/:organizationId/repositories/:repositoryId/relationships`.
GET reads the current sample. GET with `?budget=1` also reports today's workspace request count, charged or reserved tokens and whether one more request of each kind would fit. **Check budget** uses this read-only snapshot. It never admits work, including after capacity returns. The worker enforces the limits again under the workspace lock.

POST accepts one of these explicit actions.

- `analyze` (**Analyze sample**) admits only missing or eligible refused embeddings.
- `classify` (**Classify pairs**) admits only missing or eligible refused decisions for candidates with current embeddings. Completing embeddings never automatically starts classification.
- `confirm`, `reject` and `dismiss` require the current recommendation ID and only change feedback.

The API rechecks the administrator role under a membership row lock. A workspace advisory lock serializes admission and settings writes. Repository and workspace IDs are always paired.

- Content identity binds workspace, repository, type, number, source revision and a SHA-256 fingerprint of deterministic JSON. The representation includes version, title, description, label, opened date and state.
- The embedding space includes the provider, requested model, operator revision, 768 dimensions, no application normalization, representation version and both default task identities. Bump the operator revision on any incompatible upstream change. A new representation needs a version change.
- Execution records retain the original configuration revision, operating mode, model metadata, attempts, deadlines and usage reservations. In the fake path configuration revision is zero. Stage 15A preview vectors can be reused after unrelated settings changes only after checking the current capability and authorization. Running or queued work is still fenced.
- Analysis rows and outbox events commit together. The worker reconstructs the request from the trusted corpus and checks the persisted identity. It uses the existing reservation, deadline, retry, recovery and conditional completion path. A budget refusal before any attempt can be explicitly re-admitted after UTC rollover with a new analysis ID. Unknown spend never triggers an automatic repeat.
- When a capability returns, refresh and use **Retry classification** or **Retry sample analysis**. These buttons issue the corresponding explicit POST. Recovery requires a completed configuration refusal, zero attempts, no result, a matching current identity, current eligibility and no usage entry for that analysis ID on any day. Every provider invocation requires an atomic claim and reservation first. Cancelled, stale, uncertain or previously reserved work cannot qualify. Budget refusals require the same evidence plus UTC rollover.
- Under the workspace lock, the transaction retires the refused row’s deduplication key and creates a replacement with a new ID and outbox event. The terminal row, original key within the retired key, and any accounting history remain available. A delayed delivery for the old ID cannot execute the replacement.
- Successful rows must match the current exact identities. A changed or missing source drops out of the comparison set. Stale or incompatible rows cannot supply evidence. Historical rows are retained until repository deletion. The additive relationship review table keys the current action by workspace, repository and recommendation. The ID distinguishes similarity from classification and binds both content and model identities. The table stores reviewer, time, source references, revisions, outcome and action. Deleting a repository cascades to analyses and reviews. The usage ledger survives deletion.

## Retrieval and interpretation

The fixture path looks up at most 32 known document keys through the existing unique Analysis index. It rejects invalid dimensions and zero norms, compares at most 496 unordered pairs with exact cosine in application memory, and keeps up to four later-numbered candidates per anchor at 0.45 or above. The global limit is 12 pairs in descending similarity, then ascending source numbers. These are fixture parameters. This directional cap can miss neighbors and does not represent complete repository coverage.

The decision task supplies the two original records as data plus source revisions and a closed choice rubric. Duplicate, related, distinct and insufficient are separate outcomes. Null answers abstain. The existing decision abstraction retains reported Jev distributions and structured responses without inventing probabilities. The interactive fixture path uses only the offline concept projection and rule adapter. No hosted adapter is enabled there. The evaluation harness accepts separate encoder and judge implementations. Tests substitute offline transport for Jev and exercise structured abstention.

Groups require the same classified edge between every pair of members. Stable number ordering makes the greedy grouping deterministic. Groups may overlap. Missing, rejected, dismissed, uncertain or distinct edges cannot bridge groups. The representative title is copied from a source. A shared label describes symptoms, requests or a maintenance theme without asserting a root cause.

## Measurements

Run `node packages/database/benchmark-semantic.mjs` with a loopback TEST_DATABASE_URL ending in _test. A temporary indexed PostgreSQL 16 table contains seeded 768-element double arrays. One warmup and 20 measured runs fetch 32 ordered rows, decode the arrays and compare all pairs. This isolates the bounded transport and scoring cost. It excludes Prisma, authorization, queueing and inference.

| Rows in table | Median ms | p95 ms |
| ---: | ---: | ---: |
| 32 | 28.7 | 40.2 |
| 256 | 23.0 | 37.5 |
| 1,024 | 22.2 | 24.8 |

The local run used two CPU cores and a one-CPU database container. These numbers justify retaining native arrays for this sample. They do not establish performance at production scale.

Run `pnpm --filter @backtrack/intelligence test` for the offline maintenance/v1 evaluation. Seven development reports exercise the workflow. Nine separate held-out reports yield 36 unordered comparisons, eight labeled duplicate or related. The baseline matches identical titles. The evaluator scores an abstention as no positive prediction, and includes ambiguous cases in the non-positive denominator. Classification accuracy and abstentions are conditional on retrieval.

| Pipeline | Retrieved relevant at 12 | Positive precision | False-positive rate |
| --- | ---: | ---: | ---: |
| Title equality | 0/8 | 0/3 | 3/28 |
| Concept vectors | 5/8 | 5/12 | 7/28 |
| Vectors and offline judge | 5/8 before classification | 4/4 | 0/28 |

The classifier abstained on five of twelve, matched eleven exact classes, and made twelve correct binary duplicate determinations. Both emitted groups agreed with their labeled edges. Three relevant pairs never reached classification and one retrieved relationship was missed. Nine embedding and twelve decision calls used 3,155 simulated token units. The corpus is small and the handwritten concept vocabulary includes fixture terms. This is a pipeline correctness exercise, not blind model validation, calibration or a cost forecast. Isolation, stale revisions, concurrent delivery and revocation are exercised separately by server tests.
