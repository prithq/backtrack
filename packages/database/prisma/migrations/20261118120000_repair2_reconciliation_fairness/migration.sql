-- Repair 2 / H5: reconciliation fairness.
--
-- A repository that keeps failing never advances `syncCheckpointAt`, so an
-- ordering keyed only on the checkpoint kept selecting it first on every sweep.
-- The last attempt is now stamped when a job is enqueued and used to rotate
-- attempted repositories behind work that has not been tried yet.
ALTER TABLE "repository" ADD COLUMN "reconcileAttemptedAt" TIMESTAMP(3);

CREATE INDEX "repository_availability_isActive_reconcileAttemptedAt_idx"
    ON "repository"("availability", "isActive", "reconcileAttemptedAt");
