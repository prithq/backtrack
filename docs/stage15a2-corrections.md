# Stage 15A.2 · AI foundation corrections

The [workspace intelligence guide](stage15a1-workspace-intelligence.md) still governs synthetic use, consent, provisioning and operator rotation. No live connection test or repository processing is enabled.

## Decision and embedding contracts

The [System One schema](https://docs.typesafe.ai/api/system-one.md) permits at most ten Score levels. Jev rejects larger rubrics before sending a request. The general decision interface still accepts up to twelve levels. Choice must select a maximum of the supplied distribution, including the explicit abstention option. The absolute tolerance of 1e-9 allows numerical ties. It has no meaning as a confidence threshold. No calibration or execution guarantee follows from these estimates.

Embeddings still require 768 finite numbers. A numeric vector of another length fails with `dimension_mismatch` and a diagnostic containing only lengths. Other malformed values fail with `invalid`.

## Accounting and recovery

Measurements are independent nonnegative integer counts of up to 100 million input and output tokens each. The sum fits a PostgreSQL integer and the daily sum under the 10,000-request ceiling fits an exact JavaScript integer. Missing or unusable counts remain null. Complete measurements replace the reservation. Otherwise charge the greater of the reservation and the sum of usable counts. The UI separates measured tokens from the remaining estimate. Missing Jev usage alone no longer discards an otherwise valid assessment.

Both dispatchers release analysis claims through one transaction. A terminal release fails the matching pending attempt only if the claim is still owned and the payload matches the event identity. Unidentifiable corrupt events require operator investigation.

Transport retries reconcile uncertain reservations without invoking the provider again. With AI enabled, the scheduled outbox worker also checks up to 25 oldest reservations over 30 seconds old per tick after releasing claims. The cutoff exceeds the maximum 25-second provider deadline. Keep database and worker clocks synchronized. Recovery records unknown expenditure without refunding it. It fails a matching running attempt and preserves cancelled and stale states, even when a result arrives late. A late measurement can still settle the ledger. Repeated recovery leaves settled rows alone. This sweep covers reserved attempts only. Redis loss before admission and pre-existing terminal outbox inconsistencies can still require operator review.

## Historical identity

Migration `20261220170000_analysis_provenance` adds nullable `managedRevision` and `resolvedModel` on analysis and usage. The existing provider and model fields identify the requested adapter and model. Configuration revision identifies the workspace save. Managed revision identifies the operator configuration when applicable. Historical rows remain untouched. A missing value means unavailable or inapplicable.

Only a bounded identifier from the provider response can establish resolved model metadata. The SDK can substitute the requested model in its normalized response, so the adapter inspects wire metadata in memory. It persists neither the raw response nor credentials. A reported identifier can itself be an alias. It cannot prove the underlying model weights. For older structured decisions the legacy JSON resolvedModel may be a copy of the request. Use the new column for historical comparisons.

The historical migration `20261220120000_analysis/migration.sql` has an extra blank line at line 64. Disposable use is known, but prior persistent use cannot be excluded from local evidence. Preserve its checksum. Run `git diff --check b2b499b..HEAD` for this pass and review the known warning separately against main.

## Settings and deferred work

Changing a provider, operation or mode keeps pending revocations. Checking Revoke clears a pending replacement. Uncheck it before entering another replacement. Disable AI withdraws consent and retains stored keys. Pending revocations remain in the current draft until saved or discarded. Leaving the page discards unsaved edits.

L-02 remains deferred. Stage 15B should first separate semantic-space and content identity from unrelated configuration changes while retaining authorization and consent checks. Independent invalidation, retrieval, intent clustering, production Contribution Gate, arbitrary dimensions, production pgvector migrations, automated encryption-key rotation, provider discovery, real-model benchmarking, commercial billing and agent orchestration are outside this pass.
