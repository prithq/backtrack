-- Stage 10: append-only maintainer decisions for evidence-based intelligence.
--
-- Finding content is derived from issue/comment/review rows on every read. This
-- table stores only the decision, the evidence signature the maintainer saw, and
-- who recorded it, so history remains auditable without duplicating GitHub data.

CREATE TYPE "IntelligenceDecisionKind" AS ENUM ('FINDING', 'RELATIONSHIP', 'STALENESS');

CREATE TYPE "IntelligenceDecisionValue" AS ENUM (
    'DISMISSED',
    'NOT_APPLICABLE',
    'CONFIRMED_DUPLICATE',
    'RELATED',
    'EXEMPT',
    'BLOCKED',
    'WAITING_FOR_MAINTAINER',
    'WAITING_FOR_CONTRIBUTOR',
    'WAITING_FOR_REVIEW',
    'AWAITING_INFORMATION',
    'UNKNOWN',
    'AUTO'
);

CREATE TABLE "intelligence_decision" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "repositoryId" TEXT NOT NULL,
    "issueId" TEXT NOT NULL,
    "relatedIssueId" TEXT,
    "kind" "IntelligenceDecisionKind" NOT NULL,
    "key" TEXT NOT NULL,
    "value" "IntelligenceDecisionValue" NOT NULL,
    "note" TEXT,
    "evidenceSignature" TEXT NOT NULL DEFAULT '',
    "actorUserId" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "intelligence_decision_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "intelligence_decision_organizationId_idempotencyKey_key"
ON "intelligence_decision"("organizationId", "idempotencyKey");

CREATE INDEX "intelligence_decision_organizationId_issueId_kind_key_createdAt_idx"
ON "intelligence_decision"("organizationId", "issueId", "kind", "key", "createdAt");

CREATE INDEX "intelligence_decision_repositoryId_idx"
ON "intelligence_decision"("repositoryId");

CREATE INDEX "intelligence_decision_relatedIssueId_idx"
ON "intelligence_decision"("relatedIssueId");

CREATE INDEX "intelligence_decision_organizationId_kind_createdAt_idx"
ON "intelligence_decision"("organizationId", "kind", "createdAt");

ALTER TABLE "intelligence_decision"
ADD CONSTRAINT "intelligence_decision_organizationId_fkey"
FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
ADD CONSTRAINT "intelligence_decision_repositoryId_organizationId_fkey"
FOREIGN KEY ("repositoryId", "organizationId") REFERENCES "repository"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE,
ADD CONSTRAINT "intelligence_decision_issueId_organizationId_fkey"
FOREIGN KEY ("issueId", "organizationId") REFERENCES "issue"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE,
ADD CONSTRAINT "intelligence_decision_actorUserId_fkey"
FOREIGN KEY ("actorUserId") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
