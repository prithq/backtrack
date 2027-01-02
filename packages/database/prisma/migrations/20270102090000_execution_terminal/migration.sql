-- Follow the existing action writer, including recovery outside the worker.
-- A remote outcome that cannot be confirmed must never appear successful.
CREATE FUNCTION backtrack_execution_terminal() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE "policy_execution"
  SET status = (CASE
      WHEN NEW.status = 'SUCCEEDED' THEN 'COMPLETED'
      WHEN NEW."errorCode" = 'GITHUB_OUTCOME_UNKNOWN' THEN 'UNKNOWN'
      ELSE 'FAILED'
    END)::"PolicyExecutionStatus",
    "activeLockKey" = NULL, "failureReason" = NEW."errorCode",
    "completedAt" = COALESCE(NEW."completedAt", CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),
    "updatedAt" = CURRENT_TIMESTAMP AT TIME ZONE 'UTC'
  WHERE "maintenanceActionId" = NEW.id AND "organizationId" = NEW."organizationId"
    AND "repositoryId" = NEW."repositoryId" AND "issueId" = NEW."targetIssueId"
    AND status IN ('QUEUED', 'EXECUTING');
  RETURN NEW;
END;
$$;

CREATE TRIGGER backtrack_action_terminal AFTER UPDATE OF status ON "maintenance_action"
FOR EACH ROW WHEN (NEW.status IN ('SUCCEEDED', 'FAILED') AND OLD.status IS DISTINCT FROM NEW.status)
EXECUTE FUNCTION backtrack_execution_terminal();
