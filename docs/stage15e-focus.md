# Contributor care and focused sessions

Today offers a private ten-minute plan across the workspace. Project detail can start a plan for one project. Any active plan takes precedence across these entry points. The existing queue, saved views and loaded-item review remain independently usable. Queue filters apply to that queue. The session explicitly shows its own scope.

## Evidence and selection

The care/v1 reading uses server time and the inbox's existing attention rules. It scans the first 100 active, available, unarchived projects by local ID under active, undeleted installations, then the oldest 500 open issues and 500 open pull requests across that scope, breaking ties by local ID. It reads one extra row per limit to detect truncation. Closed, deleted and merged work is excluded. A missing full sync, dirty or absent review sync or truncation marks partial coverage. All readings describe stored observations and may lag GitHub.

One conversation uses one local issue ID, including pull requests. The reading preserves the attention severity, age, kind, project name, number and ID ordering. It honors personal inbox deferral expiry and dismissal reconsideration. The first five distinct active items become the plan. No diversity adjustment displaces urgent work. The opening timestamp determines the under-14, 14–29 and 30+ day bands and oldest observation. Request duration, response obligation and maintainer identity remain unknown.

The reading surfaces unassigned, security-labelled and inactive issues and long-open drafts. Only non-draft PRs meeting the existing seven-day attention threshold with a stored reviewer request enter the requested-review count. The person requested might have reviewed before. Requests may be outdated and do not establish a project policy. More than 100 requests on one PR excludes that review candidate and marks coverage partial. No authorship, contributor history, reputation or comment interpretation enters ranking.

The current task exposes a next step and the recorded timestamps. Its revision binds the source timestamps, title, repository, conversation, rules, severity, labels, assignees and reviewer request identities. The server recomputes eligibility on inspection and transition. A changed task hides prior details. Missing access, closure, dismissal, deferral and displacement from the scan window can all make a task unavailable. Continue records that fact without substituting another task.

## Private state

GET /api/v1/workspaces/:organizationId/inbox/focus accepts optional repositoryId and never writes. POST to the same path requires a workspace member. The additive focus_session table stores one bounded JSON array of IDs, evidence revisions and dispositions. Each plan starts on creation, with a ten-minute goal. A member foreign key removes private history when membership is deleted. Repository deletion leaves the plan and personal decisions intact without storing titles, bodies or outputs. A member/start index supports recent history. The unique workspace/user/active key reserves true for one active session and uses SQL NULL for terminal history.

A transaction advisory lock serializes commands per workspace and user. Start includes the previous session ID or null. Concurrent starts converge and late replays cannot silently reopen finished plans. Resume is a read. Progress includes the session ID and one-based position. Duplicate completed positions are inert. Future positions and another member's IDs fail. Review and skip advance locally. Defer writes the existing 24-hour inbox decision atomically. The last disposition completes a session. Finish early and abandon keep all previous decisions and the remaining count. Elapsed time uses persisted start and end times. The browser timer has no authority to end a session.

The latest recorded action on a current item can be pending, failed, uncertain or successful. A terminal summary freezes the count of the user's successful actions requested and completed during the session on selected targets. This is a time-window observation, without claiming causality or resolution. Existing queue details remain the authorized place for action confirmation. No new action, GitHub request, inference or scheduled job runs here.

## Intelligence boundaries and tests

The existing inbox detail and Contributions links expose deterministic intelligence. Gate, relationships, briefings and draft replies still use separate, explicit synthetic previews. Sample numbers cannot identify synchronized conversations. A sample never supplies facts for a session, even when numbers match. Draft edits remain in the existing editor. There is no prepared-reply event attributable to a synchronized item.

Run the server integration suite on disposable PostgreSQL and Redis. The care tests exercise priority and deduplication across 16 orderings. The inbox integration suite includes care-eval/v1 with eight independently annotated items, age bands, a 501-row truncation control, reviewer requests, concurrent commands and lifecycle invalidation. These deterministic checks measure workflow behavior only.
