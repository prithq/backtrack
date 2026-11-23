/**
 * API path builders.
 *
 * Shared by the browser client and the server fetch helper so a path is
 * spelled once. Every product endpoint is workspace scoped because the API
 * verifies membership from the path's organization id.
 */

export const workspacePath = (organizationId: string): string =>
  `/api/v1/workspaces/${encodeURIComponent(organizationId)}`;

export const repositoryPath = (organizationId: string, repositoryId: string): string =>
  `${workspacePath(organizationId)}/repositories/${encodeURIComponent(repositoryId)}`;

export const installationsPath = (organizationId: string): string =>
  `${workspacePath(organizationId)}/github/installations`;

export type QueryValue = string | number | boolean | null | undefined;

/** Drops empty values and serializes the rest as a stable query string. */
export function queryString(params: Record<string, QueryValue>): string {
  const search = new URLSearchParams();

  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === "") continue;
    search.set(key, String(value));
  }

  const result = search.toString();
  return result ? `?${result}` : "";
}
