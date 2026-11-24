import { App } from "@octokit/app";
import { Octokit } from "@octokit/rest";

import { env } from "@backtrack/config";
import { logger } from "@backtrack/logger";

export type InstallationOctokit = Octokit;

/**
 * Normalizes a PEM private key that may have been stored with literal `\n`
 * escape sequences (common when a key is pasted into a single-line env var).
 */
const normalizePrivateKey = (key: string): string =>
  key.replace(/\\n/g, "\n").trim();

export interface GitHubAppCredentials {
  appId: number;
  privateKey: string;
}

const readCredentials = (): GitHubAppCredentials | null => {
  const rawAppId = env.GITHUB_APP_ID?.trim();
  const rawPrivateKey = env.GITHUB_PRIVATE_KEY?.trim();

  if (!rawAppId || !rawPrivateKey) {
    return null;
  }

  const appId = Number(rawAppId);
  if (!Number.isSafeInteger(appId) || appId <= 0) {
    logger.error(
      { configuredAppId: rawAppId },
      "GITHUB_APP_ID is not a positive integer; GitHub App features are disabled"
    );
    return null;
  }

  return { appId, privateKey: normalizePrivateKey(rawPrivateKey) };
};

const credentials = readCredentials();

/**
 * The GitHub App is optional in development. When credentials are missing the
 * application still boots; endpoints that need GitHub return a 503 instead of
 * crashing the process.
 */
export const githubApp: App<{ Octokit: typeof Octokit }> | null = credentials
  ? new App({
      appId: credentials.appId,
      privateKey: credentials.privateKey,
      Octokit
      // Webhooks are Part 3. No secret is wired up yet.
    })
  : null;

export const isGitHubAppConfigured = (): boolean => githubApp !== null;

export const isGitHubAppSlugConfigured = (): boolean =>
  Boolean(env.GITHUB_APP_SLUG?.trim());

/**
 * Builds the GitHub App installation URL, encoding our signed state token.
 * GitHub appends `installation_id` and `setup_action` to this URL on redirect.
 */
export const buildInstallationUrl = (state: string): string | null => {
  const appSlug = env.GITHUB_APP_SLUG?.trim();

  if (!githubApp || !appSlug) {
    return null;
  }

  const url = new URL(`https://github.com/apps/${appSlug}/installations/new`);
  url.searchParams.set("state", state);

  return url.toString();
};

const isNotFoundError = (error: unknown): boolean => {
  if (typeof error !== "object" || error === null || !("status" in error)) {
    return false;
  }

  return (error as { status?: unknown }).status === 404;
};

/**
 * Creates an installation-scoped client. Installation access tokens are minted
 * by Octokit from the App JWT and never leave the server.
 */
export const getInstallationOctokit = async (
  installationId: number
): Promise<InstallationOctokit | null> => {
  if (!githubApp) {
    return null;
  }

  try {
    return await githubApp.getInstallationOctokit(installationId);
  } catch (error) {
    if (isNotFoundError(error)) {
      return null;
    }

    throw error;
  }
};

export interface GitHubInstallationDetails {
  installationId: bigint;
  accountLogin: string;
  accountType: "USER" | "ORGANIZATION";
  /** Permission map reported by the GitHub App installation. */
  permissions: Record<string, string>;
}

/**
 * Verifies an installation against the GitHub App API. A client-supplied
 * installation id is never trusted without this lookup.
 */
export const fetchInstallationDetails = async (
  installationId: number
): Promise<GitHubInstallationDetails | null> => {
  if (!githubApp) {
    return null;
  }

  try {
    const { data } = await githubApp.octokit.rest.apps.getInstallation({
      installation_id: installationId
    });

    const account = data.account;

    if (!account || !("login" in account)) {
      return null;
    }

    const permissions: Record<string, string> = {};

    for (const [key, value] of Object.entries(data.permissions ?? {})) {
      if (typeof value === "string") {
        permissions[key] = value;
      }
    }

    return {
      installationId: BigInt(data.id),
      accountLogin: account.login,
      // GitHub only ever returns "User" or "Organization" here.
      accountType:
        data.target_type === "Organization" ? "ORGANIZATION" : "USER",
      permissions
    };
  } catch (error) {
    if (isNotFoundError(error)) {
      return null;
    }

    throw error;
  }
};

export interface NormalizedRepository {
  githubRepositoryId: bigint;
  name: string;
  fullName: string;
  ownerLogin: string;
  defaultBranch: string;
  isPrivate: boolean;
  isArchived: boolean;
  htmlUrl: string;
}

/**
 * Lists every repository the installation can access, following pagination.
 * Returns normalized records; no database writes happen here.
 */
export const listInstallationRepositories = async (
  installationId: number
): Promise<NormalizedRepository[]> => {
  const octokit = await getInstallationOctokit(installationId);

  if (!octokit) {
    return [];
  }

  const repositories: NormalizedRepository[] = [];

  // `GET /installation/repositories` is a flattened pagination endpoint:
  // each page yields the repository array itself, not `{ repositories }`.
  for await (const page of octokit.paginate.iterator(
    octokit.rest.apps.listReposAccessibleToInstallation,
    { per_page: 100 }
  )) {
    for (const repository of page.data) {
      repositories.push({
        githubRepositoryId: BigInt(repository.id),
        name: repository.name,
        fullName: repository.full_name,
        ownerLogin: repository.owner.login,
        defaultBranch: repository.default_branch ?? "main",
        isPrivate: repository.private,
        isArchived: repository.archived ?? false,
        htmlUrl: repository.html_url
      });
    }
  }

  return repositories;
};
