import { prisma } from "../repository-access.js";
import { Prisma } from "@backtrack/database";
import type { Request } from "express";

import { ApiError } from "../errors.js";
import { parseInput } from "../http/validate.js";
import { getAuthContext } from "../middleware/auth.middleware.js";
import { requireGitHubManagement, requireMembership } from "../auth/workspace.js";
import { ensurePermissions } from "../actions/service.js";
import { evaluatePolicy } from "./evaluator.js";
import {
  canReadRepositoryContents,
  fetchRepositoryPolicyFile
} from "./github.js";
import { loadPolicyCandidates } from "./intelligence.js";
import {
  POLICY_ACTION_REGISTRY,
  POLICY_SAFETY_VERSION,
  AUTONOMOUS_EXECUTION_ENABLED
} from "./actions.js";
import {
  POLICY_SCHEMA_VERSION,
  POLICY_VALIDATION_VERSION,
  parsePolicyYaml,
  policyConfigSchema,
  policyContentHash,
  type PolicyConfig,
  type PolicyRuleConfig
} from "./schema.js";
import {
  policyEvaluateQuerySchema,
  policyEvaluationsQuerySchema,
  policyIdempotencyKeySchema,
  policyValidateSchema
} from "./schemas.js";
import type {
  PolicyEvaluationDto,
  PolicyEvaluationPageDto,
  PolicyEvaluationRunDto,
  PolicyRevisionRef,
  PolicyRevisionSummary,
  PolicyRuleSummary,
  PolicyValidationResponse,
  RepositoryPolicyDto
} from "./types.js";
import type { PolicyRuleResult } from "./types.js";

const POLICY_STALE_AFTER_MS = 24 * 60 * 60 * 1000;
const POLICY_EVALUATION_RETENTION_DAYS = 180;

type RepositoryRow = {
  id: string;
  organizationId: string;
  name: string;
  fullName: string;
  ownerLogin: string;
  defaultBranch: string;
  availability: string;
  isActive: boolean;
  isArchived: boolean;
  installation: {
    id: string;
    githubInstallationId: bigint;
    status: string;
    permissions: unknown;
    permissionsUpdatedAt: Date | null;
    deletedAt: Date | null;
  };
  policy: {
    id: string;
    status: string;
    sourcePath: string;
    sourceBranch: string;
    currentRevisionId: string | null;
    lastValidRevisionId: string | null;
    lastSyncedAt: Date | null;
    lastError: string | null;
    updatedAt: Date;
  } | null;
};

const permissionMap = (value: unknown): Record<string, string> | null => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const entries = Object.entries(value).filter(
    (entry): entry is [string, string] => typeof entry[1] === "string"
  );
  return entries.length > 0 ? Object.fromEntries(entries) : null;
};

const revisionStatus = (value: string): "valid" | "invalid" =>
  value === "VALID" ? "valid" : "invalid";

const revisionSummary = (row: {
  id: string;
  status: string;
  contentSha: string;
  commitSha: string | null;
  schemaVersion: number | null;
  mode: string | null;
  sourceBytes: number;
  validationVersion: string;
  errors: unknown;
  createdAt: Date;
}): PolicyRevisionSummary => ({
  id: row.id,
  status: revisionStatus(row.status),
  contentSha: row.contentSha,
  commitSha: row.commitSha,
  schemaVersion: row.schemaVersion,
  mode:
    row.mode === "SHADOW" ? "shadow" : row.mode === "DISABLED" ? "disabled" : null,
  sourceBytes: row.sourceBytes,
  validationVersion: row.validationVersion,
  errors: Array.isArray(row.errors)
    ? row.errors
        .filter(
          (entry): entry is { path: string; message: string; code: string } =>
            typeof entry === "object" &&
            entry !== null &&
            typeof (entry as { message?: unknown }).message === "string"
        )
        .map((entry) => ({
          path: entry.path ?? "policy",
          message: entry.message,
          code: entry.code ?? "VALIDATION_ERROR"
        }))
    : [],
  createdAt: row.createdAt.toISOString()
});

const configFromRevision = (config: unknown): PolicyConfig | null => {
  const parsed = policyConfigSchema.safeParse(config);
  return parsed.success ? parsed.data : null;
};

const conditionSummary = (rule: PolicyRuleConfig): string => {
  const parts: string[] = [];
  const intelligence = rule.when.intelligence;
  if (intelligence.type === "contribution_quality") {
    parts.push(
      `Contribution quality: ${intelligence.finding}${
        intelligence.min_confidence
          ? ` at ${intelligence.min_confidence}+ confidence`
          : ""
      }`
    );
  } else if (intelligence.type === "waiting_context") {
    parts.push(
      `Waiting context: ${intelligence.state.replaceAll("_", " ")}${
        intelligence.inactive_days !== undefined
          ? ` for ${intelligence.inactive_days}+ days`
          : ""
      }${intelligence.min_confidence ? ` at ${intelligence.min_confidence}+ confidence` : ""}`
    );
  } else {
    parts.push(
      `Relationship: ${intelligence.relationship.replaceAll("_", " ")}${
        intelligence.min_confidence
          ? ` at ${intelligence.min_confidence}+ confidence`
          : ""
      }`
    );
  }
  const resource = rule.when.resource;
  if (resource?.kind) parts.push(`${resource.kind} only`);
  if (resource?.labels_any?.length) {
    parts.push(`labels any of ${resource.labels_any.join(", ")}`);
  }
  return parts.join(" · ");
};

const ruleSummary = (
  rule: PolicyRuleConfig,
  defaults: { trust: string }
): PolicyRuleSummary => ({
  id: rule.id,
  description: rule.description,
  enabled: rule.enabled,
  trust: (rule.trust ?? defaults.trust) as PolicyRuleSummary["trust"],
  condition: conditionSummary(rule),
  action: rule.action
    ? {
        type: rule.action.type,
        label:
          POLICY_ACTION_REGISTRY[rule.action.type]?.label ?? rule.action.type,
        login: rule.action.login ?? null
      }
    : null
});

const loadRepository = async (
  organizationId: string,
  repositoryId: string
): Promise<RepositoryRow> => {
  const repository = await prisma.repository.findFirst({
    where: { id: repositoryId, organizationId },
    select: {
      id: true,
      organizationId: true,
      name: true,
      fullName: true,
      ownerLogin: true,
      defaultBranch: true,
      availability: true,
      isActive: true,
      isArchived: true,
      installation: {
        select: {
          id: true,
          githubInstallationId: true,
          status: true,
          permissions: true,
          permissionsUpdatedAt: true,
          deletedAt: true
        }
      },
      policy: {
        select: {
          id: true,
          status: true,
          sourcePath: true,
          sourceBranch: true,
          currentRevisionId: true,
          lastValidRevisionId: true,
          lastSyncedAt: true,
          lastError: true,
          updatedAt: true
        }
      }
    }
  });
  if (!repository) {
    throw new ApiError(404, "NOT_FOUND", "Repository not found");
  }
  return repository as RepositoryRow;
};

const repositoryAvailable = (repository: RepositoryRow): boolean =>
  repository.availability === "AVAILABLE" && !repository.isArchived;

const installationActive = (repository: RepositoryRow): boolean =>
  repository.installation.status === "ACTIVE" &&
  repository.installation.deletedAt === null;

const policyDto = async (
  repository: RepositoryRow,
  revisionRows: {
    id: string;
    status: string;
    contentSha: string;
    commitSha: string | null;
    schemaVersion: number | null;
    mode: string | null;
    source: string;
    sourceBytes: number;
    config: unknown;
    errors: unknown;
    validationVersion: string;
    createdAt: Date;
  }[]
): Promise<RepositoryPolicyDto> => {
  const policy = repository.policy;
  const available = repositoryAvailable(repository);
  const activeInstallation = installationActive(repository);
  const permissions = permissionMap(repository.installation.permissions);
  const contentsRead = canReadRepositoryContents(permissions);
  const issuesWrite = permissions?.issues === "write";

  const byId = new Map(revisionRows.map((row) => [row.id, row]));
  const currentRevision =
    policy?.currentRevisionId ? byId.get(policy.currentRevisionId) ?? null : null;
  const lastValidRevision =
    policy?.lastValidRevisionId ? byId.get(policy.lastValidRevisionId) ?? null : null;
  const config = currentRevision ? configFromRevision(currentRevision.config) : null;
  const storedStatus = policy?.status.toLowerCase() ?? "not_synced";
  const status = available && activeInstallation ? storedStatus : "unavailable";
  const stale =
    !policy?.lastSyncedAt ||
    Date.now() - policy.lastSyncedAt.getTime() > POLICY_STALE_AFTER_MS;

  const defaults = config
    ? { trust: config.defaults?.trust ?? "observe" }
    : null;

  const rules = config
    ? config.rules.map((rule) => ruleSummary(rule, { trust: defaults?.trust ?? "observe" }))
    : [];

  const validationErrors =
    currentRevision?.status === "INVALID"
      ? revisionSummary(currentRevision).errors
      : [];

  return {
    repository: {
      id: repository.id,
      name: repository.name,
      fullName: repository.fullName,
      defaultBranch: repository.defaultBranch
    },
    status: status as RepositoryPolicyDto["status"],
    sourcePath: policy?.sourcePath ?? ".backtrack.yml",
    sourceBranch: policy?.sourceBranch ?? repository.defaultBranch,
    mode: config?.mode ?? null,
    defaults,
    rules,
    revision: currentRevision ? revisionSummary(currentRevision) : null,
    lastValidRevision: lastValidRevision
      ? revisionSummary(lastValidRevision)
      : null,
    revisions: revisionRows.slice(0, 5).map(revisionSummary),
    active:
      status === "valid" && available && activeInstallation && config !== null,
    lastSyncedAt: policy?.lastSyncedAt?.toISOString() ?? null,
    lastError:
      !available || !activeInstallation
        ? "The repository or GitHub App installation is not currently available."
        : policy?.lastError ?? null,
    stale,
    source: currentRevision?.source ?? null,
    lastValidSource: lastValidRevision?.source ?? null,
    validationErrors,
    permissions: {
      known: permissions !== null,
      contentsRead,
      issuesWrite,
      permissionsUpdatedAt:
        repository.installation.permissionsUpdatedAt?.toISOString() ?? null
    },
    safety: {
      version: POLICY_SAFETY_VERSION,
      shadowOnly: true,
      autonomousExecutionEnabled: AUTONOMOUS_EXECUTION_ENABLED,
      maximumEffectivePermission: "suggest",
      limitations: [
        "Stage 11 evaluates policies in shadow mode only. No GitHub action is executed.",
        "act and act_with_undo are modeled and validated but capped at suggest. Automatic execution is not enabled.",
        "Policy configuration comes from .backtrack.yml on the default branch. The App needs Contents: Read to refresh it.",
        "Policies cannot grant permissions, target resources outside this repository, or bypass the existing action safety checks.",
        "Evaluations cover a bounded page of current inbox items, not the entire repository backlog.",
        "A stale or invalid policy is shown for inspection but cannot authorize automated execution."
      ]
    }
  };
};

const loadPolicyDto = async (
  organizationId: string,
  repositoryId: string
): Promise<RepositoryPolicyDto> => {
  const repository = await loadRepository(organizationId, repositoryId);
  const revisionRows = await prisma.policyRevision.findMany({
    where: { organizationId, repositoryId },
    orderBy: { createdAt: "desc" },
    take: 25,
    select: {
      id: true,
      status: true,
      contentSha: true,
      commitSha: true,
      schemaVersion: true,
      mode: true,
      source: true,
      sourceBytes: true,
      config: true,
      errors: true,
      validationVersion: true,
      createdAt: true
    }
  });

  const currentId = repository.policy?.currentRevisionId;
  const lastValidId = repository.policy?.lastValidRevisionId;
  const missingIds = [currentId, lastValidId].filter(
    (id): id is string => Boolean(id) && !revisionRows.some((row) => row.id === id)
  );
  if (missingIds.length > 0) {
    const extra = await prisma.policyRevision.findMany({
      where: { organizationId, repositoryId, id: { in: missingIds } },
      select: {
        id: true,
        status: true,
        contentSha: true,
        commitSha: true,
        schemaVersion: true,
        mode: true,
        source: true,
        sourceBytes: true,
        config: true,
        errors: true,
        validationVersion: true,
        createdAt: true
      }
    });
    revisionRows.push(...extra);
  }

  return policyDto(repository, revisionRows);
};

export const getRepositoryPolicy = async (
  request: Request,
  organizationId: string,
  repositoryId: string
): Promise<RepositoryPolicyDto> => {
  const context = getAuthContext(request);
  await requireMembership(context.user.id, organizationId);
  return loadPolicyDto(organizationId, repositoryId);
};

const upsertPolicyState = async (
  repository: RepositoryRow,
  input: {
    status:
      | "NOT_SYNCED"
      | "VALID"
      | "INVALID"
      | "MISSING"
      | "PERMISSION_REQUIRED"
      | "UNAVAILABLE";
    currentRevisionId?: string | null;
    lastValidRevisionId?: string | null;
    lastError: string | null;
    lastSyncedAt: Date;
  }
) => {
  await prisma.repositoryPolicy.upsert({
    where: { repositoryId: repository.id },
    create: {
      organizationId: repository.organizationId,
      repositoryId: repository.id,
      status: input.status,
      sourceBranch: repository.defaultBranch,
      currentRevisionId: input.currentRevisionId ?? null,
      lastValidRevisionId: input.lastValidRevisionId ?? null,
      lastSyncedAt: input.lastSyncedAt,
      lastError: input.lastError
    },
    update: {
      status: input.status,
      sourceBranch: repository.defaultBranch,
      lastSyncedAt: input.lastSyncedAt,
      lastError: input.lastError,
      ...(input.currentRevisionId !== undefined
        ? { currentRevisionId: input.currentRevisionId }
        : {}),
      ...(input.lastValidRevisionId !== undefined
        ? { lastValidRevisionId: input.lastValidRevisionId }
        : {})
    }
  });
};

const persistRevision = async (
  repository: RepositoryRow,
  input: {
    contentSha: string;
    commitSha: string | null;
    schemaVersion: number | null;
    mode: "SHADOW" | "DISABLED" | null;
    status: "VALID" | "INVALID";
    source: string;
    sourceBytes: number;
    config: PolicyConfig | null;
    errors: { path: string; message: string; code: string }[];
  }
) =>
  prisma.policyRevision.upsert({
    where: {
      repositoryId_contentSha_validationVersion: {
        repositoryId: repository.id,
        contentSha: input.contentSha,
        validationVersion: POLICY_VALIDATION_VERSION
      }
    },
    create: {
      organizationId: repository.organizationId,
      repositoryId: repository.id,
      contentSha: input.contentSha,
      commitSha: input.commitSha,
      schemaVersion: input.schemaVersion,
      mode: input.mode,
      status: input.status,
      source: input.source,
      sourceBytes: input.sourceBytes,
      config: input.config
        ? (input.config as unknown as Prisma.InputJsonValue)
        : Prisma.DbNull,
      errors: input.errors as unknown as Prisma.InputJsonValue,
      validationVersion: POLICY_VALIDATION_VERSION
    },
    update: {}
  });

export const syncRepositoryPolicy = async (
  request: Request,
  organizationId: string,
  repositoryId: string
): Promise<RepositoryPolicyDto> => {
  const context = getAuthContext(request);
  await requireGitHubManagement(context.user.id, organizationId);
  const repository = await loadRepository(organizationId, repositoryId);
  const now = new Date();

  if (!repositoryAvailable(repository) || !installationActive(repository)) {
    await upsertPolicyState(repository, {
      status: "UNAVAILABLE",
      lastError:
        "The repository or GitHub App installation is not currently available.",
      lastSyncedAt: now
    });
    return loadPolicyDto(organizationId, repositoryId);
  }

  const permissions = await ensurePermissions(repository);
  if (!canReadRepositoryContents(permissions.permissions)) {
    await upsertPolicyState(repository, {
      status: "PERMISSION_REQUIRED",
      lastError:
        "The GitHub App needs Contents: Read to read .backtrack.yml. The last known policy remains visible for inspection but cannot be refreshed.",
      lastSyncedAt: now
    });
    return loadPolicyDto(organizationId, repositoryId);
  }

  const fetched = await fetchRepositoryPolicyFile(
    {
      ownerLogin: repository.ownerLogin,
      name: repository.name,
      defaultBranch: repository.defaultBranch,
      githubInstallationId: repository.installation.githubInstallationId
    },
    permissions.permissions
  );

  if (fetched.status === "permission_required") {
    await upsertPolicyState(repository, {
      status: "PERMISSION_REQUIRED",
      lastError: fetched.message,
      lastSyncedAt: now
    });
    return loadPolicyDto(organizationId, repositoryId);
  }

  if (fetched.status === "unavailable") {
    await upsertPolicyState(repository, {
      status: "UNAVAILABLE",
      lastError: fetched.message,
      lastSyncedAt: now
    });
    return loadPolicyDto(organizationId, repositoryId);
  }

  if (fetched.status === "missing") {
    await upsertPolicyState(repository, {
      status: "MISSING",
      currentRevisionId: null,
      lastError: fetched.message,
      lastSyncedAt: now
    });
    return loadPolicyDto(organizationId, repositoryId);
  }

  if (fetched.status === "too_large") {
    const revision = await persistRevision(repository, {
      contentSha: policyContentHash(
        `too-large:${fetched.commitSha}:${fetched.bytes}`
      ),
      commitSha: fetched.commitSha,
      schemaVersion: null,
      mode: null,
      status: "INVALID",
      source: "",
      sourceBytes: fetched.bytes,
      config: null,
      errors: [
        { path: "policy", message: fetched.message, code: "FILE_TOO_LARGE" }
      ]
    });
    await upsertPolicyState(repository, {
      status: "INVALID",
      currentRevisionId: revision.id,
      lastError: fetched.message,
      lastSyncedAt: now
    });
    return loadPolicyDto(organizationId, repositoryId);
  }

  const parsed = parsePolicyYaml(fetched.source);
  const revision = await persistRevision(repository, {
    contentSha: policyContentHash(fetched.source),
    commitSha: fetched.commitSha,
    schemaVersion: parsed.valid ? POLICY_SCHEMA_VERSION : null,
    mode: parsed.valid
      ? parsed.config!.mode === "shadow"
        ? "SHADOW"
        : "DISABLED"
      : null,
    status: parsed.valid ? "VALID" : "INVALID",
    source: fetched.source,
    sourceBytes: fetched.bytes,
    config: parsed.config,
    errors: parsed.errors
  });

  await upsertPolicyState(repository, {
    status: parsed.valid ? "VALID" : "INVALID",
    currentRevisionId: revision.id,
    lastValidRevisionId: parsed.valid ? revision.id : undefined,
    lastError:
      parsed.valid
        ? null
        : parsed.errors
            .map((issue) => `${issue.path}: ${issue.message}`)
            .join("; "),
    lastSyncedAt: now
  });

  return loadPolicyDto(organizationId, repositoryId);
};

export const validateRepositoryPolicy = async (
  request: Request,
  organizationId: string,
  repositoryId: string,
  rawInput: unknown
): Promise<PolicyValidationResponse> => {
  const context = getAuthContext(request);
  await requireMembership(context.user.id, organizationId);
  await loadRepository(organizationId, repositoryId);
  const input = parseInput(policyValidateSchema, rawInput);
  const parsed = parsePolicyYaml(input.source);

  return {
    valid: parsed.valid,
    errors: parsed.errors,
    summary: parsed.config
      ? {
          mode: parsed.config.mode,
          defaults: { trust: parsed.config.defaults?.trust ?? "observe" },
          ruleCount: parsed.config.rules.length,
          rules: parsed.config.rules.map((rule) =>
            ruleSummary(rule, {
              trust: parsed.config!.defaults?.trust ?? "observe"
            })
          )
        }
      : null
  };
};

const runRef = (revision: {
  id: string;
  contentSha: string;
  commitSha: string | null;
  schemaVersion: number | null;
}): PolicyRevisionRef => ({
  id: revision.id,
  contentSha: revision.contentSha,
  commitSha: revision.commitSha,
  schemaVersion: revision.schemaVersion ?? POLICY_SCHEMA_VERSION
});

const runDto = (run: {
  id: string;
  repositoryId: string;
  trigger: string;
  status: string;
  evaluatedCount: number;
  matchedCount: number;
  simulatedCount: number;
  blockedCount: number;
  error: string | null;
  startedAt: Date;
  completedAt: Date | null;
  policyRevision: {
    id: string;
    contentSha: string;
    commitSha: string | null;
    schemaVersion: number | null;
  };
}): PolicyEvaluationRunDto => ({
  id: run.id,
  repositoryId: run.repositoryId,
  policyRevision: runRef(run.policyRevision),
  trigger: run.trigger.toLowerCase() as PolicyEvaluationRunDto["trigger"],
  status: run.status.toLowerCase() as PolicyEvaluationRunDto["status"],
  evaluatedCount: run.evaluatedCount,
  matchedCount: run.matchedCount,
  simulatedCount: run.simulatedCount,
  blockedCount: run.blockedCount,
  error: run.error,
  startedAt: run.startedAt.toISOString(),
  completedAt: run.completedAt?.toISOString() ?? null
});

const evaluationDto = (row: {
  id: string;
  runId: string;
  evaluatedAt: Date;
  resourceKind: string;
  resourceNumber: number;
  resourceTitle: string;
  resourceHtmlUrl: string;
  status: string;
  matched: boolean;
  simulatedAction: boolean;
  rulesEvaluated: number;
  matchedCount: number;
  insufficientCount: number;
  results: unknown;
  issueId: string;
  policyRevision: {
    id: string;
    contentSha: string;
    commitSha: string | null;
    schemaVersion: number | null;
  };
}): PolicyEvaluationDto => ({
  id: row.id,
  runId: row.runId,
  evaluatedAt: row.evaluatedAt.toISOString(),
  resource: {
    id: row.issueId,
    kind: row.resourceKind === "PULL_REQUEST" ? "pull" : "issue",
    number: row.resourceNumber,
    title: row.resourceTitle,
    htmlUrl: row.resourceHtmlUrl
  },
  policyRevision: runRef(row.policyRevision),
  status: row.status.toLowerCase() as PolicyEvaluationDto["status"],
  matched: row.matched,
  simulated: row.simulatedAction,
  executed: false,
  rulesEvaluated: row.rulesEvaluated,
  matchedCount: row.matchedCount,
  insufficientCount: row.insufficientCount,
  rules: Array.isArray(row.results)
    ? (row.results as unknown as PolicyRuleResult[])
    : []
});

const evaluationInclude = {
  policyRevision: {
    select: {
      id: true,
      contentSha: true,
      commitSha: true,
      schemaVersion: true
    }
  }
} as const;

const loadEvaluationPageForRun = async (
  organizationId: string,
  repositoryId: string,
  runId: string
): Promise<PolicyEvaluationPageDto> => {
  const run = await prisma.policyEvaluationRun.findFirst({
    where: { id: runId, organizationId, repositoryId },
    include: evaluationInclude
  });
  if (!run) throw new ApiError(404, "NOT_FOUND", "Policy evaluation run not found");

  const rows = await prisma.policyEvaluation.findMany({
    where: { runId, organizationId, repositoryId },
    orderBy: [{ resourceNumber: "asc" }, { id: "asc" }],
    include: evaluationInclude
  });

  const items = rows.map(evaluationDto);

  return {
    items,
    total: items.length,
    limit: items.length,
    offset: 0,
    hasMore: false,
    run: runDto(run),
    summary: {
      scope: "latest_run",
      runId: run.id,
      evaluated: run.evaluatedCount,
      matched: run.matchedCount,
      insufficient: run.insufficientCount,
      blocked: run.blockedCount,
      simulated: run.simulatedCount,
      executed: 0
    }
  };
};

export const evaluateRepositoryPolicy = async (
  request: Request,
  organizationId: string,
  repositoryId: string,
  rawQuery: unknown,
  rawIdempotencyKey: unknown
): Promise<PolicyEvaluationPageDto> => {
  const context = getAuthContext(request);
  await requireGitHubManagement(context.user.id, organizationId);
  const repository = await loadRepository(organizationId, repositoryId);
  const query = parseInput(policyEvaluateQuerySchema, rawQuery);
  const idempotencyKey = parseInput(
    policyIdempotencyKeySchema,
    rawIdempotencyKey
  );

  if (!repositoryAvailable(repository) || !installationActive(repository)) {
    throw new ApiError(
      409,
      "CONFLICT",
      "The repository or GitHub App installation is not currently available."
    );
  }
  if (repository.policy?.status !== "VALID") {
    throw new ApiError(
      409,
      "CONFLICT",
      "The current policy is not active. Sync and validate .backtrack.yml before evaluating."
    );
  }
  if (!repository.policy?.currentRevisionId) {
    throw new ApiError(
      409,
      "CONFLICT",
      "Sync a valid .backtrack.yml before running a shadow evaluation."
    );
  }

  const revision = await prisma.policyRevision.findFirst({
    where: {
      id: repository.policy.currentRevisionId,
      organizationId,
      repositoryId
    },
    select: {
      id: true,
      status: true,
      contentSha: true,
      commitSha: true,
      schemaVersion: true,
      config: true
    }
  });
  if (!revision || revision.status !== "VALID") {
    throw new ApiError(
      409,
      "CONFLICT",
      "The current policy revision is invalid. Fix .backtrack.yml and sync again."
    );
  }
  const config = configFromRevision(revision.config);
  if (!config) {
    throw new ApiError(409, "CONFLICT", "The current policy configuration is unreadable.");
  }
  if (config.mode === "disabled") {
    throw new ApiError(409, "CONFLICT", "The policy mode is disabled.");
  }

  const existingRun = await prisma.policyEvaluationRun.findUnique({
    where: {
      organizationId_idempotencyKey: { organizationId, idempotencyKey }
    },
    include: evaluationInclude
  });
  if (existingRun) {
    if (
      existingRun.repositoryId !== repositoryId ||
      existingRun.policyRevisionId !== revision.id
    ) {
      throw new ApiError(
        409,
        "IDEMPOTENCY_CONFLICT",
        "This Idempotency-Key was already used for a different evaluation."
      );
    }
    return loadEvaluationPageForRun(organizationId, repositoryId, existingRun.id);
  }

  const now = new Date();
  let run: { id: string };
  try {
    run = await prisma.policyEvaluationRun.create({
      data: {
        organizationId,
        repositoryId,
        policyRevisionId: revision.id,
        trigger: "MANUAL",
        status: "FAILED",
        triggeredByUserId: context.user.id,
        idempotencyKey,
        resourceLimit: query.limit,
        startedAt: now
      },
      select: { id: true }
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const winner = await prisma.policyEvaluationRun.findUnique({
        where: { organizationId_idempotencyKey: { organizationId, idempotencyKey } },
        select: { id: true }
      });
      if (winner) {
        return loadEvaluationPageForRun(organizationId, repositoryId, winner.id);
      }
    }
    throw error;
  }

  try {
    const candidates = await loadPolicyCandidates(
      organizationId,
      repositoryId,
      query.limit,
      now
    );
    const permissions = permissionMap(repository.installation.permissions);
    const revisionRef = runRef(revision);

    const evaluations = candidates.map((candidate) => {
      const output = evaluatePolicy({
        policy: config,
        revision: revisionRef,
        resource: candidate.resource,
        intelligence: candidate.intelligence,
        installationPermissions: permissions,
        repositoryAvailable: true,
        installationActive: true,
        now
      });
      const partial = output.insufficientCount > 0;
      return {
        organizationId,
        repositoryId,
        runId: run.id,
        policyRevisionId: revision.id,
        issueId: candidate.resource.id,
        resourceKind:
          candidate.resource.kind === "pull"
            ? ("PULL_REQUEST" as const)
            : ("ISSUE" as const),
        resourceNumber: candidate.resource.number,
        resourceTitle: candidate.resource.title,
        resourceHtmlUrl: candidate.resource.htmlUrl,
        status: partial ? ("PARTIAL" as const) : ("EVALUATED" as const),
        matched: output.matchedCount > 0,
        rulesEvaluated: output.results.length,
        matchedCount: output.matchedCount,
        insufficientCount: output.insufficientCount,
        simulatedAction: output.simulatedCount > 0,
        executed: false,
        results: output.results as unknown as Prisma.InputJsonValue,
        evaluatedAt: now
      };
    });

    const matchedCount = evaluations.filter((entry) => entry.matched).length;
    const simulatedCount = evaluations.filter(
      (entry) => entry.simulatedAction
    ).length;
    const blockedCount = evaluations.filter((entry) =>
      (entry.results as unknown as PolicyRuleResult[]).some(
        (rule) => rule.status === "blocked"
      )
    ).length;
    const insufficientCount = evaluations.filter(
      (entry) => entry.status === "PARTIAL"
    ).length;
    const runStatus = insufficientCount > 0 ? "PARTIAL" : "COMPLETED";

    const operations: Prisma.PrismaPromise<unknown>[] = [
      prisma.policyEvaluationRun.update({
        where: { id: run.id },
        data: {
          status: runStatus,
          evaluatedCount: evaluations.length,
          matchedCount,
          simulatedCount,
          blockedCount,
          insufficientCount,
          completedAt: now,
          error: null
        }
      })
    ];
    if (evaluations.length > 0) {
      operations.unshift(
        prisma.policyEvaluation.createMany({ data: evaluations })
      );
    }
    await prisma.$transaction(operations);

    // Bounded operational retention: keep six months of runs per repository.
    // Policy revisions are immutable and are not deleted here.
    await prisma.policyEvaluationRun
      .deleteMany({
        where: {
          organizationId,
          repositoryId,
          id: { not: run.id },
          createdAt: {
            lt: new Date(
              now.getTime() - POLICY_EVALUATION_RETENTION_DAYS * 86_400_000
            )
          }
        }
      })
      .catch(() => undefined);

    return loadEvaluationPageForRun(organizationId, repositoryId, run.id);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Policy evaluation failed.";
    await prisma.policyEvaluationRun.updateMany({
      where: { id: run.id, organizationId, repositoryId },
      data: {
        status: "FAILED",
        error: message.slice(0, 500),
        completedAt: new Date()
      }
    });
    if (error instanceof ApiError) throw error;
    throw new ApiError(
      500,
      "INTERNAL_ERROR",
      "Policy evaluation failed safely. No GitHub action was performed."
    );
  }
};

export const listPolicyEvaluations = async (
  request: Request,
  organizationId: string,
  repositoryId: string,
  rawQuery: unknown
): Promise<PolicyEvaluationPageDto> => {
  const context = getAuthContext(request);
  await requireMembership(context.user.id, organizationId);
  const query = parseInput(policyEvaluationsQuerySchema, rawQuery);
  await loadRepository(organizationId, repositoryId);

  const run = query.runId
    ? await prisma.policyEvaluationRun.findFirst({
        where: { id: query.runId, organizationId, repositoryId },
        include: evaluationInclude
      })
    : await prisma.policyEvaluationRun.findFirst({
        where: { organizationId, repositoryId },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        include: evaluationInclude
      });

  if (query.runId && !run) {
    throw new ApiError(404, "NOT_FOUND", "Policy evaluation run not found");
  }

  const where = {
    organizationId,
    repositoryId,
    ...(query.runId ? { runId: query.runId } : {})
  };

  const [rows, total] = await Promise.all([
    prisma.policyEvaluation.findMany({
      where,
      orderBy: [{ evaluatedAt: "desc" }, { id: "desc" }],
      skip: query.offset,
      take: query.limit,
      include: evaluationInclude
    }),
    prisma.policyEvaluation.count({ where })
  ]);

  const items = rows.map(evaluationDto);
  const blocked = items.filter((item) =>
    item.rules.some((rule) => rule.status === "blocked")
  ).length;
  const summary = query.runId && run
    ? {
        scope: "latest_run" as const,
        runId: run.id,
        evaluated: run.evaluatedCount,
        matched: run.matchedCount,
        insufficient: run.insufficientCount,
        blocked: run.blockedCount,
        simulated: run.simulatedCount,
        executed: 0 as const
      }
    : {
        scope: "returned_page" as const,
        runId: run?.id ?? null,
        evaluated: items.length,
        matched: items.filter((item) => item.matched).length,
        insufficient: items.filter((item) => item.status === "partial").length,
        blocked,
        simulated: items.filter((item) => item.simulated).length,
        executed: 0 as const
      };

  return {
    items,
    total,
    limit: query.limit,
    offset: query.offset,
    hasMore: query.offset + items.length < total,
    run: run ? runDto(run) : null,
    summary
  };
};
