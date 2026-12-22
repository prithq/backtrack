ALTER TABLE "repository" ADD COLUMN "gateRequireEnvironment" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "gate_review" (
  "id" SERIAL PRIMARY KEY,
  "analysisId" TEXT NOT NULL REFERENCES "analysis"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "reviewerId" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "gate_review_analysisId_id_idx" ON "gate_review"("analysisId", "id");
