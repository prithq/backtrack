# Maintenance briefings and draft replies

This is an offline preview. Set `AI_PROVIDER=fake` on the API and worker and use the [synthetic fixture setup](stage15b-semantic-maintenance.md). Leave hosted credentials unset. The workspace must have no configured WorkspaceAI record. Disabled AI, withdrawn consent and existing real configurations block generation. Only the existing active, opted-in, available, unarchived fixture-org/fixture-repo under an active installation is eligible. No GitHub issue text, personal data or repository history is fetched. The simulator needs no new credential or migration.

## Reading and requesting

Open **Workspace briefing** under Maintenance guidance in Today or **Project briefing** on a project. Opening or refreshing reads the current view. An owner or administrator explicitly requests generation. Refresh after the worker completes. Expand an item for its reason, revision and link to Contributions. The deterministic queue works independently.

In Contributions, select the fixture project and expand a sample and **Draft a reply**. Acknowledgment is available without a readiness decision. Assess samples separately for relevant clarification, reproduction, behavior, testing and conflict follow-up. A waiting item can also support follow-up. Analyze and classify relationships separately before requesting comparison. Missing evidence, dismissed or disputed findings and inapplicable criteria cannot authorize a request for details. Confirming a comparison does not prove that a contribution should be closed.

Draft edits live in the open panel for one workspace, project, sample, intent and generated execution. A failed refresh keeps the text editable but suspends copying until a successful check confirms the same result. Incompatible text stays hidden. If a new result arrives, explicitly discard the old edits to use it. Copy before changing intent, closing or navigating away. Synthetic examples have no GitHub destination. Existing synchronized items retain their normal trusted GitHub handoffs outside the preview. There is no send endpoint or action integration.

## Evidence and compatibility

The workspace-scoped communication endpoint accepts GET for inspection and POST for explicit admission. The strict inputs are a workspace target, a repository target with repositoryId, or a reply target with repositoryId, sample number as a decimal string and a supported intent. Caller-provided prompts, evidence, destinations and text are rejected. Members can read. Requests recheck the administrator or owner membership under lock.

The API and worker use the same snapshot resolver. A workspace selects three eligible fixture repositories by ascending ID and reads one extra ID to detect truncation. The first selected repository anchors the required Analysis foreign key. Repository and reply targets never widen scope. Deleting the anchor cascades to analyses while the usage ledger survives. Removing another selected repository changes the fingerprint.

Each project uses the nine fixed Gate samples. Two explicit synthetic lifecycle observations at a fixed January 22, 2026 clock drive the shared attention rules. Issue 2 is unassigned and pull 5 is ready for review. No comparable state is assumed for other samples. There are no live health, action, release, CI, diff, mergeability or trend claims.

Only compatible successful readiness decisions and their latest reviews are considered. A bounded semantic scan uses the seven development documents and at most twelve current candidate pairs. Only completed related or duplicate classifications are usable. Rejected and dismissed pairs are omitted. Retain one relationship per endpoint, preferring reviewed confirmations. Absence is inconclusive. Relationship and Gate reads never schedule work.

The server counts sampled resources, assessments, attention matches and clarification findings. It selects a representative per supported section before filling up to six slots in attention order. Counts describe the snapshot, including findings beyond the displayed items. Missing assessments, absent relationship context and truncation can all yield partial coverage. This is a current snapshot with explicit refresh, without historical comparisons.

The maintenance-evidence/v1 fingerprint binds workspace, repository profiles, target, contribution identity and raw digest, revision, eligible Gate findings, feedback, selected relationships and coverage. Item references also bind section and evidence. The compatibility key adds maintenance-writing/v2, synthetic-writing-v2, fake mode and configuration revision zero. Workspace configuration disables this mode entirely. Change the task or representation version when changing meaning or captures.

The shared admission path handles deduplication and explicit recovery of known-unspent configuration failures or prior-day budget refusals without reservations. The existing worker reconstructs current evidence at reservation and publication. Existing deadlines, atomic daily usage, settlement and interrupted recovery apply. A stale result is excluded on read. Uncertain executions do not automatically repeat. Reusing an exact successful result does not spend again.

A successful provider call can finish after the selected evidence changes. Its discarded output stays hidden. If the same identity returns, **Generate again** spends fresh budget. The shared admission helper requires a terminal stale row without output or failure and exactly one matching, successfully settled attempt. Unknown, reserved or inconsistent usage blocks replacement. Under the workspace lock, explicit admission retires the old unique key with its execution ID, creates a fresh Analysis ID and outbox event, and checks the evidence again before committing. Old deliveries target the old ID. Ledger records remain intact. No schema change is needed.

Writing v2 describes opposing statements within one issue. It retains the v1 evidence representation. Old task and model keys cannot satisfy current reads or pending execution checks. Historical results follow existing repository retention rules. No upgrade job runs.

## Validation and evaluation

The synthetic provider replays fixed structured language for the selected facts through the generation capability. Titles and bodies are untrusted and excluded from the generation prompt. Counts, severity, scope and provenance come from the server. The strict replay boundary accepts the approved capture for the exact ordered references and intent, or a correctly scoped explicit abstention with no items. Each item is limited to 360 characters. Unsupported wording fails validation. This verifies a closed synthetic contract and cannot validate arbitrary paraphrases or semantic entailment.

After building, run `node packages/intelligence/test/writing-evaluation.mjs`. The independent annotations cover six synthetic contributions, multiple projects, missing and conflicting facts, ambiguous relationships, intent eligibility and injected instructions. Negative captures exercise scope, commitments, attribution and count tampering. Next-step checks look for action language only. Usage is simulated. These runs establish neither production model accuracy nor contributor impact.

Before real use, independently authorize installation and content access, verify scope and trust again at delivery, validate model quality and safety on representative data, and connect the existing configured generation capability only within those permissions. No live-provider fallback, scheduled generation or autonomous communication is enabled.

Run `node packages/intelligence/test/writing-grounding.test.mjs` after building for the separate writing-grounding/v1 checks. They distinguish one conflicting issue from a pair of potentially or confirmed related contributions. The original writing-eval/v1 corpus and annotations are unchanged. Only its explicit abstention envelope uses the new task version.
