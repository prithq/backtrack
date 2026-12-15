import { getInstallationOctokit } from "../github/app.js";
import { POLICY_MAX_BYTES } from "./schema.js";

export type PolicyFileFetch =
  | {
      status: "found";
      source: string;
      commitSha: string;
      blobSha: string;
      bytes: number;
    }
  | { status: "missing"; commitSha: string; message: string }
  | { status: "too_large"; commitSha: string; bytes: number; message: string }
  | { status: "permission_required"; message: string }
  | { status: "unavailable"; message: string };

export interface PolicyRepositoryContext {
  ownerLogin: string;
  name: string;
  defaultBranch: string;
  githubInstallationId: bigint;
}

const contentPermission = (
  permissions: Record<string, string> | null
): boolean =>
  permissions?.contents === "read" || permissions?.contents === "write";

export const canReadRepositoryContents = (
  permissions: Record<string, string> | null
): boolean => contentPermission(permissions);

const statusOf = (error: unknown): number | null => {
  if (typeof error !== "object" || error === null || !("status" in error)) {
    return null;
  }
  const value = (error as { status?: unknown }).status;
  return typeof value === "number" ? value : null;
};

/**
 * Reads `.backtrack.yml` from the default branch at an exact commit.
 *
 * No write is performed. Missing permission is reported as a closed state and
 * never treated as an empty/permissive policy.
 */
export const fetchRepositoryPolicyFile = async (
  repository: PolicyRepositoryContext,
  permissions: Record<string, string> | null
): Promise<PolicyFileFetch> => {
  if (!contentPermission(permissions)) {
    return {
      status: "permission_required",
      message:
        "The GitHub App needs Contents: Read to read .backtrack.yml. The last known policy remains visible but cannot be applied to new evaluations."
    };
  }

  const octokit = await getInstallationOctokit(
    Number(repository.githubInstallationId)
  );
  if (!octokit) {
    return {
      status: "unavailable",
      message: "The GitHub App client is not configured or the installation is unavailable."
    };
  }

  let commitSha: string;
  try {
    const branch = await octokit.rest.repos.getBranch({
      owner: repository.ownerLogin,
      repo: repository.name,
      branch: repository.defaultBranch
    });
    commitSha = branch.data.commit.sha;
  } catch (error) {
    const status = statusOf(error);
    if (status === 404) {
      return {
        status: "unavailable",
        message: `The default branch "${repository.defaultBranch}" could not be read.`
      };
    }
    if (status === 403 || status === 401) {
      return {
        status: "permission_required",
        message: "GitHub denied the repository read. Check the installation permissions."
      };
    }
    return {
      status: "unavailable",
      message:
        error instanceof Error
          ? `The policy file could not be read: ${error.message}`
          : "The policy file could not be read."
    };
  }

  try {
    const response = await octokit.rest.repos.getContent({
      owner: repository.ownerLogin,
      repo: repository.name,
      path: ".backtrack.yml",
      ref: commitSha
    });

    if (Array.isArray(response.data) || response.data.type !== "file") {
      return {
        status: "unavailable",
        message: ".backtrack.yml is not a regular file."
      };
    }

    const bytes = response.data.size;
    if (bytes > POLICY_MAX_BYTES) {
      return {
        status: "too_large",
        commitSha,
        bytes,
        message: `The policy file is ${bytes} bytes; the limit is ${POLICY_MAX_BYTES}.`
      };
    }

    const content = response.data.content;
    if (typeof content !== "string") {
      return {
        status: "unavailable",
        message: "GitHub returned an unsupported policy file encoding."
      };
    }

    return {
      status: "found",
      source: Buffer.from(content, "base64").toString("utf8"),
      commitSha,
      blobSha: response.data.sha,
      bytes
    };
  } catch (error) {
    const status = statusOf(error);
    if (status === 404) {
      return {
        status: "missing",
        commitSha,
        message: "No .backtrack.yml exists on the default branch."
      };
    }
    if (status === 403 || status === 401) {
      return {
        status: "permission_required",
        message: "GitHub denied reading .backtrack.yml. The App needs Contents: Read."
      };
    }
    return {
      status: "unavailable",
      message:
        error instanceof Error
          ? `The policy file could not be read: ${error.message}`
          : "The policy file could not be read."
    };
  }
};
