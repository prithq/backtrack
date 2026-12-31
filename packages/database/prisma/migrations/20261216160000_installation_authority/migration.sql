-- No historical row provides human proof. Preserve links and quarantine them.
ALTER TABLE "github_installation"
  ADD COLUMN "verifiedAt" TIMESTAMP(3),
  ADD COLUMN "verifiedAccountId" BIGINT,
  ADD COLUMN "verifiedGithubUserId" BIGINT,
  ADD COLUMN "verifiedByUserId" TEXT,
  ADD CONSTRAINT "installation_proof_complete" CHECK (
    "verifiedAt" IS NULL OR (
      "verifiedAccountId" IS NOT NULL AND "verifiedGithubUserId" IS NOT NULL
      AND "verifiedByUserId" IS NOT NULL AND "status" <> 'DELETED' AND "deletedAt" IS NULL
    )
  );

-- In-flight legacy states lack session and identity bindings and will be rejected.
ALTER TABLE "github_installation_state"
  ADD COLUMN "sessionHash" TEXT,
  ADD COLUMN "githubUserId" BIGINT,
  ADD COLUMN "installationId" BIGINT;
