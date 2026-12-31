import { createHash, createHmac } from "node:crypto";
import { Octokit } from "@octokit/rest";
import { z } from "zod";
import { env } from "@backtrack/config";
import { ApiError } from "../errors.js";
import { githubApp } from "./app.js";

const unavailable = () => new ApiError(503, "GITHUB_UNAVAILABLE",
  "GitHub authorization is unavailable. Check the app configuration and try again.");
const denied = () => new ApiError(403, "FORBIDDEN",
  "Verify with the linked GitHub account. Only the account owner or an active organization owner can connect this installation.");

export function authorizationConfig() {
  const clientId = env.GITHUB_APP_CLIENT_ID;
  const secret = env.GITHUB_APP_CLIENT_SECRET;
  if (!clientId || !secret || !githubApp) throw unavailable();
  return {
    clientId, secret,
    redirect: new URL("/api/v1/github/installations/authorize", env.BETTER_AUTH_URL).href
  };
}

// Derive the PKCE verifier server-side. Only the challenge goes to the browser.
const verifier = (state: string) => createHmac("sha256", authorizationConfig().secret)
  .update("installation-pkce:" + state).digest("base64url");

export function authorizationUrl(state: string) {
  const { clientId, redirect } = authorizationConfig();
  const url = new URL("https://github.com/login/oauth/authorize");
  url.search = new URLSearchParams({
    client_id: clientId, redirect_uri: redirect, state,
    code_challenge_method: "S256",
    code_challenge: createHash("sha256").update(verifier(state)).digest("base64url")
  }).toString();
  return url.href;
}

const id = z.number().int().positive();
const identity = z.object({ id, login: z.string().min(1) });
const installation = z.object({
  id, app_id: id, account: identity, target_type: z.enum(["User", "Organization"]),
  suspended_at: z.null(), permissions: z.record(z.string(), z.string())
});
const membership = z.object({
  state: z.literal("active"), role: z.literal("admin"),
  user: identity, organization: identity
});

export interface AuthorityClient {
  user(): Promise<unknown>;
  installation(id: number): Promise<unknown>;
  accessible(id: number): Promise<unknown>;
  membership(org: string, login: string): Promise<unknown>;
}

export async function githubAuthorityClient(code: string, state: string): Promise<AuthorityClient> {
  const { clientId, secret, redirect } = authorizationConfig();
  const response = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(10000),
    headers: { Accept: "application/json" },
    body: new URLSearchParams({
      client_id: clientId, client_secret: secret, code,
      redirect_uri: redirect, code_verifier: verifier(state)
    })
  });
  if (!response.ok) throw unavailable();
  const token = z.object({ access_token: z.string().min(1) }).safeParse(await response.json());
  if (!token.success) throw denied();
  const client = new Octokit({ auth: token.data.access_token, request: { timeout: 10000 },
    log: { debug() {}, info() {}, warn() {}, error() {} } });
  return {
    user: async () => (await client.rest.users.getAuthenticated()).data,
    installation: async (id) => (await githubApp!.octokit.rest.apps.getInstallation({ installation_id: id })).data,
    accessible: async (id) => {
      for await (const page of client.paginate.iterator(client.rest.apps.listInstallationsForAuthenticatedUser, { per_page: 100 })) {
        const match = page.data.find((entry) => entry.id === id);
        if (match) return match;
      }
      return null;
    },
    membership: async (org, username) =>
      (await client.rest.orgs.getMembershipForUser({ org, username })).data
  };
}

export async function proveAuthority(
  code: string, state: string, installationId: bigint, userId: bigint,
  connect = githubAuthorityClient
) {
  try {
    const client = await connect(code, state);
    const user = identity.parse(await client.user());
    if (BigInt(user.id) !== userId) throw denied();
    const number = id.parse(Number(installationId));
    const app = installation.safeParse(await client.installation(number));
    const access = installation.safeParse(await client.accessible(number));
    if (!app.success || !access.success) throw denied();
    const target = app.data;
    if (target.id !== number || target.app_id !== Number(env.GITHUB_APP_ID) ||
        access.data.id !== number || access.data.app_id !== target.app_id ||
        access.data.target_type !== target.target_type ||
        access.data.account.id !== target.account.id) throw denied();

    if (target.target_type === "Organization") {
      const owner = membership.safeParse(await client.membership(target.account.login, user.login));
      if (!owner.success || owner.data.user.id !== user.id ||
          owner.data.organization.id !== target.account.id) throw denied();
    } else if (target.account.id !== user.id) throw denied();

    return {
      accountType: target.target_type === "Organization" ? "ORGANIZATION" as const : "USER" as const,
      accountLogin: target.account.login, verifiedAccountId: BigInt(target.account.id),
      verifiedGithubUserId: userId, permissions: target.permissions
    };
  } catch (error) {
    // Never pass token-bearing request objects or upstream bodies to the logger.
    if (error instanceof ApiError) throw error;
    if (error instanceof Error && "status" in error && [401, 403, 404].includes(Number(error.status))) throw denied();
    throw unavailable();
  }
}
