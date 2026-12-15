# Stage 11 — Policy Engine & Shadow Mode

**Principle:** separate what Backtrack knows, what it recommends, and what it is allowed to do.

Stage 11 inserts a deterministic policy and safety layer between maintenance
intelligence and future execution. It validates repository policy-as-code and
records shadow-mode recommendations. It does **not** execute GitHub writes.

---

## 1. Architecture reconnaissance

### Current action system

The existing action system is explicit and already safe:

- Eight registered actions: issue close/reopen, assign/unassign, add/remove label,
  pull close/reopen (`packages/github/src/actions.ts`).
- All require `issues: write`.
- All have a defined reversal via `reversalFor`.
- Creation is separate from execution: the API records an idempotent
  `MaintenanceAction` and an outbox event; the worker performs the GitHub write.
- Audit, idempotency, stale-state validation, permissions, and undo already exist.

Stage 11 does not add a second action registry or execution path. It derives a
policy capability registry from the existing action codes and safety guarantees.

### Repository file access

The GitHub App client previously had no repository-file reader. Installation
permission snapshots are stored on `GitHubInstallation.permissions`. Policy sync
therefore:

- requires `contents: read` (or `write`) in the stored/refreshed permission map;
- reads `.backtrack.yml` at an exact default-branch commit SHA;
- never treats missing permission as an empty policy;
- reports `permission_required` or `unavailable` and fails closed.

The App manifest is not in the repository. Deployments must grant **Contents:
Read** for policy sync. The policy page shows this prerequisite explicitly.

### Data available to policy evaluation

Stage 10 already persists and derives:

- contribution-quality findings and their confidence/certainty;
- bounded relationship suggestions;
- event-based waiting states with confidence;
- decision feedback and maintainer overrides;
- issue/PR labels, state, repository scope, and timestamps.

No new synchronization fields were required. Policy evaluation uses the same
evidence, not a second analyzer.

### Tenant and repository representation

`Repository(id, organizationId)` is unique and every child table uses composite
tenant foreign keys. Disconnected installations use `status`/`deletedAt`;
inaccessible repositories use `availability`/`isArchived`. Policy sync and
evaluation block when either is unavailable.

---

## 2. Policy configuration

The canonical source is `.backtrack.yml` on the repository default branch.

```yaml
version: 1

mode: shadow

defaults:
  trust: observe

rules:
  - id: incomplete-bug-report
    description: Identify bug reports missing reproduction details

    when:
      intelligence:
        type: contribution_quality
        finding: missing_reproduction_steps
        min_confidence: moderate

    trust: suggest

    action:
      type: issue.add_label
      label: needs-info

  - id: stale-review
    description: Recommend action on pull requests waiting for review

    when:
      intelligence:
        type: waiting_context
        state: waiting_for_review
        inactive_days: 7

    trust: act

    action:
      type: pull.close

  - id: potential-duplicate
    description: Identify potential duplicate issues

    when:
      intelligence:
        type: relationship
        relationship: potential_duplicate

    trust: observe
```

### Allowed schema

| Field | Meaning |
| --- | --- |
| `version` | Must be `1`; unknown versions fail validation. |
| `mode` | `shadow` or `disabled`. No enforce/act mode exists in Stage 11. |
| `defaults.trust` | `observe` (default), `suggest`, `act_with_undo`, `act`. |
| `rules` | Maximum 50; unique lower-case hyphenated ids. |
| `rules[].description` | Human-readable, 1–300 characters. |
| `rules[].enabled` | Defaults to `true`. |
| `rules[].when.intelligence` | One supported condition type. |
| `rules[].when.resource` | Optional `kind` and `labels_any` (max 10). |
| `rules[].trust` | Optional per-rule override. |
| `rules[].action` | Optional registered action intent. |

### Supported conditions

- `contribution_quality` with a known finding code and optional
  `min_confidence`.
- `waiting_context` with a waiting state, optional `inactive_days`, and optional
  `min_confidence`.
- `relationship` with a known relationship type and optional `min_confidence`.

The schema is strict: unknown fields, condition types, trust levels, finding
codes, relationship types, and action ids fail validation. There are no
executable expressions, scripts, imports, commands, network calls, or dynamic
queries.

### Safety limits

| Limit | Value |
| --- | --- |
| File size | 64 KB |
| Rules | 50 |
| Nesting depth | 8 |
| YAML | Core schema only |
| Aliases / merge keys | Rejected |
| Custom tags | Rejected |
| Duplicate keys | Rejected |
| Unknown fields | Rejected |

Invalid policies are stored as invalid revisions for inspection but are never
active and never evaluated.

---

## 3. Trust levels

Trust describes what a repository wants. It is **not** authorization.

| Level | Meaning in Stage 11 | Effective permission |
| --- | --- | --- |
| Observe | Detect and record a recommendation; no action. | `observe` |
| Suggest | Recommend an action for approval; never execute. | `suggest` |
| Act with undo | Modeled and validated; capped. | `suggest` |
| Act | Modeled and validated; capped. | `suggest` |

Stage 11 sets `AUTONOMOUS_EXECUTION_ENABLED = false`. Every matched action
requires maintainer approval. `act` and `act_with_undo` are intentionally visible
in the result so a maintainer can see that the rule is capped, not silently
treated as `suggest`.

---

## 4. Hard safety invariants

These are evaluated independently of YAML:

1. The action must be in the registered action set.
2. The existing GitHub permission must be present (`issues: write`).
3. The action must support the resource type (issue vs pull request).
4. The repository must be available and the installation active.
5. Irreversible actions cannot satisfy `act_with_undo`.
6. Automatic execution is disabled in Stage 11.
7. Human approval is always required.
8. A policy cannot grant a permission, target another repository, or bypass
   idempotency/audit.
9. Invalid, missing, stale, or unavailable policy state cannot authorize
   evaluation or execution.
10. The database enforces `policy_evaluation.executed = false`.

Policy evaluation never imports or calls `createAction`, the outbox dispatcher,
or the worker. It only reads the existing action capability definitions and
stored installation permission map.

---

## 5. Deterministic evaluator

Input:

- validated policy configuration;
- exact policy revision;
- normalized resource context;
- Stage 10 quality, waiting, and relationship evidence;
- action registry;
- stored installation permissions;
- repository/installation availability;
- explicit evaluation timestamp.

Output per rule:

- rule id, description, index, enabled;
- status: `matched`, `not_matched`, `insufficient_evidence`, `blocked`, or
  `disabled`;
- matched conditions and details, including unavailable evidence as `null`;
- evidence references (finding code, waiting state, relationship key, labels),
  not duplicated finding bodies;
- configured trust;
- effective permission;
- execution eligibility: `none`, `maintainer_approval`, or `blocked`;
- proposed action, if configured;
- action safety details and blocked reasons;
- simulated flag;
- `executed: false`;
- policy revision id and schema version;
- human-readable reason.

Rules are evaluated in configuration order. Multiple matches are returned.
Conflicting proposed action types are reported; nothing is auto-selected.

`unknown` evidence is never converted to a negative match. If a condition cannot
be evaluated, the rule is `insufficient_evidence` when no other condition
definitively fails.

---

## 6. Shadow mode

`mode: shadow` evaluation:

1. evaluates current inbox items (bounded, default 25, max 50);
2. records the matched rules, evidence references, configured trust, effective
   permission, proposed action, and blocked reasons;
3. explicitly records `simulated` and `executed: false`;
4. creates no `MaintenanceAction`;
5. creates no outbox event;
6. sends no action-completion notification;
7. never calls GitHub.

An evaluation run has a stable id and optional idempotency key. Repeated requests
with the same key return the existing run. A manual run covers the current inbox
page, not the entire repository backlog. The page reports the scope and bounded
counts.

No background scheduler was added in Stage 11. Evaluation is an explicit,
bounded owner/admin request. This avoids unbounded scans and unexpected
processing while the policy layer is being validated.

---

## 7. Policy lifecycle and revisions

Each successful sync reads the default-branch commit and `.backtrack.yml`:

- `contentSha`: SHA-256 of the exact file source;
- `commitSha`: the default-branch commit read;
- `schemaVersion`, `mode`, `source`, `sourceBytes`;
- normalized `config` when valid;
- `errors` when invalid;
- `validationVersion`.

Revisions are immutable and content-addressed. Re-syncing the same content
reuses the revision. Historical evaluations always reference the revision that
produced them.

`RepositoryPolicy` tracks:

- `not_synced`, `valid`, `invalid`, `missing`, `permission_required`,
  `unavailable`;
- current revision and last valid revision;
- last sync and last error;
- source path and branch.

Missing file: status `missing`, current revision cleared, last valid retained.
Invalid file: status `invalid`, current invalid revision visible, last valid
retained. Missing permission: `permission_required`. GitHub/repository failure:
`unavailable`. None of these states are treated as permissive.

A policy older than 24 hours is marked stale in the UI. It can be inspected, but
automatic execution is already disabled in Stage 11.

---

## 8. API

```text
GET  /api/v1/workspaces/:organizationId/repositories/:repositoryId/policy
POST /api/v1/workspaces/:organizationId/repositories/:repositoryId/policy/sync
POST /api/v1/workspaces/:organizationId/repositories/:repositoryId/policy/validate
GET  /api/v1/workspaces/:organizationId/repositories/:repositoryId/policy/evaluations
POST /api/v1/workspaces/:organizationId/repositories/:repositoryId/policy/evaluate
```

- All routes require a session and verify membership.
- Sync and evaluation require workspace owner/admin.
- Validation and inspection are available to members.
- Evaluation requires a valid active policy, `mode: shadow`, an available
  repository, and an idempotency key.
- Evaluation history supports bounded `limit`/`offset` and optional `runId`.
- Error responses use the existing `ApiError` envelope and never include secrets.

Example evaluation result:

```json
{
  "ruleId": "stale-review",
  "status": "matched",
  "matched": true,
  "configuredTrust": "act",
  "effectivePermission": "suggest",
  "executionEligibility": "maintainer_approval",
  "proposedAction": { "type": "pull.close", "label": "Close pull request" },
  "simulated": true,
  "executed": false,
  "blockedReasons": [
    "Automatic execution is not enabled in Stage 11. The recommendation requires maintainer approval."
  ],
  "policyRevisionId": "rev_..."
}
```

---

## 9. Database

Additive migration `20261215130000_stage11_policy_shadow`:

| Table | Purpose |
| --- | --- |
| `repository_policy` | One current status per repository, current/last-valid revision, sync metadata. |
| `policy_revision` | Immutable content-addressed YAML revision, config, validation errors, commit SHA. |
| `policy_evaluation_run` | Bounded run, trigger, actor, idempotency key, aggregate counts, failure state. |
| `policy_evaluation` | Per-resource simulated result, rule-result JSON, explicit `executed = false`. |

Tenant safety:

- Composite repository foreign keys on every policy table.
- Composite issue foreign keys on evaluations.
- Composite revision/run references.
- `policy_evaluation.executed` is constrained to `false`.
- Indexes cover repository/time, revision, resource, and run lookups.

No GitHub credentials, tokens, or installation secrets are stored in policy
records. Raw YAML is bounded to 64 KB and contains repository configuration only.

---

## 10. UI

A new **Policy** tab appears inside the existing repository tabs. No primary
navigation item was added.

The page shows:

- policy status, mode, active/inactive, source, branch, freshness, revision, and
  permissions;
- a shadow-mode safety notice;
- validation errors;
- rule summaries and trust caps;
- immutable revision history;
- latest shadow run summary with explicit `0 executed`;
- recent evaluations with expandable per-rule results, evidence references, and
  blocked reasons;
- current and last-valid policy source in progressive disclosure.

Owners/admins can **Refresh from GitHub** and **Run shadow evaluation**.
Members can inspect. Buttons are disabled when the policy is invalid, inactive,
or disabled. The page uses existing tokens, typography, spacing, and hairline
structure; no metric cards or workflow builder were added.

---

## 11. Verification

- Policy schema unit tests: valid/invalid YAML, version, duplicate ids, unknown
  conditions/trust/actions, missing fields, action payloads, size, rule count,
  nesting, aliases/merge/custom tags, empty file.
- Evaluator unit tests: matching/nonmatching, multiple matches, conflicts,
  insufficient evidence, waiting age, relationships, determinism, explicit
  timestamp, disabled rules, revision changes.
- Safety unit tests: observe/suggest/act caps, unregistered actions, target
  mismatch, permission missing, unavailable repo/installation, irreversible
  actions, disabled mode.
- API integration tests: unsynced status, validation without persistence, valid
  revisions, member/admin authorization, bounded shadow evaluation, idempotency,
  permission-blocked actions, limits, history, revision preservation, invalid
  fail-closed, Contents permission requirement, and no action/outbox/executed
  records.
- Frontend tests: rule trust caps, empty history, simulated vs executed, blocked
  reasons.
- Browser verification at 1440×1000 and 390×844: valid policy, rules, empty
  history, shadow run, history, invalid policy, no overflow, no console errors,
  no failed requests.

Actual results:

- Backend: **331 tests pass** against disposable PostgreSQL 16 + Redis.
- Web: **23 tests pass**.
- Lint, typecheck, build, database validation, and migration status pass.
- Built-route smoke includes the protected policy route.

---

## 12. Limitations and deferred work

- Stage 11 executes no GitHub writes. `act`/`act_with_undo` are modeled and
  capped at `suggest`.
- Policy sync requires Contents: Read. Without it, the last known policy is
  inspectable but cannot be refreshed, and evaluation is blocked when inactive.
- Evaluation is manual and bounded to current inbox items, not a full-repository
  sweep and not a background scheduler.
- No visual policy editor; `.backtrack.yml` is the single source of truth.
- No AI-generated policy, no autonomous policy modification, no agent marketplace.
- No automatic issue closure, reviewer assignment, public comments, or merges.
- No cross-repository policy inheritance.
- No bulk approval workflow for simulated recommendations; Stage 12 can design
  graduated execution after this decision layer is proven reliable.
