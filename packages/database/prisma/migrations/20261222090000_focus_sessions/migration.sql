-- CreateTable
CREATE TABLE "focus_session" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "repositoryId" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "targetMinutes" INTEGER NOT NULL DEFAULT 10,
    "status" TEXT NOT NULL DEFAULT 'active',
    "active" BOOLEAN DEFAULT true,
    "items" JSONB NOT NULL,
    "successes" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "focus_session_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "focus_session_memberId_startedAt_idx" ON "focus_session"("memberId", "startedAt");

-- CreateIndex
CREATE UNIQUE INDEX "focus_session_organizationId_userId_active_key" ON "focus_session"("organizationId", "userId", "active");

-- AddForeignKey
ALTER TABLE "focus_session" ADD CONSTRAINT "focus_session_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "member"("id") ON DELETE CASCADE ON UPDATE CASCADE;
