-- Repair 2 / H6: bounded, resumable review synchronization.
--
-- `reviewDirty` is set when a PR is first stored or when its upstream snapshot
-- advances. `reviewAttemptedAt` rotates failures so one bad PR cannot occupy the
-- first batch forever, and `reviewSyncedAt` drives the periodic safety refresh.
ALTER TABLE "pull_request"
    ADD COLUMN "reviewDirty" BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN "reviewAttemptedAt" TIMESTAMP(3),
    ADD COLUMN "reviewSyncedAt" TIMESTAMP(3);

CREATE INDEX "pull_request_repositoryId_reviewDirty_reviewAttemptedAt_idx"
    ON "pull_request"("repositoryId", "reviewDirty", "reviewAttemptedAt");
