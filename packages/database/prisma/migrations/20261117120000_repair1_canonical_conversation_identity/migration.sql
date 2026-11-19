-- Repair 1: canonical conversation identity.
--
-- GitHub issues and pull requests share one repository-scoped number sequence,
-- so (repositoryId, number) is the only stable identity for a conversation.
-- The original unique key on githubIssueId allowed one PR to be stored twice:
-- once from the pull_request payload (pull_request.id) and once from an issues
-- or issue_comment payload (issue.id), because GitHub assigns those two objects
-- different numeric ids.

-- Drop the old uniqueness first so duplicate conversations can be merged.
DROP INDEX "issue_repositoryId_githubIssueId_key";

-- Map every duplicate conversation to a single keeper. A row that already has a
-- pull_request child wins; otherwise the oldest row (by remote creation) wins.
CREATE TEMP TABLE "_issue_repair_map" AS
WITH ranked AS (
  SELECT
    i."id",
    i."repositoryId",
    i."number",
    ROW_NUMBER() OVER (
      PARTITION BY i."repositoryId", i."number"
      ORDER BY (pr."id" IS NOT NULL) DESC, i."remoteCreatedAt" ASC, i."id" ASC
    ) AS rank
  FROM "issue" i
  LEFT JOIN "pull_request" pr ON pr."issueId" = i."id"
)
SELECT loser."id" AS loser_id, keeper."id" AS keeper_id
FROM ranked loser
JOIN ranked keeper
  ON keeper."repositoryId" = loser."repositoryId"
 AND keeper."number" = loser."number"
 AND keeper.rank = 1
WHERE loser.rank > 1;

-- Re-point every child relation before deleting the duplicate issue rows.
UPDATE "pull_request" pr
SET "issueId" = map.keeper_id
FROM "_issue_repair_map" map
WHERE pr."issueId" = map.loser_id;

UPDATE "issue_comment" c
SET "issueId" = map.keeper_id
FROM "_issue_repair_map" map
WHERE c."issueId" = map.loser_id;

-- Join rows are moved only when the keeper does not already contain the same
-- actor/label; the remainder are removed together with the duplicate row.
UPDATE "issue_assignee" a
SET "issueId" = map.keeper_id
FROM "_issue_repair_map" map
WHERE a."issueId" = map.loser_id
  AND NOT EXISTS (
    SELECT 1
    FROM "issue_assignee" existing
    WHERE existing."issueId" = map.keeper_id
      AND existing."actorId" = a."actorId"
  );

DELETE FROM "issue_assignee" a
USING "_issue_repair_map" map
WHERE a."issueId" = map.loser_id;

UPDATE "issue_label" l
SET "issueId" = map.keeper_id
FROM "_issue_repair_map" map
WHERE l."issueId" = map.loser_id
  AND NOT EXISTS (
    SELECT 1
    FROM "issue_label" existing
    WHERE existing."issueId" = map.keeper_id
      AND existing."labelId" = l."labelId"
  );

DELETE FROM "issue_label" l
USING "_issue_repair_map" map
WHERE l."issueId" = map.loser_id;

DELETE FROM "issue" i
USING "_issue_repair_map" map
WHERE i."id" = map.loser_id;

DROP TABLE "_issue_repair_map";

-- The unique index supersedes the non-unique lookup index.
DROP INDEX "issue_repositoryId_number_idx";
CREATE UNIQUE INDEX "issue_repositoryId_number_key" ON "issue"("repositoryId", "number");
