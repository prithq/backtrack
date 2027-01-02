import { prisma as database, type Prisma } from "@backtrack/database";

// Apply before ordering, aggregation and pagination, including reads inside
// interactive transactions. Management, identity and webhook intake use the
// base client because they must be able to resolve quarantined installations.
const repository = { installation: { verifiedAt: { not: null } } } satisfies Prisma.RepositoryWhereInput;
const associated = { repository };
const fullyVerified = { organization: { installations: { none: { verifiedAt: null } } } };
const view = { OR: [associated, { repositoryId: null, ...fullyVerified }] };

const scopes: Partial<Record<Prisma.ModelName, object>> = {
  Repository: repository,
  GitHubInstallation: repository.installation,
  Issue: associated, PullRequest: associated, IssueComment: associated,
  PullRequestReview: associated, PullRequestReviewComment: associated,
  RepositoryContributor: associated, RepositoryMetricSnapshot: associated,
  RepositoryCommit: associated, RepositoryLabel: associated, Milestone: associated,
  SyncRun: associated, MaintenanceAction: associated,
  IntelligenceDecision: associated, InboxItemState: associated,
  RepositoryPolicy: associated, PolicyRevision: associated,
  PolicyExecution: associated, PolicyEvaluationRun: associated, PolicyEvaluation: associated, Analysis: associated, RelationshipReview: associated, GateReview: { analysis: associated },
  AttentionNotificationState: associated,
  // Orphan snapshots and workspace filters can contain unscoped private data.
  Notification: {
    OR: [associated, { repositoryId: null, ...fullyVerified }],
    AND: [
      { OR: [{ issueId: null }, { issue: associated }] },
      { OR: [{ actionId: null }, { action: associated }] }
    ]
  } satisfies Prisma.NotificationWhereInput,
  SavedView: view, SavedViewDefault: { view }
};

export const prisma = database.$extends({
  name: "verified-repository-access",
  query: {
    $allModels: {
      $allOperations({ model, operation, args, query }) {
        const scope = scopes[model];
        if (scope && /^(find|count|aggregate|groupBy|update|delete)/.test(operation)) {
          // Keep unique selectors at the root for findUnique/update.
          const input = args as { where?: { AND?: object | object[] } };
          const where = input.where ?? {};
          const previous = where.AND ?? [];
          input.where = { ...where, AND: [scope, ...(Array.isArray(previous) ? previous : [previous])] };
        }
        return query(args);
      }
    }
  }
});

export type AccessTransaction = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];
