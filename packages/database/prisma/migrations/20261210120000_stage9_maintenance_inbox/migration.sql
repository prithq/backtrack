-- Stage 9: additive personal inbox workflow state.
--
-- The decision row is personal to one member and one conversation. No GitHub
-- content is duplicated here: the inbox reads it from the authoritative issue,
-- pull-request, repository and action rows.

-- Composite relations need a unique target on Issue(id, organizationId).
CREATE UNIQUE INDEX "issue_id_organizationId_key"
ON "issue"("id", "organizationId");

CREATE TYPE "InboxItemWorkflowState" AS ENUM ('DEFERRED', 'DISMISSED');

CREATE TABLE "inbox_item_state" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "repositoryId" TEXT NOT NULL,
    "issueId" TEXT NOT NULL,
    "state" "InboxItemWorkflowState" NOT NULL,
    "deferUntil" TIMESTAMP(3),
    "dismissedReason" TEXT,
    "dismissedSeverity" TEXT,
    "dismissedReasonCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "inbox_item_state_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "inbox_item_state_organizationId_userId_issueId_key"
ON "inbox_item_state"("organizationId", "userId", "issueId");

CREATE INDEX "inbox_item_state_organizationId_userId_state_deferUntil_idx"
ON "inbox_item_state"("organizationId", "userId", "state", "deferUntil");

CREATE INDEX "inbox_item_state_repositoryId_idx" ON "inbox_item_state"("repositoryId");
CREATE INDEX "inbox_item_state_issueId_idx" ON "inbox_item_state"("issueId");

ALTER TABLE "inbox_item_state"
ADD CONSTRAINT "inbox_item_state_organizationId_fkey"
FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
ADD CONSTRAINT "inbox_item_state_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE,
ADD CONSTRAINT "inbox_item_state_repositoryId_organizationId_fkey"
FOREIGN KEY ("repositoryId", "organizationId") REFERENCES "repository"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE,
ADD CONSTRAINT "inbox_item_state_issueId_organizationId_fkey"
FOREIGN KEY ("issueId", "organizationId") REFERENCES "issue"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE,
ADD CONSTRAINT "inbox_item_state_defer_check"
CHECK (("state" = 'DEFERRED' AND "deferUntil" IS NOT NULL) OR ("state" = 'DISMISSED' AND "deferUntil" IS NULL));
