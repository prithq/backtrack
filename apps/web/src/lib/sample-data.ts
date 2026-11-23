/**
 * Retired design-prototype fixture.
 *
 * As of the frontend implementation pass (23 Nov 2026) no product route imports
 * this module. It is kept only as a record of the Part 5 visual prototype; use
 * the API read layer in `lib/api/queries.ts` and the derivations in
 * `lib/health.ts` / `lib/attention.ts` instead.
 *
 * This file is the only place sample numbers live. Every page that renders it
 * shows a visible "Sample data" marker. Nothing here is fetched, generated, or
 * written back; it exists so the visual system can be reviewed before Part 5
 * connects the real API.
 *
 * Shapes intentionally mirror the backend read models in
 * apps/server/src/github/query.ts and the RepositoryMetricSnapshot model.
 */

export type HealthLabel = "Healthy" | "Steady" | "Strained" | "At risk";

export interface HealthComponent {
  key: string;
  label: string;
  score: number;
  weight: number;
  definition: string;
}

export interface HealthPoint {
  label: string;
  date: string;
  score: number;
}

export interface RepositoryHealth {
  score: number;
  previousScore: number;
  label: HealthLabel;
  updated: string;
  components: HealthComponent[];
  history: HealthPoint[];
  monthly: HealthPoint[];
  notes: { date: string; iso: string; text: string }[];
}

export interface RepositorySummary {
  id: string;
  owner: string;
  name: string;
  fullName: string;
  description: string;
  language: string;
  visibility: "Public" | "Private";
  defaultBranch: string;
  stars: number;
  openIssues: number;
  openPullRequests: number;
  contributors: number;
  attention: number;
  health: number | null;
  previousHealth: number | null;
  label: HealthLabel | null;
  trend: number[];
  lastSynced: string;
  state: "current" | "syncing" | "paused" | "never-synced";
  active: boolean;
}

export interface AttentionItem {
  id: string;
  number: number;
  kind: "issue" | "pull";
  title: string;
  repository: string;
  repositoryName: string;
  ageDays: number;
  reason: string;
  severity: "now" | "soon" | "watch";
  assignee: string | null;
  label: string;
}

export interface Vital {
  key: string;
  label: string;
  value: string;
  unit?: string;
  change: string;
  direction: "good" | "bad" | "flat";
  note: string;
  spark: number[];
}

export const workspace = {
  name: "Harbor Labs",
  slug: "harbor-labs",
  plan: "Team",
  members: 6,
  repositories: 5,
  connected: 4,
  lastSweep: "19 minutes ago",
  user: {
    name: "Priya Raman",
    email: "priya@harbor.dev",
    initials: "PR",
    role: "Owner"
  }
} as const;

export const repositories: RepositorySummary[] = [
  {
    id: "repo_tideway",
    owner: "harbor-labs",
    name: "tideway",
    fullName: "harbor-labs/tideway",
    description:
      "A streaming SDK for TypeScript services. Typed events, backpressure, and an honest retry model.",
    language: "TypeScript",
    visibility: "Public",
    defaultBranch: "main",
    stars: 4820,
    openIssues: 128,
    openPullRequests: 9,
    contributors: 23,
    attention: 5,
    health: 74,
    previousHealth: 71,
    label: "Steady",
    trend: [61, 63, 62, 66, 68, 67, 69, 71, 70, 72, 73, 74],
    lastSynced: "18 minutes ago",
    state: "current",
    active: true
  },
  {
    id: "repo_kiln",
    owner: "harbor-labs",
    name: "kiln",
    fullName: "harbor-labs/kiln",
    description: "A build cache for monorepos. Content-addressed, local-first, and deliberately boring.",
    language: "Rust",
    visibility: "Public",
    defaultBranch: "main",
    stars: 2140,
    openIssues: 41,
    openPullRequests: 3,
    contributors: 14,
    attention: 0,
    health: 86,
    previousHealth: 84,
    label: "Healthy",
    trend: [78, 79, 81, 80, 82, 83, 82, 84, 85, 84, 85, 86],
    lastSynced: "1 hour ago",
    state: "current",
    active: true
  },
  {
    id: "repo_meridian",
    owner: "harbor-labs",
    name: "meridian",
    fullName: "harbor-labs/meridian",
    description: "Open geographic data tooling for small newsrooms.",
    language: "Python",
    visibility: "Public",
    defaultBranch: "develop",
    stars: 918,
    openIssues: 212,
    openPullRequests: 17,
    contributors: 31,
    attention: 2,
    health: 58,
    previousHealth: 57,
    label: "Strained",
    trend: [63, 62, 60, 59, 58, 57, 58, 56, 57, 58, 57, 58],
    lastSynced: "6 hours ago",
    state: "current",
    active: true
  },
  {
    id: "repo_signal",
    owner: "harbor-labs",
    name: "signal-desk",
    fullName: "harbor-labs/signal-desk",
    description: "Operational dashboards for on-call teams.",
    language: "Go",
    visibility: "Private",
    defaultBranch: "main",
    stars: 0,
    openIssues: 0,
    openPullRequests: 0,
    contributors: 0,
    attention: 0,
    health: null,
    previousHealth: null,
    label: null,
    trend: [],
    lastSynced: "3 days ago",
    state: "paused",
    active: false
  },
  {
    id: "repo_atlas_docs",
    owner: "harbor-labs",
    name: "atlas-docs",
    fullName: "harbor-labs/atlas-docs",
    description: "Documentation site for the Atlas toolchain.",
    language: "MDX",
    visibility: "Public",
    defaultBranch: "main",
    stars: 76,
    openIssues: 0,
    openPullRequests: 0,
    contributors: 0,
    attention: 0,
    health: null,
    previousHealth: null,
    label: null,
    trend: [],
    lastSynced: "Never",
    state: "never-synced",
    active: false
  }
];

export const tideway = repositories[0]!;

export const health: RepositoryHealth = {
  score: 74,
  previousScore: 71,
  label: "Steady",
  updated: "Calculated 18 minutes ago from 2,481 issues and 612 pull requests",
  components: [
    {
      key: "triage",
      label: "Triage coverage",
      score: 84,
      weight: 0.35,
      definition: "Share of opened issues that received a label or an assignee within 7 days."
    },
    {
      key: "response",
      label: "First response",
      score: 71,
      weight: 0.3,
      definition: "Median time to a maintainer reply on a new issue, compared with the 3-day target."
    },
    {
      key: "review",
      label: "Review turnaround",
      score: 62,
      weight: 0.2,
      definition: "Median time from a ready pull request to its first substantive review."
    },
    {
      key: "backlog",
      label: "Backlog pressure",
      score: 74,
      weight: 0.15,
      definition: "Share of open work that is recent or actively owned. Older, unowned work lowers it."
    }
  ],
  history: [
    { label: "Aug 31", date: "2026-08-31", score: 61 },
    { label: "Sep 7", date: "2026-09-07", score: 63 },
    { label: "Sep 14", date: "2026-09-14", score: 62 },
    { label: "Sep 21", date: "2026-09-21", score: 66 },
    { label: "Sep 28", date: "2026-09-28", score: 68 },
    { label: "Oct 5", date: "2026-10-05", score: 67 },
    { label: "Oct 12", date: "2026-10-12", score: 69 },
    { label: "Oct 19", date: "2026-10-19", score: 71 },
    { label: "Oct 26", date: "2026-10-26", score: 70 },
    { label: "Nov 2", date: "2026-11-02", score: 72 },
    { label: "Nov 9", date: "2026-11-09", score: 73 },
    { label: "Nov 16", date: "2026-11-16", score: 74 }
  ],
  monthly: [
    { label: "Dec", date: "2025-12-01", score: 54 },
    { label: "Jan", date: "2026-01-01", score: 57 },
    { label: "Feb", date: "2026-02-01", score: 55 },
    { label: "Mar", date: "2026-03-01", score: 59 },
    { label: "Apr", date: "2026-04-01", score: 58 },
    { label: "May", date: "2026-05-01", score: 62 },
    { label: "Jun", date: "2026-06-01", score: 63 },
    { label: "Jul", date: "2026-07-01", score: 66 },
    { label: "Aug", date: "2026-08-01", score: 61 },
    { label: "Sep", date: "2026-09-01", score: 64 },
    { label: "Oct", date: "2026-10-01", score: 70 },
    { label: "Nov", date: "2026-11-01", score: 74 }
  ],
  notes: [
    {
      date: "Oct 19",
      iso: "2026-10-19",
      text: "Triage rotation started. Unlabelled issues fell from 41 to 12 in three weeks."
    },
    {
      date: "Sep 21",
      iso: "2026-09-21",
      text: "v3.1 shipped. Closed issues briefly outpaced opened ones for two weeks."
    },
    {
      date: "Aug 31",
      iso: "2026-08-31",
      text: "First snapshot in this window. 61 points, driven mostly by review latency."
    }
  ]
};

export const vitals: Vital[] = [
  {
    key: "issues",
    label: "Open issues",
    value: "128",
    change: "−12",
    direction: "good",
    note: "in the last 30 days",
    spark: [142, 141, 146, 139, 137, 138, 134, 135, 131, 130, 128, 128]
  },
  {
    key: "pulls",
    label: "Open pull requests",
    value: "9",
    change: "+2",
    direction: "bad",
    note: "2 awaiting review",
    spark: [6, 8, 7, 9, 8, 7, 8, 9, 8, 7, 8, 9]
  },
  {
    key: "response",
    label: "Median first response",
    value: "1d 6h",
    change: "−4h",
    direction: "good",
    note: "against a 3-day target",
    spark: [38, 37, 36, 36, 34, 33, 32, 32, 31, 31, 30, 30]
  },
  {
    key: "contributors",
    label: "Active contributors",
    value: "23",
    change: "+3",
    direction: "good",
    note: "in the last 30 days",
    spark: [18, 19, 18, 20, 19, 21, 20, 22, 21, 22, 23, 23]
  }
];

export const attention: AttentionItem[] = [
  {
    id: "att_1",
    number: 4821,
    kind: "issue",
    title: "Release v3.2 is blocked by a flaky queue test",
    repository: "tideway",
    repositoryName: "harbor-labs/tideway",
    ageDays: 9,
    reason: "Unassigned for 9 days",
    severity: "now",
    assignee: null,
    label: "release"
  },
  {
    id: "att_2",
    number: 4795,
    kind: "issue",
    title: "Dependency audit flags lodash 4.17.20",
    repository: "tideway",
    repositoryName: "harbor-labs/tideway",
    ageDays: 14,
    reason: "Security label, no decision",
    severity: "now",
    assignee: "dana",
    label: "security"
  },
  {
    id: "att_3",
    number: 4812,
    kind: "pull",
    title: "Add abort signal support to the stream reader",
    repository: "tideway",
    repositoryName: "harbor-labs/tideway",
    ageDays: 6,
    reason: "First-time contributor waiting 6 days",
    severity: "soon",
    assignee: "mira",
    label: "community"
  },
  {
    id: "att_4",
    number: 4677,
    kind: "issue",
    title: "Migration guide is missing the 3.x upgrade path",
    repository: "tideway",
    repositoryName: "harbor-labs/tideway",
    ageDays: 38,
    reason: "No activity for 38 days",
    severity: "soon",
    assignee: null,
    label: "docs"
  },
  {
    id: "att_5",
    number: 4402,
    kind: "issue",
    title: "RFC: settle the plugin lifecycle before 4.0",
    repository: "tideway",
    repositoryName: "harbor-labs/tideway",
    ageDays: 92,
    reason: "Decision needed, 92 days old",
    severity: "watch",
    assignee: "mira",
    label: "rfc"
  },
  {
    id: "att_6",
    number: 1204,
    kind: "pull",
    title: "Bump the projection cache format",
    repository: "meridian",
    repositoryName: "harbor-labs/meridian",
    ageDays: 21,
    reason: "Review requested 21 days ago",
    severity: "now",
    assignee: null,
    label: "review"
  },
  {
    id: "att_7",
    number: 1188,
    kind: "issue",
    title: "Nightly import fails on empty GeoJSON collections",
    repository: "meridian",
    repositoryName: "harbor-labs/meridian",
    ageDays: 11,
    reason: "Recurring failure, unowned",
    severity: "soon",
    assignee: null,
    label: "bug"
  }
];

export const activity = {
  weeks: [
    "Aug 31",
    "Sep 7",
    "Sep 14",
    "Sep 21",
    "Sep 28",
    "Oct 5",
    "Oct 12",
    "Oct 19",
    "Oct 26",
    "Nov 2",
    "Nov 9",
    "Nov 16"
  ],
  opened: [24, 31, 26, 22, 28, 19, 23, 31, 26, 21, 18, 17],
  closed: [18, 22, 24, 27, 25, 24, 26, 24, 29, 25, 23, 21],
  release: { index: 7, label: "v3.1" }
};

export const backlog = {
  total: 128,
  stale: 34,
  unassigned: 41,
  buckets: [
    { label: "0–7 days", value: 41, tone: "fresh" as const },
    { label: "8–30 days", value: 38, tone: "young" as const },
    { label: "31–90 days", value: 27, tone: "aging" as const },
    { label: "90+ days", value: 22, tone: "old" as const }
  ]
};

export const contributorList = [
  {
    login: "mira",
    name: "Mira Okafor",
    role: "Maintainer",
    issues: 6,
    reviews: 34,
    commits: 41,
    last: "2 hours ago",
    status: "active" as const
  },
  {
    login: "dana",
    name: "Dana Whitfield",
    role: "Reviewer",
    issues: 3,
    reviews: 22,
    commits: 18,
    last: "5 hours ago",
    status: "active" as const
  },
  {
    login: "kofi",
    name: "Kofi Mensah",
    role: "Contributor",
    issues: 9,
    reviews: 7,
    commits: 26,
    last: "Yesterday",
    status: "active" as const
  },
  {
    login: "yuki",
    name: "Yuki Tanabe",
    role: "Contributor",
    issues: 4,
    reviews: 11,
    commits: 19,
    last: "2 days ago",
    status: "active" as const
  },
  {
    login: "sam",
    name: "Sam Oyelaran",
    role: "Triage",
    issues: 14,
    reviews: 3,
    commits: 5,
    last: "4 days ago",
    status: "quiet" as const
  }
];

export const syncInfo = {
  lastSynced: "18 minutes ago",
  duration: "42 seconds",
  nextSweep: "in about 5 hours",
  interval: "Every 6 hours",
  issues: 2481,
  pullRequests: 612,
  commits: 3840,
  contributors: 96,
  reviews: 1104,
  coverage: 98,
  runs: [
    { type: "Incremental", when: "18 minutes ago", result: "Succeeded", duration: "42s" },
    { type: "Reconciliation", when: "6 hours ago", result: "Succeeded", duration: "1m 08s" },
    { type: "Incremental", when: "6 hours ago", result: "Succeeded", duration: "38s" }
  ]
};

/** 30 / 90 / 365-day windows used by the health page. */
export function healthSeries(window: "30d" | "90d" | "all"): HealthPoint[] {
  if (window === "all") return health.monthly;
  if (window === "30d") return health.history.slice(-5);
  return health.history;
}

export function findRepository(slug: string): RepositorySummary | undefined {
  return repositories.find((repository) => repository.name === slug);
}
