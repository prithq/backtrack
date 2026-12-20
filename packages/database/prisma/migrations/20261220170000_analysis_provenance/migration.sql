-- Existing rows have no independently verified managed or resolved identity.
ALTER TABLE "analysis" ADD COLUMN "managedRevision" INTEGER, ADD COLUMN "resolvedModel" TEXT;
ALTER TABLE "analysis_usage" ADD COLUMN "managedRevision" INTEGER, ADD COLUMN "resolvedModel" TEXT;
