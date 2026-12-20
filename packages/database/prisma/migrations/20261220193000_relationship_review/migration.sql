-- CreateTable
CREATE TABLE "relationship_review" (
    "organizationId" TEXT NOT NULL,
    "repositoryId" TEXT NOT NULL,
    "recommendation" TEXT NOT NULL,
    "sources" JSONB NOT NULL,
    "outcome" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "reviewerId" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "relationship_review_pkey" PRIMARY KEY ("organizationId","repositoryId","recommendation")
);

-- AddForeignKey
ALTER TABLE "relationship_review" ADD CONSTRAINT "relationship_review_repositoryId_organizationId_fkey" FOREIGN KEY ("repositoryId", "organizationId") REFERENCES "repository"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;
