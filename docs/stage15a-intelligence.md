# Stage 15A · synthetic intelligence

This document describes the original foundation. [Stage 15A.1](stage15a1-workspace-intelligence.md) supersedes global provider selection and adds workspace configuration, BYOK and decisions. The synthetic-only release boundary remains in force.

Only the internal worker can request a fixture analysis. The two checked-in reports in `packages/intelligence/src/fixtures.ts` represent successive revisions of one imaginary preview issue. No HTTP, UI, webhook, GitHub client, tool call or scheduled backfill submits work. Use disposable resources only. Installation authorization and reliability remain release blockers.

## Boundary

Existing server health, attention, staleness, relationship, contributor and quality rules supply deterministic evidence. The inbox keeps its current evidence and decision contracts. `IntelligenceDecision` remains the maintainer's decision. A successful analysis stores one typed inference or one embedding in its own row. There is no new feed or parallel decision system.

The intended sequence is deterministic facts, embedding-assisted retrieval, bounded relevant context, structured interpretation, validation and maintainer inspection. Retrieval ranking and product presentation remain future work. The demonstration passes one known source and its text evidence. Content is untrusted. A structured response must use the exact supplied reference and evidence fragment. The server attaches the provider, configured model, analyzer and prompt versions and marks the conclusion inferred. Extra fields including confidence are rejected. Validation checks shape and references, never the truth of a conclusion. No output authorizes execution.

## Server configuration

The API and worker share `@backtrack/config`. Leave AI disabled for ordinary operation. Set configuration consistently on worker processes. No browser variable contains a key.

| Variable | Default | Meaning |
| --- | --- | --- |
| AI_PROVIDER | disabled | disabled, fake or gemini. No fallback |
| AI_GOOGLE_API_KEY | unset | Required only for gemini. Supply through server secrets |
| AI_GENERATION_MODEL | gemini-3.5-flash-lite | Hosted generation ID |
| AI_EMBEDDING_MODEL | gemini-embedding-2 | Hosted embedding ID |
| AI_TIMEOUT_MS | 15000 | 100–25000 per call |
| AI_MAX_INPUT_BYTES | 4096 | 1–32000 for dynamic UTF-8 input including the generation envelope |
| AI_MAX_OUTPUT_TOKENS | 512 | 1–4096 for generation |
| AI_CONCURRENCY | 2 | 1–8 per analysis worker process |
| AI_MAX_RETRIES | 1 | 0–3 additional attempts for retryable provider errors |
| AI_DAILY_REQUESTS | 20 | 0–10000 per workspace per UTC day |
| AI_DAILY_TOKENS | 50000 | 0–100000000 per workspace per UTC day |

The fake uses fixed fake-summary-v1 and fake-vector-v1 identities. Its hash-derived vectors have no semantic meaning. The hosted adapter uses AI SDK Core with [Google's integration](https://ai-sdk.dev/providers/ai-sdk-providers/google) for schema output, abort signals and [embedding dimensions](https://aistudio.google.com/docs/embeddings). This keeps SDK error objects, headers and raw responses out of the worker. No gateway or additional service is required.

At selection time [Google's standard prices](https://aistudio.google.com/docs/pricing) per million tokens were $0.30 input and $2.50 output for 3.5 Flash-Lite and $0.20 for Embedding 2 text input. Recheck model access, prices and [data terms](https://ai.google.dev/gemini-api/terms) before any hosted trial. Unpaid services can involve product improvement and human review. Paid-service treatment differs and does not imply zero retention. Require a separate founder decision on data handling, eligibility and spending before processing any real content. Only synthetic inputs are supported here. No live quality, cost or account availability was tested.

## Delivery and accounting

1. In `apps/worker/src/analysis.ts`, requestSynthetic takes workspace and repository IDs, revision 1 or 2, and embed or generate. This trusted internal function assumes an authorized caller. A composite foreign key enforces tenant consistency. A future public entry point must separately authorize membership and repository access.
2. A short PostgreSQL transaction locks the workspace, rejects older revisions, marks superseded work stale and creates the analysis and outbox event together. The unique key includes tenant, repository, source, revision, content SHA-256, operation, provider, model, dimensions and versions. Repeated requests return the existing row, including terminal failures. No implicit reruns.
3. The outbox publishes only analysis ID and attempt to the dedicated BullMQ queue. Disabled workers do not consume it. Each attempt rechecks identity and atomically claims pending work with a ledger reservation under the same workspace advisory lock. No transaction spans inference. Use consistent clocks and configuration across workers.
4. Reservations count one request and the input byte allowance, plus 2048 estimated system/schema tokens and the generation output cap for generation. Every retry reserves separately. Missing measured counts stay null. Complete usage replaces the estimate, partial usage retains at least the reservation. Failed, interrupted and cancelled requests can spend budget. The ledger survives repository deletion. This is conservative admission control, not exact billing. Actual usage can exceed an estimate and reduce future capacity. No automatic refunds or fallback.
5. SDK retries are off. Retryable errors schedule a new durable event with exponential delay. Timeouts, invalid results, configuration mismatches and budget denials stop. A repeated transport delivery cannot start a second call for a claimed attempt. A retry or sweep can recover an interrupted attempt after its [processing deadline](stage15a2-corrections.md#stage-15a3-processing-deadline), keeping uncertain spend charged. Redis loss after publication or exhausted infrastructure retries can require operator reconciliation. There is no exactly-once external guarantee.
6. Completion compares status and attempt. Cancellation aborts a local active call and fences writes across processes. A remote call may still finish. Stale and cancelled work cannot publish a result. Usage settles independently of result eligibility. readSynthetic filters scope, current fixture identity and success. Persisted outputs exclude raw prompts, raw responses and provider error messages.

## Storage

Migration `20261220120000_analysis` adds analysis, analysis_usage and AnalysisStatus. Native Prisma Float[] maps to PostgreSQL double precision arrays. The worker validates 768 finite values per embedding. The scope and revision index supports exact reads. No similarity index or scan is used. Change model ID or bump the analyzer version on embedding-space changes, then request new records explicitly. Never mix model, version or dimension spaces. Provider aliases can change upstream.

The stock PostgreSQL 16 Alpine CI image has no vector extension. In a separate disposable pgvector/pgvector:pg16 container (PostgreSQL 16.16, extension 1.0.0), Prisma 7.10.1 introspected a vector(768) column as `Unsupported("vector")?`. A tagged Prisma raw query with a bound vector string cast to vector and a bound repository identifier returned only the requested repository, 768 dimensions and zero distance to the identical input. This was an isolated compatibility check. No extension, distance query or special index ships in the application.

[pgvector](https://github.com/pgvector/pgvector) would require an extension-enabled server, installation privileges, a custom migration, [Prisma Unsupported fields](https://www.prisma.io/docs/postgres/database/postgres-extensions) and parameterized SQL with explicit casts. Measure repository sizes, recall and latency before adopting an approximate index. Preserve drift verification and separately test extension-specific objects if selected later.

## Offline evaluation

Use a fresh disposable PostgreSQL 16 database and Redis with the environment in [.github/workflows/ci.yml](../.github/workflows/ci.yml). Set REDIS_URL and TEST_REDIS_URL to the same disposable instance. Set DATABASE_URL, DIRECT_URL and TEST_DATABASE_URL to the same scratch database and DATABASE_ADAPTER to postgres. Use a clean checkout without an inherited backend environment file. Run serially with no competing worker or test suite.

```sh
pnpm install --frozen-lockfile
pnpm db:generate
pnpm db:validate
pnpm --filter @backtrack/database exec prisma migrate deploy
pnpm db:check-drift
pnpm build
pnpm --filter @backtrack/intelligence test
REQUIRE_INTEGRATION=1 pnpm --filter @backtrack/server exec tsx --test test/analysis.test.ts
```

The focused integration suite creates and removes synthetic tenants. It claims only its own two outbox events so it cannot publish pending work from another test. It runs the real outbox dispatcher and analysis worker with an explicit fake provider and checks for zero fetch calls in that demonstration. Provider tests intercept SDK HTTP requests locally. Add fixtures with stable IDs, source revisions, allowed references, expected behavior and rejection cases. Track schema validity, reference validity, stale suppression, usage and failure outcomes independently. Future semantic evaluation needs labeled related and unrelated examples, hard negatives and a held-out set before choosing thresholds. Record model and analyzer versions with each run. Passing these tests says nothing about semantic accuracy.
