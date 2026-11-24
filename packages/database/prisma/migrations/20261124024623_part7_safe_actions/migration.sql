-- CreateEnum
CREATE TYPE "GitHubActionType" AS ENUM ('ISSUE_CLOSE', 'ISSUE_REOPEN', 'ISSUE_ASSIGN', 'ISSUE_UNASSIGN', 'ISSUE_ADD_LABEL', 'ISSUE_REMOVE_LABEL', 'PULL_CLOSE', 'PULL_REOPEN');

-- CreateEnum
CREATE TYPE "GitHubActionTargetType" AS ENUM ('ISSUE', 'PULL_REQUEST');

-- CreateEnum
CREATE TYPE "GitHubActionStatus" AS ENUM ('PENDING', 'RUNNING', 'SUCCEEDED', 'FAILED');

-- AlterTable
ALTER TABLE "github_installation" ADD COLUMN     "permissions" JSONB,
ADD COLUMN     "permissionsUpdatedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "maintenance_action" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "repositoryId" TEXT NOT NULL,
    "actorUserId" TEXT NOT NULL,
    "action" "GitHubActionType" NOT NULL,
    "targetType" "GitHubActionTargetType" NOT NULL,
    "targetIssueId" TEXT NOT NULL,
    "targetNumber" INTEGER NOT NULL,
    "targetTitle" TEXT NOT NULL,
    "targetHtmlUrl" TEXT NOT NULL,
    "targetStateAtRequest" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "requestPayload" JSONB NOT NULL,
    "expectedState" TEXT,
    "expectedUpdatedAt" TIMESTAMP(3),
    "status" "GitHubActionStatus" NOT NULL DEFAULT 'PENDING',
    "resultPayload" JSONB,
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "reversible" BOOLEAN NOT NULL DEFAULT true,
    "undoOfActionId" TEXT,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "maintenance_action_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "maintenance_action_repositoryId_createdAt_idx" ON "maintenance_action"("repositoryId", "createdAt");

-- CreateIndex
CREATE INDEX "maintenance_action_targetIssueId_createdAt_idx" ON "maintenance_action"("targetIssueId", "createdAt");

-- CreateIndex
CREATE INDEX "maintenance_action_status_createdAt_idx" ON "maintenance_action"("status", "createdAt");

-- CreateIndex
CREATE INDEX "maintenance_action_undoOfActionId_idx" ON "maintenance_action"("undoOfActionId");

-- CreateIndex
CREATE INDEX "maintenance_action_actorUserId_createdAt_idx" ON "maintenance_action"("actorUserId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "maintenance_action_organizationId_idempotencyKey_key" ON "maintenance_action"("organizationId", "idempotencyKey");

-- AddForeignKey
ALTER TABLE "maintenance_action" ADD CONSTRAINT "maintenance_action_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_action" ADD CONSTRAINT "maintenance_action_repositoryId_organizationId_fkey" FOREIGN KEY ("repositoryId", "organizationId") REFERENCES "repository"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_action" ADD CONSTRAINT "maintenance_action_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
