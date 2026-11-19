-- Repair 2.1 / H6: one active reconciliation run per repository.
--
-- Concurrent schedulers previously selected the same repository and created
-- multiple PENDING runs. A nullable, unique claim key lets PostgreSQL enforce
-- "at most one active reconciliation run" while still allowing any number of
-- historical terminal runs (NULL values do not conflict in a unique index).
--
-- The column is populated only while a reconciliation run is PENDING/RUNNING
-- and is cleared on completion, failure or cancellation.

ALTER TABLE "sync_run" ADD COLUMN "activeReconciliationKey" TEXT;

-- Existing installations may already contain duplicate active runs from the
-- pre-fix scheduler. Keep the newest run per repository and fail the older
-- ones so the unique index can be created. No domain data is touched and no
-- rows are deleted.
WITH ranked AS (
    SELECT
        "id",
        ROW_NUMBER() OVER (
            PARTITION BY "repositoryId"
            ORDER BY "createdAt" DESC, "id" DESC
        ) AS "rank"
    FROM "sync_run"
    WHERE "type" = 'RECONCILIATION'
      AND "status" IN ('PENDING', 'RUNNING')
)
UPDATE "sync_run" AS run
SET
    "status" = 'FAILED',
    "completedAt" = NOW(),
    "error" = 'Superseded by Repair 2.1 active reconciliation run'
FROM ranked
WHERE run."id" = ranked."id"
  AND ranked."rank" > 1;

UPDATE "sync_run"
SET "activeReconciliationKey" = "repositoryId"
WHERE "type" = 'RECONCILIATION'
  AND "status" IN ('PENDING', 'RUNNING');

CREATE UNIQUE INDEX "sync_run_activeReconciliationKey_key"
    ON "sync_run"("activeReconciliationKey");
