import type { IconName } from "@/components/icons";
import type { Workspace } from "@/lib/api/types";

export interface NavItem {
  label: string;
  href: string;
  icon: IconName;
  /** Exact match only. Used for the workspace root so it is not always active. */
  exact?: boolean;
}

export const route = {
  workspace: (slug: string) => `/${slug}`,
  inbox: (slug: string) => `/${slug}/inbox`,
  autopilot: (slug: string) => `/${slug}/autopilot`,
  overview: (slug: string) => `/${slug}/overview`,
  repositories: (slug: string) => `/${slug}/repositories`,
  repository: (slug: string, repo: string) => `/${slug}/repositories/${repo}`,
  health: (slug: string, repo: string) => `/${slug}/repositories/${repo}/health`,
  repoIssues: (slug: string, repo: string) => `/${slug}/repositories/${repo}/issues`,
  repoPulls: (slug: string, repo: string) => `/${slug}/repositories/${repo}/pulls`,
  repoContributors: (slug: string, repo: string) =>
    `/${slug}/repositories/${repo}/contributors`,
  repoPolicy: (slug: string, repo: string) =>
    `/${slug}/repositories/${repo}/policy`,
  issues: (slug: string) => `/${slug}/issues`,
  pulls: (slug: string) => `/${slug}/pull-requests`,
  contributors: (slug: string) => `/${slug}/contributors`,
  comparison: (slug: string) => `/${slug}/comparison`,
  insights: (slug: string) => `/${slug}/insights`,
  savedViews: (slug: string) => `/${slug}/views`,
  activity: (slug: string) => `/${slug}/activity`,
  actions: (slug: string) => `/${slug}/actions`,
  action: (slug: string, actionId: string) => `/${slug}/actions/${actionId}`,
  notifications: (slug: string) => `/${slug}/notifications`,
  settings: (slug: string) => `/${slug}/settings`,
  states: () => "/states",
  signIn: (next?: string) => (next ? `/sign-in?next=${encodeURIComponent(next)}` : "/sign-in"),
  onboarding: () => "/onboarding"
} as const;

export const workspaceNav = (slug: string): { label: string; items: NavItem[] }[] => [
  {
    label: "Workspace",
    items: [
      { label: "Home", href: route.workspace(slug), icon: "home", exact: true },
      { label: "Inbox", href: route.inbox(slug), icon: "inbox" },
      { label: "Overview", href: route.overview(slug), icon: "overview" },
      { label: "Projects", href: route.repositories(slug), icon: "repositories" },
      { label: "Saved views", href: route.savedViews(slug), icon: "star" }
    ]
  },
  {
    label: "Review",
    items: [
      { label: "Issues", href: route.issues(slug), icon: "issues" },
      { label: "Pull requests", href: route.pulls(slug), icon: "pulls" },
      { label: "Contributions", href: route.insights(slug), icon: "contributors" },
      { label: "Comparison", href: route.comparison(slug), icon: "insights" }
    ]
  },
  {
    label: "Maintenance",
    items: [
      { label: "Autopilot", href: route.autopilot(slug), icon: "autopilot" },
      { label: "Activity", href: route.actions(slug), icon: "activity" }
    ]
  }
];

export const repositoryTabs = (slug: string, repo: string): NavItem[] => [
  { label: "Overview", href: route.repository(slug, repo), icon: "overview", exact: true },
  { label: "Health", href: route.health(slug, repo), icon: "health" },
  { label: "Issues", href: route.repoIssues(slug, repo), icon: "issues" },
  { label: "Pull requests", href: route.repoPulls(slug, repo), icon: "pulls" },
  { label: "Contributors", href: route.repoContributors(slug, repo), icon: "contributors" },
  { label: "Policy", href: route.repoPolicy(slug, repo), icon: "settings" }
];

/** The first path segment is the workspace slug by construction. */
export function workspaceSlugFromPath(pathname: string): string | null {
  const segment = pathname.split("/").filter(Boolean)[0];
  return segment && segment !== "states" && segment !== "sign-in" && segment !== "onboarding"
    ? segment
    : null;
}

export function activeWorkspace(
  pathname: string,
  workspaces: Workspace[]
): Workspace | null {
  const slug = workspaceSlugFromPath(pathname);
  if (!slug) return null;
  return workspaces.find((workspace) => workspace.slug === slug) ?? null;
}

export function isActivePath(pathname: string, href: string, exact?: boolean): boolean {
  if (exact) return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function repositorySlugFromPath(pathname: string): string | null {
  const match = pathname.match(/^\/[^/]+\/repositories\/([^/]+)/);
  return match?.[1] ? decodeURIComponent(match[1]) : null;
}
