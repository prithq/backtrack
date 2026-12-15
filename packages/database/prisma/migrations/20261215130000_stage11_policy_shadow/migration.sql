-- Stage 11: repository policy-as-code and shadow-mode evaluations.
--
-- Revisions are immutable snapshots of the validated or invalid policy file.
-- Evaluations reference the exact revision. Stage 11 never writes to GitHub, so
-- a check constraint makes `executed = true` impossible at the database layer.

CREATE TYPE "RepositoryPolicyStatus" AS ENUM (
  'NOT_SYNCED', 'VALID', 'INVALID', 'MISSING', 'PERMISSION_REQUIRED', 'UNAVAILABLE'
);
CREATE TYPE "PolicyRevisionStatus" AS ENUM ('VALID', 'INVALID');
CREATE TYPE "PolicyMode" AS ENUM ('SHADOW', 'DISABLED');
CREATE TYPE "PolicyResourceKind" AS ENUM ('ISSUE', 'PULL_REQUEST');
CREATE TYPE "PolicyEvaluationTrigger" AS ENUM ('MANUAL', 'SYNC', 'SCHEDULE');
CREATE TYPE "PolicyEvaluationRunStatus" AS ENUM ('COMPLETED', 'PARTIAL', 'FAILED');
CREATE TYPE "PolicyEvaluationStatus" AS ENUM ('EVALUATED', 'PARTIAL', 'FAILED');

CREATE TABLE "repository_policy" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "repositoryId" TEXT NOT NULL,
    "status" "RepositoryPolicyStatus" NOT NULL DEFAULT 'NOT_SYNCED',
    "sourcePath" TEXT NOT NULL DEFAULT '.backtrack.yml',
    "sourceBranch" TEXT NOT NULL,
    "currentRevisionId" TEXT,
    "lastValidRevisionId" TEXT,
    "lastSyncedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "repository_policy_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "policy_revision" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "repositoryId" TEXT NOT NULL,
    "contentSha" TEXT NOT NULL,
    "commitSha" TEXT,
    "schemaVersion" INTEGER,
    "mode" "PolicyMode",
    "status" "PolicyRevisionStatus" NOT NULL,
    "source" TEXT NOT NULL,
    "sourceBytes" INTEGER NOT NULL,
    "config" JSONB,
    "errors" JSONB,
    "validationVersion" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "policy_revision_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "policy_evaluation_run" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "repositoryId" TEXT NOT NULL,
    "policyRevisionId" TEXT NOT NULL,
    "trigger" "PolicyEvaluationTrigger" NOT NULL DEFAULT 'MANUAL',
    "status" "PolicyEvaluationRunStatus" NOT NULL DEFAULT 'COMPLETED',
    "triggeredByUserId" TEXT,
    "idempotencyKey" TEXT,
    "resourceLimit" INTEGER NOT NULL,
    "evaluatedCount" INTEGER NOT NULL DEFAULT 0,
    "matchedCount" INTEGER NOT NULL DEFAULT 0,
    "simulatedCount" INTEGER NOT NULL DEFAULT 0,
    "blockedCount" INTEGER NOT NULL DEFAULT 0,
    "insufficientCount" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "policy_evaluation_run_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "policy_evaluation" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "repositoryId" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "policyRevisionId" TEXT NOT NULL,
    "issueId" TEXT NOT NULL,
    "resourceKind" "PolicyResourceKind" NOT NULL,
    "resourceNumber" INTEGER NOT NULL,
    "resourceTitle" TEXT NOT NULL,
    "resourceHtmlUrl" TEXT NOT NULL,
    "status" "PolicyEvaluationStatus" NOT NULL,
    "matched" BOOLEAN NOT NULL DEFAULT false,
    "rulesEvaluated" INTEGER NOT NULL,
    "matchedCount" INTEGER NOT NULL,
    "insufficientCount" INTEGER NOT NULL,
    "simulatedAction" BOOLEAN NOT NULL DEFAULT false,
    "executed" BOOLEAN NOT NULL DEFAULT false,
    "results" JSONB NOT NULL,
    "evaluatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "policy_evaluation_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "policy_evaluation_executed_check" CHECK ("executed" = false)
);

CREATE UNIQUE INDEX "repository_policy_repositoryId_key"
ON "repository_policy"("repositoryId");

CREATE UNIQUE INDEX "repository_policy_repositoryId_organizationId_key"
ON "repository_policy"("repositoryId", "organizationId");

CREATE INDEX "repository_policy_organizationId_status_idx"
ON "repository_policy"("organizationId", "status");

CREATE INDEX "repository_policy_repositoryId_idx"
ON "repository_policy"("repositoryId");

CREATE UNIQUE INDEX "policy_revision_repositoryId_contentSha_validationVersion_key"
ON "policy_revision"("repositoryId", "contentSha", "validationVersion");

CREATE UNIQUE INDEX "policy_revision_id_organizationId_key"
ON "policy_revision"("id", "organizationId");

CREATE INDEX "policy_revision_repositoryId_createdAt_idx"
ON "policy_revision"("repositoryId", "createdAt");

CREATE INDEX "policy_revision_organizationId_status_idx"
ON "policy_revision"("organizationId", "status");

CREATE UNIQUE INDEX "policy_evaluation_run_organizationId_idempotencyKey_key"
ON "policy_evaluation_run"("organizationId", "idempotencyKey");

CREATE UNIQUE INDEX "policy_evaluation_run_id_organizationId_key"
ON "policy_evaluation_run"("id", "organizationId");

CREATE INDEX "policy_evaluation_run_repositoryId_createdAt_idx"
ON "policy_evaluation_run"("repositoryId", "createdAt");

CREATE INDEX "policy_evaluation_run_policyRevisionId_idx"
ON "policy_evaluation_run"("policyRevisionId");

CREATE INDEX "policy_evaluation_repositoryId_evaluatedAt_idx"
ON "policy_evaluation"("repositoryId", "evaluatedAt");

CREATE INDEX "policy_evaluation_runId_idx"
ON "policy_evaluation"("runId");

CREATE INDEX "policy_evaluation_issueId_idx"
ON "policy_evaluation"("issueId");

CREATE INDEX "policy_evaluation_organizationId_status_idx"
ON "policy_evaluation"("organizationId", "status");

ALTER TABLE "repository_policy"
ADD CONSTRAINT "repository_policy_organizationId_fkey"
FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
ADD CONSTRAINT "repository_policy_repositoryId_organizationId_fkey"
FOREIGN KEY ("repositoryId", "organizationId") REFERENCES "repository"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "policy_revision"
ADD CONSTRAINT "policy_revision_organizationId_fkey"
FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
ADD CONSTRAINT "policy_revision_repositoryId_organizationId_fkey"
FOREIGN KEY ("repositoryId", "organizationId") REFERENCES "repository"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "policy_evaluation_run"
ADD CONSTRAINT "policy_evaluation_run_organizationId_fkey"
FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
ADD CONSTRAINT "policy_evaluation_run_repositoryId_organizationId_fkey"
FOREIGN KEY ("repositoryId", "organizationId") REFERENCES "repository"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE,
ADD CONSTRAINT "policy_evaluation_run_policyRevisionId_organizationId_fkey"
FOREIGN KEY ("policyRevisionId", "organizationId") REFERENCES "policy_revision"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
ADD CONSTRAINT "policy_evaluation_run_triggeredByUserId_fkey"
FOREIGN KEY ("triggeredByUserId") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "policy_evaluation"
ADD CONSTRAINT "policy_evaluation_organizationId_fkey"
FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
ADD CONSTRAINT "policy_evaluation_repositoryId_organizationId_fkey"
FOREIGN KEY ("repositoryId", "organizationId") REFERENCES "repository"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE,
ADD CONSTRAINT "policy_evaluation_runId_organizationId_fkey"
FOREIGN KEY ("runId", "organizationId") REFERENCES "policy_evaluation_run"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE,
ADD CONSTRAINT "policy_evaluation_policyRevisionId_organizationId_fkey"
FOREIGN KEY ("policyRevisionId", "organizationId") REFERENCES "policy_revision"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
ADD CONSTRAINT "policy_evaluation_issueId_organizationId_fkey"
FOREIGN KEY ("issueId", "organizationId") REFERENCES "issue"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;
