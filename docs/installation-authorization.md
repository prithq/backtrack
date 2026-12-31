# GitHub installation authorization

## Who can connect an installation

The old setup callback combined an opaque workspace state with a lookup made
as the GitHub App. That lookup established that the app could see the
installation. It did not establish the human's authority to share repositories
with a workspace. The old completion check also allowed a demoted member.

A connection now requires all of the following.

1. The same live Better Auth session, a single linked GitHub identity and
   current Backtrack owner or admin membership in the initiating workspace.
2. Fresh GitHub App user authorization. The numeric ID from `GET /user` must
   match that linked account. Email, login name and ordinary sign-in alone
   are insufficient.
3. Matching installation, app, target type and numeric account IDs from the
   app-authenticated installation lookup and the user's paginated
   `GET /user/installations`. Suspended installations fail verification.
4. For a personal installation the user must own that account. For an
   organization, `GET /orgs/{org}/memberships/{username}` with the user token
   must return `state=active`, `role=admin` and matching user and organization IDs.
   This is GitHub's organization owner role. Repository admins, collaborators,
   ordinary members and pending owners cannot grant access.

The [setup URL](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/about-the-setup-url)
is untrusted. [Installation visibility](https://docs.github.com/en/rest/apps/installations#list-app-installations-accessible-to-the-user-access-token)
also includes repository collaborators. The additional
[organization membership check](https://docs.github.com/en/rest/orgs/members#get-organization-membership-for-a-user)
enforces Backtrack's stricter sharing policy.

## Operator setup

- Configure Better Auth GitHub sign-in with `GITHUB_CLIENT_ID` and
  `GITHUB_CLIENT_SECRET`. Register its callback at the API origin under
  `/api/auth/callback/github`. Use an account linked to GitHub. A password-only
  session without this link cannot connect repositories.
- Configure the repository GitHub App ID, slug, private key and webhook secret.
  Supply that same app's `GITHUB_APP_CLIENT_ID` and `GITHUB_APP_CLIENT_SECRET`
  for the [user authorization flow](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app).
  Grant **Members (read)** for organizations. Existing installations may need
  their owner to approve this permission. Keep existing repository permissions.
- Set the app setup URL to the public API origin plus
  `/api/v1/github/installations/callback` and the app's OAuth callback URL to
  the API origin plus `/api/v1/github/installations/authorize`. Use the separate
  setup redirect, with automatic user authorization during installation off.
  Backtrack initiates the OAuth leg itself. Keep the webhook endpoint separate.
- Configure `BETTER_AUTH_URL` for the externally reachable API origin and
  `FRONTEND_URL` for the web origin. Use HTTPS in production and allow the
  session cookie on top-level GitHub redirects. Omit callback query strings
  from proxy access logs, analytics and error reporting.

## Flow and failure behavior

Start from workspace settings. New installations use a setup state and then a
distinct OAuth state. **Verify with GitHub** starts directly with the locally
scoped installation ID. The server binds both legs to the workspace, actor,
session hash and GitHub ID. The OAuth leg also binds the exact installation.
States use 256 random bits, hashed storage, one conditional claim per leg and
one ten-minute deadline. Old states without proof bindings fail closed.

OAuth uses PKCE S256. The server exchanges the code in a POST body, uses the
temporary user token in memory and discards it. This flow does not persist
access or refresh tokens. Protocol state and the temporary code travel on
redirects. Result pages carry only a display status and confer no authority.

Single-use claims commit before remote work. No database transaction waits
for GitHub. At commit the server locks and checks membership, linked account
and unexpired session rows, verifies the deadline and conditionally updates
the installation version read before verification. The unique GitHub
installation ID prevents concurrent cross-workspace ownership. Reconnection
and repository restoration commit together. No sync or maintenance intent
is created by verification. On errors restart from settings. Failed proof
does not transfer, delete or newly verify any association.

## Migration and lifecycle

Stop old API and worker processes before applying
`20261216160000_installation_authority`. Deploy compatible API, worker and web
builds together. An old process cannot enforce the new boundary. Do not roll
back to old readers while unverified data exists.

All existing links begin with null verification. Original ownership,
repositories, issues, pull requests and audit records stay in PostgreSQL.
Admins can see account-level connection information for reauthorization.
The server filters repository-backed reads before aggregation and pagination.
In mixed workspaces, unscoped snapshots, workspace-wide saved views and
notification operations reporting/recovery are conservatively restricted
while any link is unverified. Use the scoped database client for new
repository reads and check any nested or JSON relationships independently.

- A successful proof records the verification time, Backtrack actor ID,
  GitHub actor ID and installation account ID. The original connector remains.
  This records a point-in-time sharing decision. Later loss of that user's
  role does not automatically disconnect a workspace.
- Suspension blocks GitHub operations and preserves verified history.
  Unsuspension requires an existing verified suspended link. Permission
  updates refresh capabilities and never confer verification.
- Deletion or explicit disconnect clears verification and preserves history.
  A creation webhook cannot restore that link. Reconnect the same numeric
  installation with fresh human proof. A changed numeric account identity
  cannot replace the pinned owner. A login rename alone is harmless.
- A new installation ID requires a new proof and cannot take over existing
  repository history. Conflicting prior associations require manual review.
- Supported deliveries for unverified links are acknowledged without storing
  their private payloads. After verification, reconcile repositories and
  request a fresh sync to cover the gap. No automatic historical backfill runs.
- Previously queued work is checked against current verification. Old mutation
  requests predating verification are held without changing the recorded
  outcome. Reauthorization alone must not trigger replay. Review pending,
  stale and unknown outcomes against GitHub before any explicit recovery.
  The existing recovery API only accepts its existing eligible states.
  Held pending actions may require operator review. Never retry blindly.

GitHub and PostgreSQL cannot share a transaction. A remote role can change
after the last check, and an already transmitted request may still finish
after revocation. Preserve ambiguous mutation outcomes. Previously delivered
browser content cannot be recalled. Reload existing sessions after rollout.
