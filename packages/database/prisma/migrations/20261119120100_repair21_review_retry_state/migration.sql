-- Repair 2.1 / H7: per-PR review retry state.
--
-- A review failure for one pull request used to throw out of the review phase,
-- so commits never synchronized and the repository checkpoint never advanced.
-- Failures are now isolated per PR. These additive columns record the attempt
-- count, the last sanitized error, the next eligible retry time and the
-- dead-letter marker. Existing rows default to zero failures and no backoff,
-- so work already pending is retried on the next run.

ALTER TABLE "pull_request"
    ADD COLUMN "reviewFailures" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "reviewLastError" TEXT,
    ADD COLUMN "reviewNextAttemptAt" TIMESTAMP(3),
    ADD COLUMN "reviewDeadLetteredAt" TIMESTAMP(3);
