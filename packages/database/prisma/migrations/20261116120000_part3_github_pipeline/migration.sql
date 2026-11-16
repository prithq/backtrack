-- Part 3: GitHub webhook ingestion, transaction outbox, GitHub domain data,
-- synchronization runs and deterministic maintenance metrics.
--
-- Tenant isolation: every repository-scoped table carries organizationId and
-- a composite foreign key to repository(id, organizationId), so a row can never
-- reference a repository owned by another organization.

-- CreateEnum
CREATE TYPE "RepositoryAvailability" AS ENUM ('AVAILABLE', 'SUSPENDED', 'REMOVED');

-- CreateEnum
CREATE TYPE "WebhookDeliveryStatus" AS ENUM ('RECEIVED', 'PROCESSING', 'PROCESSED', 'IGNORED', 'FAILED');

-- CreateEnum
CREATE TYPE "OutboxEventStatus" AS ENUM ('PENDING', 'PUBLISHED', 'FAILED');

-- CreateEnum
CREATE TYPE "GitHubActorType" AS ENUM ('USER', 'BOT', 'ORGANIZATION');

-- CreateEnum
CREATE TYPE "IssueState" AS ENUM ('OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "IssueStateReason" AS ENUM ('COMPLETED', 'NOT_PLANNED', 'REOPENED');

-- CreateEnum
CREATE TYPE "PullRequestState" AS ENUM ('OPEN', 'CLOSED', 'MERGED');

-- CreateEnum
CREATE TYPE "PullRequestReviewState" AS ENUM ('APPROVED', 'CHANGES_REQUESTED', 'COMMENTED', 'DISMISSED', 'PENDING');

-- CreateEnum
CREATE TYPE "SyncType" AS ENUM ('INITIAL', 'INCREMENTAL', 'RECONCILIATION', 'MANUAL');

-- CreateEnum
CREATE TYPE "SyncStatus" AS ENUM ('PENDING', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "SyncPhase" AS ENUM ('QUEUED', 'ISSUES', 'PULL_REQUESTS', 'ISSUE_COMMENTS', 'REVIEWS', 'REVIEW_COMMENTS', 'COMMITS', 'LABELS', 'MILESTONES', 'CONTRIBUTORS', 'METRICS', 'DONE');

-- AlterTable
ALTER TABLE "github_installation" ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "reinstatedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "repository" ADD COLUMN     "availability" "RepositoryAvailability" NOT NULL DEFAULT 'AVAILABLE',
ADD COLUMN     "availableAt" TIMESTAMP(3),
ADD COLUMN     "lastSuccessfulSyncAt" TIMESTAMP(3),
ADD COLUMN     "removedAt" TIMESTAMP(3),
ADD COLUMN     "syncCheckpointAt" TIMESTAMP(3),
ADD COLUMN     "wasActiveBeforeRemoval" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "github_actor" (
    "id" TEXT NOT NULL,
    "githubId" BIGINT NOT NULL,
    "nodeId" TEXT,
    "login" TEXT NOT NULL,
    "avatarUrl" TEXT,
    "profileUrl" TEXT,
    "accountType" "GitHubActorType" NOT NULL DEFAULT 'USER',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "github_actor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "webhook_delivery" (
    "id" TEXT NOT NULL,
    "deliveryId" TEXT NOT NULL,
    "eventName" TEXT NOT NULL,
    "action" TEXT,
    "installationId" TEXT,
    "githubInstallationId" BIGINT,
    "githubRepositoryId" BIGINT,
    "payload" JSONB,
    "payloadRetainedUntil" TIMESTAMP(3),
    "status" "WebhookDeliveryStatus" NOT NULL DEFAULT 'RECEIVED',
    "ignoreReason" TEXT,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMP(3),
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "webhook_delivery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "outbox_event" (
    "id" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "OutboxEventStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publishedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "lockedAt" TIMESTAMP(3),
    "lockedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "outbox_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "issue" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "repositoryId" TEXT NOT NULL,
    "githubIssueId" BIGINT NOT NULL,
    "number" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT,
    "state" "IssueState" NOT NULL DEFAULT 'OPEN',
    "stateReason" "IssueStateReason",
    "locked" BOOLEAN NOT NULL DEFAULT false,
    "authorId" TEXT,
    "milestoneId" TEXT,
    "commentsCount" INTEGER NOT NULL DEFAULT 0,
    "htmlUrl" TEXT NOT NULL,
    "remoteCreatedAt" TIMESTAMP(3) NOT NULL,
    "remoteUpdatedAt" TIMESTAMP(3) NOT NULL,
    "remoteClosedAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "issue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "issue_assignee" (
    "id" TEXT NOT NULL,
    "issueId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "issue_assignee_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pull_request" (
    "id" TEXT NOT NULL,
    "issueId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "repositoryId" TEXT NOT NULL,
    "githubPullRequestId" BIGINT NOT NULL,
    "authorId" TEXT,
    "state" "PullRequestState" NOT NULL DEFAULT 'OPEN',
    "draft" BOOLEAN NOT NULL DEFAULT false,
    "merged" BOOLEAN NOT NULL DEFAULT false,
    "mergedAt" TIMESTAMP(3),
    "mergeCommitSha" TEXT,
    "baseRef" TEXT NOT NULL,
    "headRef" TEXT NOT NULL,
    "additions" INTEGER NOT NULL DEFAULT 0,
    "deletions" INTEGER NOT NULL DEFAULT 0,
    "changedFiles" INTEGER NOT NULL DEFAULT 0,
    "commitsCount" INTEGER NOT NULL DEFAULT 0,
    "reviewCommentsCount" INTEGER NOT NULL DEFAULT 0,
    "htmlUrl" TEXT NOT NULL,
    "remoteCreatedAt" TIMESTAMP(3) NOT NULL,
    "remoteUpdatedAt" TIMESTAMP(3) NOT NULL,
    "remoteClosedAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pull_request_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pull_request_requested_reviewer" (
    "id" TEXT NOT NULL,
    "pullRequestId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pull_request_requested_reviewer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "issue_comment" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "repositoryId" TEXT NOT NULL,
    "issueId" TEXT NOT NULL,
    "githubCommentId" BIGINT NOT NULL,
    "authorId" TEXT,
    "body" TEXT NOT NULL,
    "htmlUrl" TEXT NOT NULL,
    "remoteCreatedAt" TIMESTAMP(3) NOT NULL,
    "remoteUpdatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "issue_comment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pull_request_review" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "repositoryId" TEXT NOT NULL,
    "pullRequestId" TEXT NOT NULL,
    "githubReviewId" BIGINT NOT NULL,
    "authorId" TEXT,
    "state" "PullRequestReviewState" NOT NULL,
    "body" TEXT,
    "commitId" TEXT,
    "htmlUrl" TEXT,
    "submittedAt" TIMESTAMP(3),
    "remoteUpdatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pull_request_review_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pull_request_review_comment" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "repositoryId" TEXT NOT NULL,
    "pullRequestId" TEXT NOT NULL,
    "reviewId" TEXT,
    "githubCommentId" BIGINT NOT NULL,
    "authorId" TEXT,
    "body" TEXT NOT NULL,
    "path" TEXT,
    "line" INTEGER,
    "originalLine" INTEGER,
    "side" TEXT,
    "commitId" TEXT,
    "inReplyToId" TEXT,
    "htmlUrl" TEXT NOT NULL,
    "remoteCreatedAt" TIMESTAMP(3) NOT NULL,
    "remoteUpdatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pull_request_review_comment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "repository_label" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "repositoryId" TEXT NOT NULL,
    "githubLabelId" BIGINT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "color" TEXT NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "repository_label_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "milestone" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "repositoryId" TEXT NOT NULL,
    "githubMilestoneId" BIGINT NOT NULL,
    "number" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "state" TEXT NOT NULL,
    "dueOn" TIMESTAMP(3),
    "remoteCreatedAt" TIMESTAMP(3) NOT NULL,
    "remoteUpdatedAt" TIMESTAMP(3) NOT NULL,
    "remoteClosedAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "milestone_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "issue_label" (
    "issueId" TEXT NOT NULL,
    "labelId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "issue_label_pkey" PRIMARY KEY ("issueId","labelId")
);

-- CreateTable
CREATE TABLE "repository_commit" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "repositoryId" TEXT NOT NULL,
    "sha" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "authorId" TEXT,
    "committerId" TEXT,
    "authoredAt" TIMESTAMP(3),
    "committedAt" TIMESTAMP(3) NOT NULL,
    "htmlUrl" TEXT NOT NULL,
    "branch" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "repository_commit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "repository_contributor" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "repositoryId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "issuesOpened" INTEGER NOT NULL DEFAULT 0,
    "pullRequestsOpened" INTEGER NOT NULL DEFAULT 0,
    "reviewsSubmitted" INTEGER NOT NULL DEFAULT 0,
    "commentsCreated" INTEGER NOT NULL DEFAULT 0,
    "commitsAuthored" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "repository_contributor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sync_run" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "repositoryId" TEXT NOT NULL,
    "type" "SyncType" NOT NULL,
    "status" "SyncStatus" NOT NULL DEFAULT 'PENDING',
    "phase" "SyncPhase" NOT NULL DEFAULT 'QUEUED',
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "lastSuccessfulCheckpoint" TIMESTAMP(3),
    "issuesSynced" INTEGER NOT NULL DEFAULT 0,
    "pullRequestsSynced" INTEGER NOT NULL DEFAULT 0,
    "commentsSynced" INTEGER NOT NULL DEFAULT 0,
    "reviewsSynced" INTEGER NOT NULL DEFAULT 0,
    "reviewCommentsSynced" INTEGER NOT NULL DEFAULT 0,
    "commitsSynced" INTEGER NOT NULL DEFAULT 0,
    "contributorsSynced" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "requestedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sync_run_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "repository_metric_snapshot" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "repositoryId" TEXT NOT NULL,
    "snapshotDate" TIMESTAMP(3) NOT NULL,
    "window" TEXT NOT NULL DEFAULT '30d',
    "openIssues" INTEGER NOT NULL DEFAULT 0,
    "closedIssuesInPeriod" INTEGER NOT NULL DEFAULT 0,
    "staleOpenIssues" INTEGER NOT NULL DEFAULT 0,
    "unassignedOpenIssues" INTEGER NOT NULL DEFAULT 0,
    "openPullRequests" INTEGER NOT NULL DEFAULT 0,
    "draftPullRequests" INTEGER NOT NULL DEFAULT 0,
    "staleOpenPullRequests" INTEGER NOT NULL DEFAULT 0,
    "avgIssueFirstResponseSeconds" INTEGER,
    "avgPullRequestFirstReviewSeconds" INTEGER,
    "avgPullRequestMergeCycleSeconds" INTEGER,
    "activeContributors30d" INTEGER NOT NULL DEFAULT 0,
    "contributorActivityDistribution" JSONB,
    "calculatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "repository_metric_snapshot_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "github_actor_githubId_key" ON "github_actor"("githubId");

-- CreateIndex
CREATE INDEX "github_actor_login_idx" ON "github_actor"("login");

-- CreateIndex
CREATE UNIQUE INDEX "webhook_delivery_deliveryId_key" ON "webhook_delivery"("deliveryId");

-- CreateIndex
CREATE INDEX "webhook_delivery_status_receivedAt_idx" ON "webhook_delivery"("status", "receivedAt");

-- CreateIndex
CREATE INDEX "webhook_delivery_eventName_receivedAt_idx" ON "webhook_delivery"("eventName", "receivedAt");

-- CreateIndex
CREATE INDEX "webhook_delivery_githubInstallationId_idx" ON "webhook_delivery"("githubInstallationId");

-- CreateIndex
CREATE INDEX "webhook_delivery_githubRepositoryId_idx" ON "webhook_delivery"("githubRepositoryId");

-- CreateIndex
CREATE INDEX "webhook_delivery_payloadRetainedUntil_idx" ON "webhook_delivery"("payloadRetainedUntil");

-- CreateIndex
CREATE UNIQUE INDEX "outbox_event_dedupeKey_key" ON "outbox_event"("dedupeKey");

-- CreateIndex
CREATE INDEX "outbox_event_status_availableAt_idx" ON "outbox_event"("status", "availableAt");

-- CreateIndex
CREATE INDEX "outbox_event_status_createdAt_idx" ON "outbox_event"("status", "createdAt");

-- CreateIndex
CREATE INDEX "issue_organizationId_repositoryId_state_idx" ON "issue"("organizationId", "repositoryId", "state");

-- CreateIndex
CREATE INDEX "issue_repositoryId_remoteUpdatedAt_idx" ON "issue"("repositoryId", "remoteUpdatedAt");

-- CreateIndex
CREATE INDEX "issue_repositoryId_number_idx" ON "issue"("repositoryId", "number");

-- CreateIndex
CREATE INDEX "issue_authorId_idx" ON "issue"("authorId");

-- CreateIndex
CREATE INDEX "issue_milestoneId_idx" ON "issue"("milestoneId");

-- CreateIndex
CREATE UNIQUE INDEX "issue_repositoryId_githubIssueId_key" ON "issue"("repositoryId", "githubIssueId");

-- CreateIndex
CREATE INDEX "issue_assignee_actorId_idx" ON "issue_assignee"("actorId");

-- CreateIndex
CREATE UNIQUE INDEX "issue_assignee_issueId_actorId_key" ON "issue_assignee"("issueId", "actorId");

-- CreateIndex
CREATE UNIQUE INDEX "pull_request_issueId_key" ON "pull_request"("issueId");

-- CreateIndex
CREATE INDEX "pull_request_repositoryId_state_idx" ON "pull_request"("repositoryId", "state");

-- CreateIndex
CREATE INDEX "pull_request_repositoryId_remoteUpdatedAt_idx" ON "pull_request"("repositoryId", "remoteUpdatedAt");

-- CreateIndex
CREATE INDEX "pull_request_authorId_idx" ON "pull_request"("authorId");

-- CreateIndex
CREATE UNIQUE INDEX "pull_request_repositoryId_githubPullRequestId_key" ON "pull_request"("repositoryId", "githubPullRequestId");

-- CreateIndex
CREATE INDEX "pull_request_requested_reviewer_actorId_idx" ON "pull_request_requested_reviewer"("actorId");

-- CreateIndex
CREATE UNIQUE INDEX "pull_request_requested_reviewer_pullRequestId_actorId_key" ON "pull_request_requested_reviewer"("pullRequestId", "actorId");

-- CreateIndex
CREATE INDEX "issue_comment_issueId_remoteCreatedAt_idx" ON "issue_comment"("issueId", "remoteCreatedAt");

-- CreateIndex
CREATE INDEX "issue_comment_repositoryId_remoteUpdatedAt_idx" ON "issue_comment"("repositoryId", "remoteUpdatedAt");

-- CreateIndex
CREATE INDEX "issue_comment_authorId_idx" ON "issue_comment"("authorId");

-- CreateIndex
CREATE UNIQUE INDEX "issue_comment_repositoryId_githubCommentId_key" ON "issue_comment"("repositoryId", "githubCommentId");

-- CreateIndex
CREATE INDEX "pull_request_review_pullRequestId_submittedAt_idx" ON "pull_request_review"("pullRequestId", "submittedAt");

-- CreateIndex
CREATE INDEX "pull_request_review_authorId_idx" ON "pull_request_review"("authorId");

-- CreateIndex
CREATE UNIQUE INDEX "pull_request_review_repositoryId_githubReviewId_key" ON "pull_request_review"("repositoryId", "githubReviewId");

-- CreateIndex
CREATE INDEX "pull_request_review_comment_pullRequestId_remoteCreatedAt_idx" ON "pull_request_review_comment"("pullRequestId", "remoteCreatedAt");

-- CreateIndex
CREATE INDEX "pull_request_review_comment_reviewId_idx" ON "pull_request_review_comment"("reviewId");

-- CreateIndex
CREATE INDEX "pull_request_review_comment_authorId_idx" ON "pull_request_review_comment"("authorId");

-- CreateIndex
CREATE UNIQUE INDEX "pull_request_review_comment_repositoryId_githubCommentId_key" ON "pull_request_review_comment"("repositoryId", "githubCommentId");

-- CreateIndex
CREATE INDEX "repository_label_repositoryId_name_idx" ON "repository_label"("repositoryId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "repository_label_repositoryId_githubLabelId_key" ON "repository_label"("repositoryId", "githubLabelId");

-- CreateIndex
CREATE INDEX "milestone_repositoryId_state_idx" ON "milestone"("repositoryId", "state");

-- CreateIndex
CREATE UNIQUE INDEX "milestone_repositoryId_githubMilestoneId_key" ON "milestone"("repositoryId", "githubMilestoneId");

-- CreateIndex
CREATE INDEX "issue_label_labelId_idx" ON "issue_label"("labelId");

-- CreateIndex
CREATE INDEX "repository_commit_repositoryId_committedAt_idx" ON "repository_commit"("repositoryId", "committedAt");

-- CreateIndex
CREATE INDEX "repository_commit_authorId_idx" ON "repository_commit"("authorId");

-- CreateIndex
CREATE UNIQUE INDEX "repository_commit_repositoryId_sha_key" ON "repository_commit"("repositoryId", "sha");

-- CreateIndex
CREATE INDEX "repository_contributor_repositoryId_lastSeenAt_idx" ON "repository_contributor"("repositoryId", "lastSeenAt");

-- CreateIndex
CREATE INDEX "repository_contributor_actorId_idx" ON "repository_contributor"("actorId");

-- CreateIndex
CREATE UNIQUE INDEX "repository_contributor_repositoryId_actorId_key" ON "repository_contributor"("repositoryId", "actorId");

-- CreateIndex
CREATE INDEX "sync_run_repositoryId_createdAt_idx" ON "sync_run"("repositoryId", "createdAt");

-- CreateIndex
CREATE INDEX "sync_run_organizationId_status_idx" ON "sync_run"("organizationId", "status");

-- CreateIndex
CREATE INDEX "sync_run_status_createdAt_idx" ON "sync_run"("status", "createdAt");

-- CreateIndex
CREATE INDEX "repository_metric_snapshot_organizationId_snapshotDate_idx" ON "repository_metric_snapshot"("organizationId", "snapshotDate");

-- CreateIndex
CREATE UNIQUE INDEX "repository_metric_snapshot_repositoryId_snapshotDate_window_key" ON "repository_metric_snapshot"("repositoryId", "snapshotDate", "window");

-- CreateIndex
CREATE INDEX "github_installation_status_idx" ON "github_installation"("status");

-- CreateIndex
CREATE INDEX "repository_availability_syncCheckpointAt_idx" ON "repository"("availability", "syncCheckpointAt");

-- CreateIndex
CREATE UNIQUE INDEX "repository_id_organizationId_key" ON "repository"("id", "organizationId");

-- AddForeignKey
ALTER TABLE "issue" ADD CONSTRAINT "issue_repositoryId_organizationId_fkey" FOREIGN KEY ("repositoryId", "organizationId") REFERENCES "repository"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "issue" ADD CONSTRAINT "issue_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "github_actor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "issue" ADD CONSTRAINT "issue_milestoneId_fkey" FOREIGN KEY ("milestoneId") REFERENCES "milestone"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "issue_assignee" ADD CONSTRAINT "issue_assignee_issueId_fkey" FOREIGN KEY ("issueId") REFERENCES "issue"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "issue_assignee" ADD CONSTRAINT "issue_assignee_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "github_actor"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pull_request" ADD CONSTRAINT "pull_request_issueId_fkey" FOREIGN KEY ("issueId") REFERENCES "issue"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pull_request" ADD CONSTRAINT "pull_request_repositoryId_organizationId_fkey" FOREIGN KEY ("repositoryId", "organizationId") REFERENCES "repository"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pull_request" ADD CONSTRAINT "pull_request_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "github_actor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pull_request_requested_reviewer" ADD CONSTRAINT "pull_request_requested_reviewer_pullRequestId_fkey" FOREIGN KEY ("pullRequestId") REFERENCES "pull_request"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pull_request_requested_reviewer" ADD CONSTRAINT "pull_request_requested_reviewer_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "github_actor"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "issue_comment" ADD CONSTRAINT "issue_comment_repositoryId_organizationId_fkey" FOREIGN KEY ("repositoryId", "organizationId") REFERENCES "repository"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "issue_comment" ADD CONSTRAINT "issue_comment_issueId_fkey" FOREIGN KEY ("issueId") REFERENCES "issue"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "issue_comment" ADD CONSTRAINT "issue_comment_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "github_actor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pull_request_review" ADD CONSTRAINT "pull_request_review_repositoryId_organizationId_fkey" FOREIGN KEY ("repositoryId", "organizationId") REFERENCES "repository"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pull_request_review" ADD CONSTRAINT "pull_request_review_pullRequestId_fkey" FOREIGN KEY ("pullRequestId") REFERENCES "pull_request"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pull_request_review" ADD CONSTRAINT "pull_request_review_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "github_actor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pull_request_review_comment" ADD CONSTRAINT "pull_request_review_comment_repositoryId_organizationId_fkey" FOREIGN KEY ("repositoryId", "organizationId") REFERENCES "repository"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pull_request_review_comment" ADD CONSTRAINT "pull_request_review_comment_pullRequestId_fkey" FOREIGN KEY ("pullRequestId") REFERENCES "pull_request"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pull_request_review_comment" ADD CONSTRAINT "pull_request_review_comment_reviewId_fkey" FOREIGN KEY ("reviewId") REFERENCES "pull_request_review"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pull_request_review_comment" ADD CONSTRAINT "pull_request_review_comment_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "github_actor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "repository_label" ADD CONSTRAINT "repository_label_repositoryId_organizationId_fkey" FOREIGN KEY ("repositoryId", "organizationId") REFERENCES "repository"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "milestone" ADD CONSTRAINT "milestone_repositoryId_organizationId_fkey" FOREIGN KEY ("repositoryId", "organizationId") REFERENCES "repository"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "issue_label" ADD CONSTRAINT "issue_label_issueId_fkey" FOREIGN KEY ("issueId") REFERENCES "issue"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "issue_label" ADD CONSTRAINT "issue_label_labelId_fkey" FOREIGN KEY ("labelId") REFERENCES "repository_label"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "repository_commit" ADD CONSTRAINT "repository_commit_repositoryId_organizationId_fkey" FOREIGN KEY ("repositoryId", "organizationId") REFERENCES "repository"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "repository_commit" ADD CONSTRAINT "repository_commit_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "github_actor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "repository_commit" ADD CONSTRAINT "repository_commit_committerId_fkey" FOREIGN KEY ("committerId") REFERENCES "github_actor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "repository_contributor" ADD CONSTRAINT "repository_contributor_repositoryId_organizationId_fkey" FOREIGN KEY ("repositoryId", "organizationId") REFERENCES "repository"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "repository_contributor" ADD CONSTRAINT "repository_contributor_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "github_actor"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sync_run" ADD CONSTRAINT "sync_run_repositoryId_organizationId_fkey" FOREIGN KEY ("repositoryId", "organizationId") REFERENCES "repository"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "repository_metric_snapshot" ADD CONSTRAINT "repository_metric_snapshot_repositoryId_organizationId_fkey" FOREIGN KEY ("repositoryId", "organizationId") REFERENCES "repository"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

