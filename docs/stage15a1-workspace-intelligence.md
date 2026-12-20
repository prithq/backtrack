# Stage 15A.1 · workspace intelligence

See [Stage 15A.2 corrections](stage15a2-corrections.md) for updated validation, accounting, recovery and provenance behavior.

**Synthetic use only.** No live testing, real credentials, repository processing, automated actions or autonomous execution. The inbox keeps its deterministic evidence, readiness signals, policy evaluations and human decisions. The settings endpoints cannot request inference.

## Responsibilities and capabilities

Deterministic code computes facts, enforces permissions and budgets, checks source identities and validates results. Embeddings represent text for later retrieval. Decisions assess explicit criteria. Generation explains evidence and composes text. A workspace can configure any subset. Failure of one capability never selects a replacement.

| Adapter | Embeddings | Decisions | Generation | Example models |
| --- | --- | --- | --- | --- |
| [Gemini](https://ai-sdk.dev/providers/ai-sdk-providers/google) | Yes | Structured | Yes | gemini-embedding-2, gemini-3.5-flash-lite |
| [OpenAI](https://developers.openai.com/api/docs/guides/structured-outputs) | Yes | Structured | Yes | text-embedding-3-small, gpt-4o-mini |
| [Anthropic](https://platform.claude.com/docs/en/build-with-claude/structured-outputs) | — | Structured | Yes | claude-haiku-5-5 |
| [OpenRouter](https://openrouter.ai/docs/guides/features/structured-outputs) | — | Structured | Yes | openai/gpt-4o |
| [TypeSafe Jev](https://docs.typesafe.ai/api/system-one) | — | Dedicated | — | jev-1.16.0 |
| Explicit fake | Synthetic | Abstains | Synthetic | Fixed fixture IDs |

These are adapter capabilities. Account availability, custom model support, prices and output quality are unverified. Custom names must match the syntax and operation in `packages/shared/src/ai.ts`. Use dated or versioned IDs where possible. A saved configuration remains unverified. No model discovery or connection test runs. Hosted endpoints are fixed. Google, OpenAI and Anthropic use their AI SDK integrations. OpenRouter uses the OpenAI chat-compatible endpoint with structured parameter support required and [provider fallback disabled](https://openrouter.ai/docs/guides/routing/provider-selection). OpenRouter can still select an upstream for the named model.

### Decisions

`packages/intelligence/src/decision.ts` validates up to eight related questions with shared context and versioned source references. Tasks carry a task version, optional evaluation version, criteria and allowed labels or ordered levels. Results preserve question order and assumptions. Observed source references come from the caller. No generated evidence or self-reported numeric confidence is required.

- Structured LLMs return one exact label per question, yes/no for binary assessments, or null for abstention. Additional confidence fields and invented labels fail validation. No distribution is inferred.
- Jev uses the [System One HTTP contract](https://docs.typesafe.ai/api/system-one) directly. POST to `https://api.typesafe.ai/v1/systemone` with a bearer key, model, text state and named questions. One request can mix multiple types. Backtrack matches answers by name and retains the resolved model and measured input and output tokens. No Jev account is needed for structured LLM decisions.
- Choice selects an option with probabilities over the offered labels including an explicit abstain option. Keys o0, o1 and so on correspond to the ordered options. Score returns a fractional expected level over a zero-based rubric and a distribution keyed by level. Noul reports the probability of yes. Neither Score nor Noul provides a native abstention label. Preserve their assessment without inventing a discrete threshold. Provider confidence and probabilities require task-specific calibration studies.
- [Jev limits](https://docs.typesafe.ai/models) for the selected model are 64k per request and 32k per question by default. The [HTTP rules](https://docs.typesafe.ai/api/errors) cap bodies at 32 MiB and nesting at 64. Backtrack applies smaller byte and question limits. No long-context opt-in. The client forwards an AbortSignal. Cancellation does not establish that remote processing stopped. HTTP 429 and server failures are retryable within worker limits. Credential, validation and malformed-answer failures stop. No provider response body is logged.
- [TypeSafe pricing](https://typesafe.ai/pricing) lists input-token pricing with free outputs. The [model page](https://docs.typesafe.ai/models) lists a temporary 1.16 discount. Do not calculate invoices from Backtrack token counts.

## Setup and credential lifecycle

Use a clean checkout and isolated PostgreSQL 16 and Redis. Point DATABASE_URL, DIRECT_URL and TEST_DATABASE_URL at the same scratch database. Set DATABASE_ADAPTER=postgres and use the same disposable Redis for REDIS_URL and TEST_REDIS_URL. Use the remaining synthetic environment from CI. Start with the [Stage 15A checks](stage15a-intelligence.md#offline-evaluation). Run the following after building the workspace.

```sh
pnpm --filter @backtrack/intelligence test
REQUIRE_INTEGRATION=1 pnpm --filter @backtrack/server exec tsx --test --test-concurrency=1 test/ai-settings.test.ts test/analysis.test.ts
pnpm --filter @backtrack/web test
```

Run the built API and web app against disposable resources. Use a synthetic workspace. For BYOK form testing set AI_PROVIDER=workspace and supply AI_ENCRYPTION_KEY through the server environment. Use an independently generated, cryptographically random 32-byte key in standard padded base64. Use synthetic provider values only. Keep the wrapping key outside PostgreSQL, source control, browser variables, logs and backups of the application database. API and worker must use the same secret and configuration. Require TLS and a trusted CORS origin for any future deployment.

| Setting | Behavior |
| --- | --- |
| AI_PROVIDER=disabled | Default. No hosted resolution or analysis consumer. Existing workspaces without settings are disabled. |
| AI_PROVIDER=workspace | Allows BYOK with valid encryption configuration. No managed slots by default. |
| AI_PROVIDER=gemini | Explicit legacy managed provisioning using AI_GOOGLE_API_KEY, AI_GENERATION_MODEL and AI_EMBEDDING_MODEL. Workspace opt-in still required. |
| AI_PROVIDER=fake | Internal synthetic fixtures only on workspaces without settings. Never a hosted fallback or workspace choice. |
| AI_MANAGED_EMBED, AI_MANAGED_DECIDE, AI_MANAGED_GENERATE | Optional fixed provider:model pairs such as jev:jev-1.16.0. Provision the corresponding operator credential. |
| AI_GOOGLE_API_KEY, AI_OPENAI_API_KEY, AI_ANTHROPIC_API_KEY, AI_OPENROUTER_API_KEY, AI_JEV_API_KEY | Optional server credentials for managed slots only. |
| AI_MANAGED_REVISION | Increment when rotating managed credentials or revising upstream configuration. Restart API and workers together. |
| AI_EMBEDDING_REVISION | Operator version of the embedding space. Increment when the upstream revision behind a stable ID changes. |
| AI_DAILY_REQUESTS, AI_DAILY_TOKENS | Deployment ceilings per workspace, default 20 and 50000. Zero stops admission. |
| AI_TIMEOUT_MS, AI_MAX_INPUT_BYTES, AI_MAX_OUTPUT_TOKENS, AI_CONCURRENCY, AI_MAX_RETRIES | Defaults 15000, 4096, 512, 2 per worker and 1 additional transient attempt. Output token cap applies to text generation. |

BYOK credentials use [Node authenticated encryption](https://nodejs.org/api/crypto.html) with AES-256-GCM, a fresh random 12-byte nonce and a 16-byte tag. Authenticated data binds format version, workspace ID, slot and provider. An absent, malformed or incorrect key cannot unlock stored credentials. A key can serve several operations of one provider. Replacing it affects every reference. Revocation removes the encrypted slot when saved. Reconfigure or disable its consumers in that save. Disabling AI alone preserves keys. Deleting a stored key does not revoke the vendor's key or erase backups.

**Rotation procedure.** Pause workers and disable processing. Inventory affected slots through safe metadata, revoke old provider keys with their issuers when appropriate, replace the wrapping secret on every server and restart together. Administrators must re-enter or revoke all old slots before reenabling processing. There is no dual-key decryption or bulk rewrap. Keep the prior wrapping secret separately protected until recovery is no longer needed. Never discard a key while relying on it for recovery.

## API and durability

- GET `/api/v1/workspaces/:organizationId/ai` requires membership and returns the normal success envelope with configuration, revision, enabled deployment slots, credential slot/provider metadata, availability, ceilings and today's usage. No plaintext or ciphertext.
- PUT on the same route requires owner or admin. It accepts a full configuration with expected revision, mode, consent, requests, tokens, capabilities and key changes. Omit a capability to disable it. Each capability specifies provider, model and credential slot (null for managed). Omitted keys are preserved, a provider/secret entry replaces a slot, and null revokes it. The server checks roles again under a membership row lock. A conflicting revision returns 409. Invalid or unavailable settings return 400. The operation is atomic. No secret is sent to Redis.
- Migration `20261220150000_workspace_ai` adds one WorkspaceAI row per configured organization and additive provenance columns on Analysis and AnalysisUsage. The encrypted vault is separate from configuration JSON. No backfill. Consent remains separate from authorization. A save advances the workspace revision and invalidates pending and running attempts plus completed decisions and generations. As of 15B.1, completed embeddings retain their original execution provenance across saves. Historical outputs and usage remain. No automatic regeneration.
- Explicit synthetic requests use the existing outbox and BullMQ queue. Worker admission resolves current settings under the workspace advisory lock and rechecks the deduplication identity. Changed configuration fences completion by changing the analysis state. A started remote call can still finish and spend budget. Disablement at deployment stops new consumers. Drain workers before changing operator configuration. If deployment settings change, reads require a matching current identity.
- Usage is accounted per provider request including a batch of related questions. The lower of workspace and deployment limits applies in both modes. Reservations are atomic per UTC day. Measured input and output counts replace complete estimates. Unmeasured portions, failures and unknown outcomes retain conservative charges. Request counts and token estimates are operational limits, independent of provider billing.
- Embedding space records provider, model, operator model revision, 768 dimensions, no application normalization, default document and query tasks and source representation version. Legacy spaces without explicit normalization and both tasks are excluded. The synthetic-preview source identifies the single preview fixture within each workspace and repository. Both admission and reads resolve current capability, consent and credential availability under the workspace lock before matching successful vectors by scope, source, revision, content fingerprint and exact space. A budget or unrelated model change alone does not require another embedding request. Restoring compatible settings can expose the historical result again. This internal fixture contract grants no GitHub content access. Compare only equal spaces within an authorized repository and current revision. Preserve old PostgreSQL arrays, request new work explicitly and never automatically re-embed. No similarity search, pgvector migration or clustering ships here.

## Consent and retention

The current product restricts inputs to synthetic fixtures. Future inputs might include issue or PR titles, descriptions, comments and selected evidence. They could reach the configured provider and, for a routing service, its upstream. Treat public contributions as potentially personal or sensitive. Private repositories require separate explicit scope, disclosure review and access checks. Never treat consent as installation proof, membership or repository authorization. Disable AI to withdraw consent and stop new work. No repository input path is enabled.

Review provider terms before any change of scope. [Google](https://ai.google.dev/gemini-api/terms) distinguishes paid and unpaid processing. [OpenAI](https://developers.openai.com/api/docs/guides/your-data) and [Anthropic](https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data) describe retention periods and exceptions. [OpenRouter](https://openrouter.ai/docs/guides/privacy/data-collection) has distinct routing and upstream controls. [TypeSafe](https://typesafe.ai/privacy) describes training consent and account retention settings. No universal zero-retention assumption is safe.

## Evaluation and extension

The versioned corpus in `packages/intelligence/src/fixtures.ts` separates expected outcomes from provider input. It includes duplicate, related and distinct pairs, missing reproduction steps, ambiguous intent, ordered readiness, insufficient evidence and contradictory reports. The fake only verifies wiring. No production thresholds or accuracy claims.

For later comparisons use the same held-out inputs, criteria and revisions for dedicated and structured adapters. Report precision, recall, F1 and false-positive rate per class, abstention rate and coverage over all examples, ordinal error for rubrics, latency percentiles and actual cost per answered question. Track batch size, failed calls, provider/model version and pricing date. Evaluate calibration with reliability plots, Brier score or log loss only for supplied probabilities. Record unavailable and abstained separately. Human decisions and deterministic policy remain authoritative.

Add future providers through the shared capability catalog and model validation, the isolated intelligence adapter and any explicit operator-key mapping. Require fixed endpoints, normalized failures, bounded cancellation, validated answers and intercepted HTTP tests. No vendor selection belongs in maintenance analyzers. Self-hosted integrations and user-defined URLs are outside this milestone.
