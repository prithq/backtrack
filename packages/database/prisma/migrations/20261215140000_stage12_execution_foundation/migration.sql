-- Stage 12: execution foundation.
--
-- PolicyExecution is the explicit bridge between an immutable policy
-- evaluation and the existing MaintenanceAction/outbox worker. It is not a
-- second executor. The existing policy_evaluation.executed = false invariant
-- remains untouched.

CREATE TYPE "PolicyExecutionMode" AS ENUM ('HUMAN', 'AUTOMATED');
CREATE TYPE "PolicyExecutionStatus" AS ENUM (
  'APPROVED',
  'QUEUED',
  'EXECUTING',
  'COMPLETED',
  'FAILED',
  'UNKNOWN',
  'INVALIDATED',
  'EXPIRED',
  'CANCELLED',
  'COMPENSATION_PENDING',
  'COMPENSATED',
  'COMPENSATION_FAILED'
);

CREATE UNIQUE INDEX "maintenance_action_id_organizationId_key"
ON "maintenance_action"("id", "organizationId");

CREATE UNIQUE INDEX "policy_evaluation_id_organizationId_key"
ON "policy_evaluation"("id", "organizationId");

CREATE TABLE "policy_execution" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "repositoryId" TEXT NOT NULL,
  "evaluationId" TEXT NOT NULL,
  "policyRevisionId" TEXT NOT NULL,
  "ruleId" TEXT NOT NULL,
  "issueId" TEXT NOT NULL,
  "action" "GitHubActionType" NOT NULL,
  "targetType" "GitHubActionTargetType" NOT NULL,
  "requestPayload" JSONB NOT NULL,
  "actionFingerprint" TEXT NOT NULL,
  "evidenceSignature" TEXT NOT NULL,
  "mode" "PolicyExecutionMode" NOT NULL,
  "status" "PolicyExecutionStatus" NOT NULL DEFAULT 'APPROVED',
  "approvedByUserId" TEXT,
  "approvedAt" TIMESTAMP(3),
  "expiresAt" TIMESTAMP(3),
  "activeLockKey" TEXT,
  "dedupeKey" TEXT,
  "idempotencyKey" TEXT NOT NULL,
  "maintenanceActionId" TEXT,
  "compensationActionId" TEXT,
  "safetyChecks" JSONB,
  "blockedReason" TEXT,
  "failureReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "completedAt" TIMESTAMP(3),
  CONSTRAINT "policy_execution_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "policy_execution_automation_dedupe_check"
    CHECK ("mode" <> 'AUTOMATED' OR "dedupeKey" IS NOT NULL),
  CONSTRAINT "policy_execution_active_lock_check"
    CHECK (
      "activeLockKey" IS NULL OR
      "status" IN ('APPROVED', 'QUEUED', 'EXECUTING', 'COMPENSATION_PENDING')
    )
);

CREATE UNIQUE INDEX "policy_execution_organizationId_idempotencyKey_key"
ON "policy_execution"("organizationId", "idempotencyKey");

CREATE UNIQUE INDEX "policy_execution_organizationId_activeLockKey_key"
ON "policy_execution"("organizationId", "activeLockKey");

CREATE UNIQUE INDEX "policy_execution_organizationId_dedupeKey_key"
ON "policy_execution"("organizationId", "dedupeKey");

CREATE UNIQUE INDEX "policy_execution_maintenanceActionId_key"
ON "policy_execution"("maintenanceActionId");

CREATE UNIQUE INDEX "policy_execution_compensationActionId_key"
ON "policy_execution"("compensationActionId");

CREATE UNIQUE INDEX "policy_execution_maintenanceActionId_organizationId_key"
ON "policy_execution"("maintenanceActionId", "organizationId");

CREATE UNIQUE INDEX "policy_execution_compensationActionId_organizationId_key"
ON "policy_execution"("compensationActionId", "organizationId");

CREATE INDEX "policy_execution_repositoryId_createdAt_idx"
ON "policy_execution"("repositoryId", "createdAt");

CREATE INDEX "policy_execution_evaluationId_idx"
ON "policy_execution"("evaluationId");

CREATE INDEX "policy_execution_issueId_idx"
ON "policy_execution"("issueId");

CREATE INDEX "policy_execution_activeLockKey_idx"
ON "policy_execution"("activeLockKey");

CREATE INDEX "policy_execution_maintenanceActionId_idx"
ON "policy_execution"("maintenanceActionId");

CREATE INDEX "policy_execution_compensationActionId_idx"
ON "policy_execution"("compensationActionId");

ALTER TABLE "policy_execution"
ADD CONSTRAINT "policy_execution_organizationId_fkey"
FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
ADD CONSTRAINT "policy_execution_repositoryId_organizationId_fkey"
FOREIGN KEY ("repositoryId", "organizationId") REFERENCES "repository"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE,
ADD CONSTRAINT "policy_execution_evaluationId_organizationId_fkey"
FOREIGN KEY ("evaluationId", "organizationId") REFERENCES "policy_evaluation"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
ADD CONSTRAINT "policy_execution_policyRevisionId_organizationId_fkey"
FOREIGN KEY ("policyRevisionId", "organizationId") REFERENCES "policy_revision"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
ADD CONSTRAINT "policy_execution_issueId_organizationId_fkey"
FOREIGN KEY ("issueId", "organizationId") REFERENCES "issue"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE,
ADD CONSTRAINT "policy_execution_approvedByUserId_fkey"
FOREIGN KEY ("approvedByUserId") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE,
ADD CONSTRAINT "policy_execution_maintenanceActionId_organizationId_fkey"
FOREIGN KEY ("maintenanceActionId", "organizationId") REFERENCES "maintenance_action"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
ADD CONSTRAINT "policy_execution_compensationActionId_organizationId_fkey"
FOREIGN KEY ("compensationActionId", "organizationId") REFERENCES "maintenance_action"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;
