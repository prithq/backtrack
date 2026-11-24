-- CreateEnum
CREATE TYPE "NotificationCategory" AS ENUM ('ACTION_COMPLETION', 'GITHUB_ACTIVITY', 'MAINTENANCE_ATTENTION');

-- CreateEnum
CREATE TYPE "AttentionNotificationSubjectKind" AS ENUM ('ISSUE', 'PULL_REQUEST');

-- CreateEnum
CREATE TYPE "AttentionNotificationSeverity" AS ENUM ('NOW', 'SOON', 'WATCH');

-- AlterTable
ALTER TABLE "maintenance_action" ADD COLUMN     "batchId" TEXT,
ADD COLUMN     "batchRequestedCount" INTEGER,
ADD COLUMN     "batchSkippedCount" INTEGER;

-- AlterTable
ALTER TABLE "repository" ADD COLUMN     "attentionScannedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "notification" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "recipientUserId" TEXT NOT NULL,
    "category" "NotificationCategory" NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "readAt" TIMESTAMP(3),
    "dismissedAt" TIMESTAMP(3),
    "repositoryId" TEXT,
    "issueId" TEXT,
    "actionId" TEXT,
    "metadata" JSONB,
    "dedupeKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_preference" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "category" "NotificationCategory" NOT NULL,
    "enabled" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "notification_preference_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attention_notification_state" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "repositoryId" TEXT NOT NULL,
    "subjectKind" "AttentionNotificationSubjectKind" NOT NULL,
    "subjectId" TEXT NOT NULL,
    "issueId" TEXT,
    "severity" "AttentionNotificationSeverity" NOT NULL,
    "reasonCode" TEXT NOT NULL,
    "number" INTEGER,
    "title" TEXT,
    "htmlUrl" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "lastBecameNowAt" TIMESTAMP(3),
    "notifiedAt" TIMESTAMP(3),
    "firstDetectedAt" TIMESTAMP(3) NOT NULL,
    "lastDetectedAt" TIMESTAMP(3) NOT NULL,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "attention_notification_state_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "notification_dedupeKey_key" ON "notification"("dedupeKey");

-- CreateIndex
CREATE INDEX "notification_recipientUserId_organizationId_createdAt_idx" ON "notification"("recipientUserId", "organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "notification_recipientUserId_organizationId_readAt_idx" ON "notification"("recipientUserId", "organizationId", "readAt");

-- CreateIndex
CREATE INDEX "notification_organizationId_createdAt_idx" ON "notification"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "notification_repositoryId_idx" ON "notification"("repositoryId");

-- CreateIndex
CREATE INDEX "notification_issueId_idx" ON "notification"("issueId");

-- CreateIndex
CREATE INDEX "notification_actionId_idx" ON "notification"("actionId");

-- CreateIndex
CREATE INDEX "notification_preference_organizationId_category_enabled_idx" ON "notification_preference"("organizationId", "category", "enabled");

-- CreateIndex
CREATE INDEX "notification_preference_userId_idx" ON "notification_preference"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "notification_preference_organizationId_userId_category_key" ON "notification_preference"("organizationId", "userId", "category");

-- CreateIndex
CREATE INDEX "attention_notification_state_organizationId_active_idx" ON "attention_notification_state"("organizationId", "active");

-- CreateIndex
CREATE INDEX "attention_notification_state_repositoryId_active_idx" ON "attention_notification_state"("repositoryId", "active");

-- CreateIndex
CREATE INDEX "attention_notification_state_issueId_idx" ON "attention_notification_state"("issueId");

-- CreateIndex
CREATE UNIQUE INDEX "attention_notification_state_repositoryId_subjectKind_subje_key" ON "attention_notification_state"("repositoryId", "subjectKind", "subjectId");

-- CreateIndex
CREATE INDEX "maintenance_action_batchId_idx" ON "maintenance_action"("batchId");

-- CreateIndex
CREATE INDEX "repository_availability_isActive_attentionScannedAt_idx" ON "repository"("availability", "isActive", "attentionScannedAt");

-- AddForeignKey
ALTER TABLE "notification" ADD CONSTRAINT "notification_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification" ADD CONSTRAINT "notification_recipientUserId_fkey" FOREIGN KEY ("recipientUserId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification" ADD CONSTRAINT "notification_repositoryId_fkey" FOREIGN KEY ("repositoryId") REFERENCES "repository"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification" ADD CONSTRAINT "notification_issueId_fkey" FOREIGN KEY ("issueId") REFERENCES "issue"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification" ADD CONSTRAINT "notification_actionId_fkey" FOREIGN KEY ("actionId") REFERENCES "maintenance_action"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_preference" ADD CONSTRAINT "notification_preference_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_preference" ADD CONSTRAINT "notification_preference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attention_notification_state" ADD CONSTRAINT "attention_notification_state_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attention_notification_state" ADD CONSTRAINT "attention_notification_state_repositoryId_fkey" FOREIGN KEY ("repositoryId") REFERENCES "repository"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attention_notification_state" ADD CONSTRAINT "attention_notification_state_issueId_fkey" FOREIGN KEY ("issueId") REFERENCES "issue"("id") ON DELETE SET NULL ON UPDATE CASCADE;
