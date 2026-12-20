# Stage 15A.2 · AI foundation corrections

The [workspace intelligence guide](stage15a1-workspace-intelligence.md) still governs synthetic use, consent, provisioning and operator rotation. No live connection test or repository processing is enabled.

## Decision and embedding contracts

The [System One schema](https://docs.typesafe.ai/api/system-one.md) permits at most ten Score levels. Jev rejects larger rubrics before sending a request. The general decision interface still accepts up to twelve levels. Choice must select a maximum of the supplied distribution, including the explicit abstention option. The absolute tolerance of 1e-9 allows numerical ties. It has no meaning as a confidence threshold. No calibration or execution guarantee follows from these estimates.

Embeddings still require 768 finite numbers. A numeric vector of another length fails with `dimension_mismatch` and a diagnostic containing only lengths. Other malformed values fail with `invalid`.

## Accounting and recovery

Measurements are independent nonnegative integer counts of up to 100 million input and output tokens each. The sum fits a PostgreSQL integer and the daily sum under the 10,000-request ceiling fits an exact JavaScript integer. Missing or unusable counts remain null. Complete measurements replace the reservation. Otherwise charge the greater of the reservation and the sum of usable counts. The UI separates measured tokens from the remaining estimate. Missing Jev usage alone no longer discards an otherwise valid assessment.

Both dispatchers release analysis claims through one transaction. A terminal release fails the matching pending attempt only if the claim is still owned and the payload matches the event identity. Unidentifiable corrupt events require operator investigation.

### Stage 15A.3 processing deadline

A reservation can age while its insert waits for a lock. In the original reproduction it was already 4.63 seconds old at invocation. The provider finished inside its 25-second budget, but the former 30-second sweep failed the analysis while completion waited for a connection.

Migration `20261220183000_analysis_recovery` adds one nullable timestamp, `analysis_usage.recoverAfter`. The ledger survives repository deletion. The analysis update timestamp changes on cancellation and configuration edits. BullMQ owns deliveries, and the in-memory abort controller is local to a single process. Neither gives a separate database sweeper a durable deadline for this attempt.

1. Admission claims the pending attempt and reserves spend under the workspace lock. After the insert returns, PostgreSQL `clock_timestamp()` supplies the start time. The same transaction records an immutable recovery deadline for the reservation. Rollback exposes neither claim nor charge.
2. The deadline includes 5 seconds for the remaining write and commit handoff, the admitting worker's configured `AI_TIMEOUT_MS` (up to 25 seconds), and 10 seconds for pool acquisition, scheduling and settlement. The worker checks elapsed monotonic time from before that clock sample and skips invocation if handoff has exhausted its allowance. An unacknowledged or delayed admission remains conservatively reserved until recovery. No database transaction spans inference.
3. Duplicate deliveries, including transport retries, respect the recorded deadline. With AI enabled, each scheduled outbox tick finishes dispatch first and then checks at most 25 eligible reservations in creation order. The database clock determines eligibility. Keep old workers drained during upgrade because their sweeps ignore leases. Only legacy reservations lack a deadline. For those rows a transport retry can reconcile immediately, otherwise the fallback waits 50 seconds from creation.
4. Expiry permits recovery to compete with completion. Both lock the analysis before its usage row. Only the matching running attempt can change state. If completion wins, recovery leaves the settled row intact. If recovery wins, it fails the running attempt with `unknown`, retains its charge and schedules no inference. Cancelled and stale states survive either ordering. Late measurements may settle usage and clear the deadline, but cannot publish a fenced result or schedule another call.

This finite deadline cannot distinguish a stopped worker from a long pause, clock jump or extended database outage. A provider that ignores cancellation can still spend money. Once the allowance expires a delayed result can lose publication even if the provider succeeded. Recovery needs PostgreSQL and a running AI-enabled dispatcher or another delivery. Backlogs can take multiple ticks. Redis loss before admission and pre-existing terminal outbox inconsistencies can still require operator review.

The synthetic integration tests in `apps/server/test/analysis.test.ts` synchronize on PostgreSQL lock waits, advance the stored timestamps to the original sweep point and exercise both race orderings. A separate child process exits inside the fake provider to exercise lost ownership.

## Historical identity

Migration `20261220170000_analysis_provenance` adds nullable `managedRevision` and `resolvedModel` on analysis and usage. The existing provider and model fields identify the requested adapter and model. Configuration revision identifies the workspace save. Managed revision identifies the operator configuration when applicable. Historical rows remain untouched. A missing value means unavailable or inapplicable.

Only a bounded identifier from the provider response can establish resolved model metadata. The SDK can substitute the requested model in its normalized response, so the adapter inspects wire metadata in memory. It persists neither the raw response nor credentials. A reported identifier can itself be an alias. It cannot prove the underlying model weights. For older structured decisions the legacy JSON resolvedModel may be a copy of the request. Use the new column for historical comparisons.

The historical migration `20261220120000_analysis/migration.sql` has an extra blank line at line 64. Disposable use is known, but prior persistent use cannot be excluded from local evidence. Preserve its checksum. Run `git diff --check b2b499b..HEAD` for this pass and review the known warning separately against main.

## Settings and deferred work

Changing a provider, operation or mode keeps pending revocations. Checking Revoke clears a pending replacement. Uncheck it before entering another replacement. Disable AI withdraws consent and retains stored keys. Pending revocations remain in the current draft until saved or discarded. Leaving the page discards unsaved edits.

L-02 remains deferred. Stage 15B should first separate semantic-space and content identity from unrelated configuration changes while retaining authorization and consent checks. Independent invalidation, retrieval, intent clustering, production Contribution Gate, arbitrary dimensions, production pgvector migrations, automated encryption-key rotation, provider discovery, real-model benchmarking, commercial billing and agent orchestration are outside this pass.
