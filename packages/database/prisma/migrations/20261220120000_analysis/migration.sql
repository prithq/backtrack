-- CreateEnum
CREATE TYPE "AnalysisStatus" AS ENUM ('PENDING', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELLED', 'STALE');

-- CreateTable
CREATE TABLE "analysis" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "repositoryId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "operation" TEXT NOT NULL,
    "analyzerVersion" TEXT NOT NULL,
    "promptVersion" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "dimensions" INTEGER,
    "embedding" DOUBLE PRECISION[] DEFAULT ARRAY[]::DOUBLE PRECISION[],
    "finding" JSONB,
    "status" "AnalysisStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "failure" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "analysis_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "analysis_usage" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "repositoryId" TEXT NOT NULL,
    "analysisId" TEXT NOT NULL,
    "attempt" INTEGER NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "operation" TEXT NOT NULL,
    "inputTokens" INTEGER,
    "outputTokens" INTEGER,
    "chargedTokens" INTEGER NOT NULL,
    "outcome" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "analysis_usage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "analysis_dedupeKey_key" ON "analysis"("dedupeKey");

-- CreateIndex
CREATE INDEX "analysis_organizationId_repositoryId_source_revision_idx" ON "analysis"("organizationId", "repositoryId", "source", "revision");

-- CreateIndex
CREATE INDEX "analysis_usage_organizationId_createdAt_idx" ON "analysis_usage"("organizationId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "analysis_usage_analysisId_attempt_key" ON "analysis_usage"("analysisId", "attempt");

-- AddForeignKey
ALTER TABLE "analysis" ADD CONSTRAINT "analysis_repositoryId_organizationId_fkey" FOREIGN KEY ("repositoryId", "organizationId") REFERENCES "repository"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

