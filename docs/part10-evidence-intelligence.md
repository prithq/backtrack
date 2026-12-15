# Stage 10 — Evidence-Based Maintenance Intelligence

**Principle:** never pretend to know more than the stored evidence supports.

Stage 10 adds four capabilities to the existing minimal inbox:

- **A. Contribution quality assessment** — is the description sufficient for a decision?
- **B. Duplicate and intent detection** — which conversations may be related, and why?
- **C. Context-aware staleness** — who is waiting for whom?
- **D. Contributor and maintainer insights** — where is the operational bottleneck?

None of these is a contributor score. None mutates GitHub. All findings carry inspectable evidence and an explicit certainty class.

---

## 1. Reconnaissance

### Data available today

| Source | Stored | Used for |
| --- | --- | --- |
| `Issue` | title, body, state, labels, author, assignees, timestamps, comments count | quality, relationships, waiting state |
| `PullRequest` | draft, state, additions/deletions, requested reviewers, remote timestamps | review wait, review context |
| `IssueComment` | body, author, created/updated timestamps, soft delete | waiting state, first response |
| `PullRequestReview` | state, body, author, submitted timestamp | waiting state, review context |
| `PullRequestReviewComment` | body, author, path/line, timestamps, soft delete | available but not required for the first pass |
| `IssueAssignee` | actor, assigned timestamp | waiting context |
| `RepositoryLabel` / `IssueLabel` | names and joins | issue type and exemptions |
| `RepositoryMetricSnapshot` | pre-aggregated health inputs | existing health page; not re-used as a score here |
| `intelligence_decision` | append-only maintainer decision + evidence signature | feedback, overrides, audit |

### Data not available

- CI/check results, check runs, mergeability, review decision, or deployment status.
- GitHub author association (member/contributor/first-timer) as a field.
- A stored cross-reference/timeline table for “mentioned”, “connected”, or “closed by”.
- Repository issue/PR templates and contribution guidance.
- Code diff content (only counts are stored).
- A maintainer roster separate from Better Auth membership.
- Explicit “waiting on upstream” status.

The implementation therefore does **not**:

- infer code quality from a diff it cannot see;
- infer AI authorship;
- use account age, followers, or popularity;
- claim checks failed;
- infer maintainer identity from author association;
- invent cross-repository duplicates;
- use embeddings, a vector database, or an external model.

---

## 2. Shared analysis architecture

```
GitHub rows (already synchronized)
        ↓
bounded normalized context for one conversation / page / workspace
        ↓
pure deterministic analyzers
        ↓
findings + evidence + confidence + certainty
        ↓
inbox signals / detail drawer / overview signals
        ↓
append-only maintainer decision (optional)
```

The shared contract lives in `apps/server/src/intelligence/evidence/`:

| File | Responsibility |
| --- | --- |
| `types.ts` | DTOs and explicit confidence/certainty classes |
| `text.ts` | normalization, headings, references, code blocks, error signatures, token overlap, hashing |
| `quality.ts` | issue and PR context assessment |
| `relationships.ts` | bounded candidate ranking and evidence |
| `staleness.ts` | event-based waiting-party classification |
| `contributors.ts` | first contribution, first response, review context |
| `decisions.ts` | latest append-only decisions applied to findings |
| `signals.ts` | bounded inbox-row enrichment |
| `insights.ts` | bounded workspace observations |
| `service.ts` | authorization, bounded reads, analysis orchestration |
| `schemas.ts` | strict decision and query contracts |

### Confidence and certainty

Every finding states:

- `confidence`: **high**, **moderate**, or **low**;
- `certainty`: **observed**, **deterministic**, or **inference**.

- **Observed** means a stored fact, such as an empty description.
- **Deterministic** means a named rule applied to stored text or events.
- **Inference** means the category is plausible but the data cannot prove it.

There is no numeric probability. A similarity score is never shown as a probability of duplication.

---

## 3. Milestone A — Contribution quality assessment

### Issue assessment

The analyzer classifies the issue from labels and structure:

- security label;
- bug/defect/regression;
- enhancement/feature/improvement;
- documentation;
- question;
- unknown if no strong signal exists.

Requirements are type-aware:

| Type | Checked | Not required |
| --- | --- | --- |
| Bug | description, reproduction steps, expected behaviour, observed behaviour, environment, error/log detail | — |
| Enhancement | motivation, desired outcome | reproduction steps |
| Documentation | general description | reproduction steps |
| Question | general description | reproduction steps |
| Security | general description; security exemptions apply to staleness | reproduction steps |
| Unknown | general description only; the DTO says the type is unclassified | type-specific rules |

Findings explain:

1. what is missing or unclear;
2. why it matters;
3. the evidence (heading scan, numbered-step scan, absent code block, etc.);
4. a suggested next step.

### Pull request assessment

Findings cover:

- empty or placeholder description;
- missing change summary;
- missing motivation;
- missing testing/verification information;
- undocumented breaking change when a breaking marker is present;
- a missing linked issue when fix/resolve language is present.

The testing finding explicitly says it is a **context gap**, not proof that no tests exist. The analyzer does not see the diff or CI.

### Status categories

- **Ready for review** — no open context findings.
- **Missing context** — one or two findings that would make a decision easier.
- **Needs clarification** — a high-impact finding or three or more findings.
- **Insufficient information** — the description is empty or too thin to assess.
- **Unknown** — reserved for a case where a classification could not be made.

A draft PR retains its context findings but the summary states that readiness is the author's decision.

### Feedback

A maintainer can dismiss a finding or mark it not applicable. The decision stores the finding code, the evidence signature seen at that moment, the actor, and a note.

- The same evidence signature keeps the finding hidden.
- A material change (description, labels, or draft state) changes the signature and the finding is reconsidered.
- The DTO marks the reconsidered finding and adds a decision evidence line.
- Decisions never change GitHub and never change the contribution itself.

---

## 4. Milestone B — Duplicate and intent detection

### Candidate generation

For one conversation, the service reads at most **200** other non-deleted conversations in the **same repository**, ordered by most recently updated. No cross-repository scan and no quadratic comparison are performed.

The candidate query is a single bounded read. Results are deduplicated by candidate issue id.

### Evidence signals

The deterministic ranker can use:

- exact normalized title match;
- shared distinctive title terms;
- shared description terms;
- shared error signatures extracted from descriptions and code blocks;
- explicit `#number` or GitHub issue/PR URL references;
- shared non-generic labels;
- identical command/code excerpts.

A candidate is surfaced only when at least one strong signal exists (exact title, shared error, explicit reference, high title/body overlap, or shared reproduction detail). Weak title-only matches are not shown.

### Relationship types

- Potential duplicate.
- Same underlying bug.
- Related.
- Possible resolution (PR referencing an issue with fix/close/resolve language).
- Follow-up.

The UI never says “92% duplicate”. It shows the actual evidence, e.g. the shared error line, exact title, overlapping terms, or explicit reference.

### Maintainer decisions

- Confirm duplicate.
- Confirm related, not duplicate.
- Dismiss.
- Inspect the candidate on GitHub.

Decisions are append-only and scoped to the workspace/repository. Confirming a relationship does **not** close, link, comment on, or otherwise mutate GitHub.

A dismissed relationship stays hidden while its evidence signature is unchanged. If either conversation changes materially, it can be reconsidered.

---

## 5. Milestone C — Context-aware staleness

### Inputs

Events are built from:

- issue/PR creation;
- issue comments;
- submitted reviews;
- (review comments are stored but not required for the first waiting-state pass).

Reviews and comments provide the last actor, last response, and review state. Assignees, labels, and requested reviewers provide context. There is no inference of maintainer membership.

### States

- Waiting for maintainer.
- Waiting for contributor.
- Waiting for review.
- Blocked.
- Awaiting information.
- Potentially abandoned.
- Recently active.
- Exempt.
- Resolved.
- Unknown.

### Rules

- Closed or merged → resolved.
- Explicit maintainer override wins.
- Security, help-wanted, good-first-issue, roadmap, pinned, `no-stale`, and keep-open labels → exempt.
- `blocked`, `waiting-on-external`, `upstream`, external-dependency labels or explicit blocked/depends-on language → blocked.
- Last activity within the **7-day grace period** → recently active.
- Draft PR → waiting for contributor (the author has not marked it ready).
- Latest review `CHANGES_REQUESTED` and no author response after it → waiting for contributor.
- Latest review `APPROVED` and still open → waiting for maintainer (merge decision).
- Open PR with no submitted non-author review → waiting for review; requested reviewers are named.
- Last event by the author, or no response ever → waiting for maintainer.
- Latest non-author comment asks a question / requests information → awaiting information (moderate confidence, inference).
- Latest non-author response has no clear next step → unknown. The UI explains that maintainer membership is not stored.
- No response and no activity for 180 days → potentially abandoned, low confidence, inference.

The system never closes a conversation automatically.

### Exemptions and corrections

Maintainers can set:

- exempt;
- blocked;
- waiting for maintainer;
- waiting for contributor;
- waiting for review;
- awaiting information;
- unknown;
- computed (AUTO).

A note is optional. The override is appended to the decision log and shown with the evidence. Deferring the inbox item also defers the staleness reminder; no separate reminder scheduler was added.

---

## 6. Milestone D — Contributor and maintainer insights

### Per-conversation context

- First stored issue/PR by the author in this repository.
- Prior stored issue/PR count in this repository.
- First response from another participant, in days.
- Awaiting first response.
- Requested reviewers, review state, and first review wait for PRs.

First contribution is based on repository contribution history, not GitHub account age.

### Workspace insights

Bounded scans produce up to four observations:

- **First response** — first-time contributors with no stored response.
- **Review bottleneck** — outstanding review requests concentrated on one reviewer (at least three requests and at least 40% of outstanding requests).
- **Review wait** — ready PRs with no submitted human review beyond the review threshold.
- **Recurring missing context** — open conversations with missing-context findings after dismissed findings are removed.

Each insight has count, evidence, confidence, examples, and an operational recommendation such as “distribute review requests” or “update the template.” There are no contributor leaderboards, reputation scores, rankings, or burnout diagnoses.

---

## 7. API

All routes require a session and verify workspace membership in the service.

```text
GET  /api/v1/workspaces/:organizationId/intelligence/items/:issueId
POST /api/v1/workspaces/:organizationId/intelligence/items/:issueId/decisions
GET  /api/v1/workspaces/:organizationId/intelligence/insights?repositoryId=
```

### Item intelligence response

`maintenance-intelligence/v1`:

```json
{
  "version": "maintenance-intelligence/v1",
  "generatedAt": "ISO",
  "organizationId": "...",
  "item": { "id": "...", "kind": "issue|pull", "number": 118, "...": "..." },
  "quality": {
    "status": "ready_for_review|missing_context|needs_clarification|insufficient_information|unknown",
    "issueType": "bug|enhancement|documentation|question|security|unknown",
    "isDraft": false,
    "findings": [
      {
        "code": "missing_reproduction_steps",
        "title": "...",
        "summary": "...",
        "whyItMatters": "...",
        "suggestedAction": "...",
        "evidence": [{ "label": "...", "detail": "...", "source": "derived" }],
        "confidence": "high|moderate|low",
        "certainty": "observed|deterministic|inference",
        "status": "open|dismissed|not_applicable",
        "reconsidered": false,
        "evidenceSignature": "...",
        "canFeedback": true
      }
    ],
    "dismissedCount": 0,
    "limitations": ["..."]
  },
  "relationships": [
    {
      "key": "relationship:<candidateIssueId>",
      "type": "potential_duplicate|same_underlying_bug|related|possible_resolution|follow_up",
      "candidate": { "id": "...", "number": 121, "title": "...", "htmlUrl": "..." },
      "summary": "...",
      "evidence": ["..."],
      "confidence": "high|moderate|low",
      "certainty": "...",
      "status": "suggested|confirmed_duplicate|related|dismissed",
      "reconsidered": false
    }
  ],
  "staleness": {
    "state": "waiting_for_maintainer|waiting_for_contributor|waiting_for_review|blocked|awaiting_information|potentially_abandoned|recently_active|exempt|resolved|unknown",
    "label": "...",
    "summary": "...",
    "confidence": "...",
    "certainty": "...",
    "waitingSinceDays": 20,
    "lastEvent": { "at": "ISO", "actorLogin": "alice", "kind": "comment", "summary": "Comment" },
    "lastResponse": null,
    "exemption": null,
    "evidence": ["..."],
    "override": null,
    "canOverride": true
  },
  "contributor": { "isFirstTimeContributor": true, "priorContributions": 0, "firstResponseDays": null, "awaitingFirstResponse": true },
  "review": { "requestedReviewers": [], "reviewState": "none", "reviewsCount": 0, "firstReviewDays": null },
  "limitations": ["..."]
}
```

### Decision request

```text
POST .../intelligence/items/:issueId/decisions
Idempotency-Key: <8–128 safe characters>
Content-Type: application/json
```

```json
{
  "kind": "FINDING|RELATIONSHIP|STALENESS",
  "key": "missing_reproduction_steps | relationship:<id> | staleness",
  "relatedIssueId": "required only for RELATIONSHIP",
  "value": "DISMISSED|NOT_APPLICABLE|CONFIRMED_DUPLICATE|RELATED|EXEMPT|BLOCKED|WAITING_FOR_MAINTAINER|WAITING_FOR_CONTRIBUTOR|WAITING_FOR_REVIEW|AWAITING_INFORMATION|UNKNOWN|AUTO",
  "note": "optional, max 500",
  "evidenceSignature": "the signature returned with the finding"
}
```

- The first request returns `201`; an idempotent replay returns `200` with the same decision.
- Reusing the key for a different decision returns `409 IDEMPOTENCY_CONFLICT`.
- A relationship must point at a non-deleted conversation in the same repository.
- The server derives the relationship key from `relatedIssueId`; it does not trust a client-provided pair.
- `AUTO` on a staleness decision restores the computed classification. `AUTO` is not used for finding or relationship decisions.

### Insights response

`maintenance-insights/v1` returns up to four observations, the bounded scan counts, and limitations.

### Inbox signals

`GET /inbox` now includes at most two contextual signals per item, e.g.:

- `needs_context`
- `first_contribution`
- `waiting_for_maintainer`
- `waiting_for_contributor`
- `waiting_for_review`
- `awaiting_information`
- `blocked`

Signals are computed only for the returned page. If the bounded enrichment fails, the inbox is still returned with empty signal arrays.

---

## 8. Persistence

`intelligence_decision` is append-only:

| Column | Purpose |
| --- | --- |
| `organizationId`, `repositoryId`, `issueId` | tenant-safe subject, composite FKs |
| `relatedIssueId` | optional relationship candidate, validated in the service |
| `kind` | FINDING, RELATIONSHIP, STALENESS |
| `key` | finding code, `relationship:<id>`, or `staleness` |
| `value` | explicit decision enum |
| `note` | optional maintainer context |
| `evidenceSignature` | the evidence the maintainer saw |
| `actorUserId` | who decided |
| `idempotencyKey` | unique per workspace |
| `createdAt` | audit timestamp |

The finding text, body, comments, and reviews are **not** copied. They are re-derived from authoritative rows. This avoids a second content store and stale evidence.

The migration is additive:

- `IntelligenceDecisionKind` and `IntelligenceDecisionValue` enums;
- `intelligence_decision` table;
- idempotency and lookup indexes;
- composite issue/repository tenant foreign keys;
- no existing table or row is rewritten.

Rollback drops only the new table/enums/indexes.

---

## 9. Authorization and performance

- Every route requires a session and verifies workspace membership.
- The subject issue is loaded by `(id, organizationId)`; a foreign conversation is a 404.
- Relationship candidates must be non-deleted and in the same repository.
- Decisions are workspace/resource-scoped and visible to workspace members; other workspaces cannot read or write them.
- Idempotency is per workspace.
- A decision is an observation, not a GitHub mutation; the existing action infrastructure remains the only write path.

Bounds:

| Operation | Bound |
| --- | --- |
| Item relationship candidates | 200 recent same-repository conversations |
| Item comment history | 100 |
| Item review history | all reviews for one PR (normally small) |
| Insights open issues | 250 |
| Insights open PRs | 200 |
| First-response samples | 1,000 comments + 1,000 reviews |
| Inbox page comment samples | 500 earliest + 500 latest |
| Inbox page reviews | 500 |
| Inbox enrichment | returned page only; best effort |

No new queue, microservice, Redis deployment, or database was introduced. Analysis is synchronous and bounded; it never blocks the base inbox if enrichment fails.

---

## 10. UI integration

- Inbox rows remain compact. At most two plain-text signals are appended; no badges were added.
- The existing detail drawer gains an **Evidence reading** section:
  - assessment status and type;
  - findings with why/how/next step/evidence/confidence;
  - dismiss and not-applicable controls;
  - relationships with confirm/related/dismiss controls;
  - waiting context with defer and classification controls;
  - contributor and review context;
  - analysis limits and version.
- The existing Overview page gains a quiet **Maintenance signals** list with up to four evidence-backed observations. It is not a dashboard.
- No new navigation items, no new colours, no emoji icons, no contributor leaderboard, and no reputation surface.
- The detail drawer remains a non-modal panel with focus management; action confirmation remains a native modal dialog.

---

## 11. Tests

New tests:

- `apps/server/test/intelligence-evidence.test.ts` — quality rules, type-aware requirements, dismissal/reconsideration, relationship evidence/type/bounds/deduplication, waiting-party states, exemptions, grace, overrides, unknown, resolved.
- `apps/server/test/intelligence-evidence-api.test.ts` — mixed issue/PR evidence, authorization, tenant isolation, finding decisions, idempotency conflicts, reconsideration after edits, relationship confirmation, staleness overrides/reset, inbox signals, bounded insights, no maintenance-action writes.
- `apps/web/src/lib/inbox-view.test.ts` — contextual row signals remain plain text.

Existing suites remain green.

Actual results on 15 Dec 2026:

- Backend: **286 tests pass** against disposable PostgreSQL 16 + Redis.
- Web: **18 tests pass**.
- Lint, typecheck, production build: pass.
- Migration chain: applied to a disposable PostgreSQL database, `prisma migrate status` up to date.
- Browser verification with Playwright at 1440×1000 and 390×844:
  - inbox signals, detail evidence, finding dismissal, staleness override, relationship evidence, overview signals
  - no horizontal overflow, console errors, page errors, or failed requests.

---

## 12. Limitations and deferred work

- No AI, LLM, embeddings, vector database, or external analysis service. Deterministic text and event rules are used.
- No code-diff review, CI check, mergeability, or security-scanner ingestion.
- No author-association field; maintainer identity is not inferred.
- No cross-repository duplicate detection. Candidates are same-repository and bounded to 200 recent conversations.
- No automatic closing, commenting, linking, or rejection. Decisions never mutate GitHub.
- No contributor score, reputation, leaderboard, or burnout diagnosis.
- Waiting-party classification is event-based. A workspace without complete comment/review synchronization may see `unknown` rather than a guess.
- Review bottleneck detection is concentration-based, not an assessment of an individual.
- Insights are bounded; the response reports truncation instead of estimating counts beyond the scan.
- Dismissed findings/relationships are retained in the append-only decision log; there is no bulk decision-management screen in this stage.
- Finding text rules are heuristics. Moderate and low-confidence findings can be wrong and are explicitly dismissible.
