import { App } from "@octokit/app";
import { Octokit } from "@octokit/rest";

import { env } from "@backtrack/config";
import { logger } from "@backtrack/logger";

/**
 * GitHub App credential handling.
 *
 * The worker is a separate process from the API and cannot share the server's
 * in-memory client, so this module builds the App from the same validated
 * environment configuration. The API keeps its own Part 2 instance; both use
 * identical parsing rules so a key that works in one process works in the other.
 */

/** Normalizes a PEM that may contain literal `\n` escapes from a single-line env. */
export const normalizePrivateKey = (key: string): string =>
  key.replace(/\\n/g, "\n").trim();

export interface GitHubAppCredentials {
  appId: number;
  privateKey: string;
}

export const readGitHubAppCredentials = (): GitHubAppCredentials | null => {
  const rawAppId = env.GITHUB_APP_ID?.trim();
  const rawPrivateKey = env.GITHUB_PRIVATE_KEY?.trim();

  if (!rawAppId || !rawPrivateKey) {
    return null;
  }

  const appId = Number(rawAppId);

  if (!Number.isSafeInteger(appId) || appId <= 0) {
    logger.error(
      { configuredAppId: rawAppId },
      "GITHUB_APP_ID is not a positive integer; GitHub features are disabled"
    );
    return null;
  }

  return { appId, privateKey: normalizePrivateKey(rawPrivateKey) };
};

const credentials = readGitHubAppCredentials();

/**
 * Optional in development: a missing App disables only the features that need
 * GitHub, never process startup.
 */
export const githubApp: App<{ Octokit: typeof Octokit }> | null = credentials
  ? new App({
      appId: credentials.appId,
      privateKey: credentials.privateKey,
      Octokit
    })
  : null;

export const isGitHubAppConfigured = (): boolean => githubApp !== null;

/** Webhook secret, required for signature verification when present. */
export const getWebhookSecret = (): string | null =>
  env.GITHUB_WEBHOOK_SECRET?.trim() || null;

/**
 * Installation-scoped client factory suitable for `GitHubClientDeps`.
 * Returns null when the App is unconfigured or the installation is gone.
 */
export const getInstallationOctokitForApp = async (
  installationId: number
): Promise<Octokit | null> => {
  if (!githubApp) {
    return null;
  }

  try {
    return await githubApp.getInstallationOctokit(installationId);
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "status" in error &&
      (error as { status?: unknown }).status === 404
    ) {
      return null;
    }

    throw error;
  }
};
