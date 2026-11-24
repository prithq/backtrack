import type { SavedView, SavedViewFilters, SavedViewSurface } from "@/lib/api/types";

const filterKeys = [
  "state",
  "search",
  "label",
  "author",
  "assignee",
  "draft",
  "base",
  "sort"
] as const;

export function filtersToQuery(filters: SavedViewFilters): URLSearchParams {
  const params = new URLSearchParams();

  for (const key of filterKeys) {
    const value = filters[key];
    if (typeof value === "string" && value.length > 0) {
      params.set(key, value);
    }
  }

  if (filters.repositoryIds && filters.repositoryIds.length > 0) {
    params.set("repos", filters.repositoryIds.join(","));
  }

  return params;
}

export function queryToFilters(
  searchParams: Record<string, string | string[] | undefined>,
  surface: SavedViewSurface
): SavedViewFilters {
  const single = (key: string): string | undefined => {
    const value = searchParams[key];
    return Array.isArray(value) ? value[0] : value;
  };

  const filters: SavedViewFilters = {};
  const mutable = filters as Record<string, string | string[] | undefined>;
  for (const key of filterKeys) {
    const value = single(key);
    if (value) mutable[key] = value;
  }

  const repos = single("repos");
  if (repos) {
    filters.repositoryIds = repos
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean)
      .slice(0, 50);
  }

  if (surface === "issues") {
    delete filters.draft;
    delete filters.base;
  } else {
    delete filters.label;
    delete filters.assignee;
  }

  return filters;
}

export function savedViewHref(
  view: SavedView,
  workspaceSlug: string,
  repositoryNames: Record<string, string>
): string {
  const params = filtersToQuery(view.filters);
  params.set("view", view.id);
  const suffix = params.toString() ? `?${params.toString()}` : "";

  if (view.surface === "issues") {
    if (view.repository) {
      const name = repositoryNames[view.repository.id] ?? view.repository.name;
      return `/${workspaceSlug}/repositories/${name}/issues${suffix}`;
    }
    return `/${workspaceSlug}/issues${suffix}`;
  }

  if (view.repository) {
    const name = repositoryNames[view.repository.id] ?? view.repository.name;
    return `/${workspaceSlug}/repositories/${name}/pulls${suffix}`;
  }

  return `/${workspaceSlug}/pull-requests${suffix}`;
}
