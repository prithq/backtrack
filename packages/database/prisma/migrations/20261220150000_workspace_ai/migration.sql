-- AlterTable
ALTER TABLE "analysis" ADD COLUMN     "configurationRevision" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "decision" JSONB,
ADD COLUMN     "embeddingSpace" TEXT,
ADD COLUMN     "operatingMode" TEXT;

-- AlterTable
ALTER TABLE "analysis_usage" ADD COLUMN     "configurationRevision" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "operatingMode" TEXT;

-- CreateTable
CREATE TABLE "workspace_ai" (
    "organizationId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "configuration" JSONB NOT NULL,
    "vault" JSONB NOT NULL,
    "validation" TEXT NOT NULL DEFAULT 'unverified',
    "consentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "workspace_ai_pkey" PRIMARY KEY ("organizationId")
);

-- AddForeignKey
ALTER TABLE "workspace_ai" ADD CONSTRAINT "workspace_ai_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
