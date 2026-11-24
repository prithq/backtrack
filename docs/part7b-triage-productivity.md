# Part 7B — Triage Productivity

**Status:** implemented on `feat/triage-productivity`, pending review. No
notifications, AI, review actions, merges, comments, or destructive operations
are included.

---

## 1. Scope

Part 7B extends the Part 7A write-safe action foundation with:

- **Saved views** — reusable, named, personal or workspace-shared issue and
  pull-request configurations, including filters, sorting, selected
  repositories, editing, duplication, deletion, navigation, and a default view.
- **Workspace action history** — one audit view across authorized repositories,
  with filtering, pagination, action detail, linked reversals, and undo
  availability.
- **Action completion experience** — a persisted browser-side watcher that
  survives refresh and navigation, polls only non-terminal actions, and stops at
  terminal states.
- **Bulk triage** — preview and execution of close/reopen, assign/unassign, and
  add/remove label across selected issues, reusing the Part 7A action pipeline
  per target.

---

## 2. Architecture

```
Saved views API ── SavedView / SavedViewDefault (PostgreSQL)
Workspace history API ── MaintenanceAction (existing Part 7A audit table)
Bulk preview/execute API ── existing per-action validation + createAction
Action completion ── browser localStorage identifiers + shared polling module
```

No new queue, worker, transport, or duplicate audit system was introduced.

### Implementation order

1. Saved-view schema, service, routes, tests.
2. Workspace action history and detail.
3. Bulk preview/execution reusing `createAction`.
4. Frontend saved-view bar/manager, history, bulk selection, action watcher.
5. Documentation and full verification.

---

## 3. Saved views

### 3.1 Data model

`SavedView`:

- `organizationId` + owner user,
- name (1–80), optional description (≤500),
- surface: `ISSUES` or `PULL_REQUESTS`,
- visibility: `PERSONAL` or `WORKSPACE`,
- optional `repositoryId` for repository-scoped views; null means workspace-wide,
- validated JSON `filters`,
- timestamps.

`SavedViewDefault`:

- one row per `(organizationId, userId, surface)`,
- points at an accessible view,
- deleted when the view is deleted.

Filters:

```json
{
  "state": "open",
  "search": "flaky",
  "label": "security",
  "author": "mira",
  "assignee": "dana",
  "draft": "false",
  "base": "main",
  "repositoryIds": ["repo_1", "repo_2"],
  "sort": "created_asc"
}
```

Issue and pull-request filters are separate strict schemas. Unknown keys are
rejected; repository ids are verified against the workspace before storage.
`repositoryIds` on a repository-scoped view is normalised to that repository.
`sort` is one of `updated_desc`, `created_desc`, `created_asc`; the underlying
issue/PR list APIs now accept the same `sort` value.

### 3.2 Authorization

- Personal views are visible only to their owner.
- Workspace views are readable by every member.
- The owner can edit/delete their view.
- A workspace owner/admin may edit/delete a shared view.
- Duplicating any accessible view creates a personal copy owned by the caller.
- Defaults are per member and per surface; setting a default does not change
  another member's default.
- Cross-workspace repository ids are rejected with 400.

### 3.3 Navigation

- A saved-view bar appears on workspace and repository issue/PR pages.
- Selecting a chip applies its filters through URL query parameters; the URL
  remains the source of truth.
- Workspace pages redirect to the member's default view when opened with no
  query parameters.
- `/views` is the management page: open, edit name/description/visibility,
  update filters from the current page, duplicate, set/clear default, delete.
- Saving a view captures the current surface filters, selected repositories, and
  sort.

### 3.4 API

```text
GET    /api/v1/workspaces/:organizationId/saved-views?surface=issues|pull_requests&repositoryId=
POST   /api/v1/workspaces/:organizationId/saved-views
GET    /api/v1/workspaces/:organizationId/saved-views/:viewId
PATCH  /api/v1/workspaces/:organizationId/saved-views/:viewId
DELETE /api/v1/workspaces/:organizationId/saved-views/:viewId
POST   /api/v1/workspaces/:organizationId/saved-views/:viewId/duplicate
PUT    /api/v1/workspaces/:organizationId/saved-views/:viewId/default
DELETE /api/v1/workspaces/:organizationId/saved-views/:viewId/default
```

`GET` list returns:

```json
{
  "items": [{
    "id": "...", "name": "Critical issues", "description": "...",
    "surface": "issues", "visibility": "workspace",
    "repository": null,
    "filters": { "state": "open", "sort": "created_asc" },
    "owner": { "id": "...", "name": "Priya" },
    "isDefault": true, "canEdit": true, "canDelete": true,
    "createdAt": "...", "updatedAt": "..."
  }],
  "defaultViewId": "..."
}
```

Errors: 400 validation/foreign repository, 401 no session, 403 edit forbidden,
404 inaccessible view.

---

## 4. Workspace action history

Reuses `MaintenanceAction`; no second audit table.

### API

```text
GET /api/v1/workspaces/:organizationId/actions
    ?repositoryId=&targetNumber=&status=pending|running|succeeded|failed
    &action=issue.close|...&targetType=issue|pull_request
    &actorUserId=&createdFrom=ISO&createdTo=ISO&limit=25&offset=0
GET /api/v1/workspaces/:organizationId/actions/:actionId
POST /api/v1/workspaces/:organizationId/actions/:actionId/undo
```

List response includes `items`, `hasMore`, and `total`. One query loads actions
with repository and actor snapshots; one query resolves reversal links. There is
no per-row lookup.

The page shows repository, target, action, actor, status, created/completed time,
failure reason, and undo availability. Filters cover repository, actor, action,
status, target type, and a creation-date range. The detail page shows the full audit record,
result, error, target link, linked reversal, and recent actions for the same
conversation. Undo is a new audited action via the Part 7A primitives.

---

## 5. Action completion experience

Part 7A polled inside the open dialog. Part 7B adds a shared browser watcher:

- Only action identifiers and display metadata are persisted in localStorage,
  keyed by user id.
- Pending/running actions are polled every four seconds.
- Succeeded/failed actions are never polled; they disappear from storage after
  two minutes.
- Browser refresh, navigation, and new tabs resume from the persisted entries.
- Network failures keep the last known state and show “status unavailable,
  retrying”; they never report a false success.
- A successful terminal transition triggers one server refresh.
- The top bar shows an **Actions** indicator with pending count, recent statuses,
  and a link to the affected GitHub resource.
- The action detail page subscribes to the same watcher instead of creating a
  second polling loop.
- Local repository state can still lag until the GitHub webhook arrives; the UI
  says so and never fabricates the new state.

No SSE/WebSocket transport was added.

---

## 6. Bulk triage

### Supported

- Close issues
- Reopen issues
- Assign issues
- Unassign issues
- Add label
- Remove label

Maximum 20 unique targets per request. Pull requests, merges, reviews, comments,
and destructive operations are excluded.

### Preview

`POST .../repositories/:repositoryId/actions/bulk/preview` loads the repository,
permission, and all selected issues once, then validates each target with the
same `validateAction` rules as a single action. It returns:

```json
{
  "action": "issue.close",
  "items": [{
    "number": 101, "status": "eligible", "reason": null, "currentState": "open"
  }],
  "summary": { "eligible": 2, "skipped": 1, "rateLimitRemaining": 28 }
}
```

Skip reasons include not found, wrong target type (PR), invalid state, and stale
state.

### Execution

`POST .../actions/bulk` requires `Idempotency-Key`. It:

1. Re-runs the assessment.
2. Confirms `issues: write`.
3. Checks the remaining per-user budget.
4. Calls the existing `createAction` for each eligible target with a derived
   idempotency key `bulk-key:number`.
5. Records skipped targets and per-target failures without aborting successful
   ones.
6. Returns queued, replayed, and skipped results separately.

Successful operations are not automatically undone when another target fails.
The worker still executes each action independently and the existing per-action
rate limiting, stale checks, permission checks, retries, and audit remain in
force. After execution, skipped targets can be re-selected for a fresh preview;
this never bypasses validation and never silently retries permanent failures.

```json
{
  "action": "issue.close",
  "items": [{
    "number": 101, "status": "queued", "actionId": "...", "action": { },
    "reason": null
  }],
  "summary": { "queued": 2, "replayed": 0, "skipped": 1 }
}
```

### UI

Repository issue tables gain row checkboxes, a bulk action bar, and a
confirmation dialog. The dialog shows eligible/skipped counts and reasons before
execution, then reports queued/replayed/skipped after. Queued actions register
in the shared completion watcher.

---

## 7. Database changes

Migration `20261124065656_part7b_saved_views`:

- enums `SavedViewSurface`, `SavedViewVisibility`
- `saved_view` table with organization/owner FKs, optional repository FK,
  validated JSON filters, visibility, timestamps
- `saved_view_default` table with unique `(organizationId, userId, surface)`

Additive only. No existing row is modified or deleted. No new migration was
applied to the shared remote database. All nine migrations were applied from
scratch to a disposable PostgreSQL instance for verification.

Deployment follows the Part 6 procedure after the earlier pending migrations;
this migration has no data backfill or destructive step.

---

## 8. Security and correctness

- Workspace membership is required on every saved-view, action-history, and bulk
  route.
- Saved-view list queries constrain organization, visibility, and owner in one
  query; repository and filter ids are verified.
- Personal views never appear in another member's list.
- Shared-view edit/delete checks owner or workspace owner/admin role.
- Workspace history is constrained by organization; repository filter is
  optional but the action rows themselves are tenant-scoped.
- Bulk targets are loaded by `(organizationId, repositoryId, number)`; no target
  from another workspace can be selected.
- Bulk idempotency is derived per target, so retrying the same bulk key cannot
  queue duplicates.
- Rate budget is checked before the loop and again by each individual action.
- Action status and reversal logic remain the Part 7A implementation.
- No new secrets or user-controlled SQL.

---

## 9. Tests and verification

Added:

- `test/saved-views.test.ts` — personal/shared visibility, owner/admin edit
  rules, duplicate, default per member, delete/default cascade, filter
  persistence, malformed filters, cross-workspace repository rejection.
- Extended `test/actions-api.test.ts` — workspace history list/detail filters,
  bulk preview eligibility and skip reasons, bulk queue/replay/partial skips,
  rate limiting.
- Browser checks at 1440px and 390px: default-view redirect, saved-view chips,
  bulk selection/preview/execution, refresh/navigation during pending actions,
  simulated terminal transition, action history/detail, views management, no
  horizontal overflow, no console errors.

Commands run:

```bash
pnpm lint
pnpm typecheck
pnpm build
pnpm --filter @backtrack/web test
pnpm --filter @backtrack/server test:unit
TEST_DATABASE_URL=... TEST_REDIS_URL=... REQUIRE_INTEGRATION=1 \
  pnpm --filter @backtrack/server test:integration   # 206 tests
node scripts/smoke-routes.mjs
```

CI runs the same matrix with PostgreSQL and Redis, applying all migrations to a
disposable database first.

---

## 10. Known limitations

1. Saved-view editing changes metadata and can update filters from the active
   view, but there is no standalone filter builder on the management page.
2. Workspace issue/PR pages still read a bounded page per repository before
   merging; saved views do not bypass that bound.
3. Default-view redirect applies to workspace issue/PR pages only.
4. Bulk actions are limited to 20 issues and issue targets; no pull requests.
5. Bulk execution is partial by design; per-target outcomes are shown, and
   skipped items can be re-previewed, but there is no all-or-nothing mode or
   automatic transient retry.
6. Browser completion watcher is per browser profile; another device does not
   see the local activity list until it opens action history.
7. Action terminal cleanup is two minutes and not user-configurable.
8. Repository local state still depends on webhook delivery; action completion
   does not mean every list has re-synchronized.
9. No action-history export, retention policy, notifications, or saved-view
   sharing links beyond workspace membership.
10. Review actions, merges, comments, AI, and notifications remain out of scope.

---

## 11. Recommended next phase

**Part 7C — review and notification contracts** only after explicit product
sign-off:

1. Decide whether `pull_requests: write` review actions are in scope, with a
   confirmation/audit model for non-reversible review events.
2. Notification transport (SSE or digest) for action completion.
3. Saved-view defaults and filter editing refinements.
4. Bulk partial-failure retry for only the failed/skipped targets.
5. Action/audit retention policy.

AI and the future agent platform remain separate, later phases.
