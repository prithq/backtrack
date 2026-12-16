import { prisma } from "../repository-access.js";
import { Prisma } from "@backtrack/database";
import type { Request } from "express";

import { ApiError } from "../errors.js";
import { requireMembership } from "../auth/workspace.js";
import { parseInput } from "../http/validate.js";
import { getAuthContext } from "../middleware/auth.middleware.js";
import {
  createSavedViewSchema,
  issueFiltersSchema,
  pullFiltersSchema,
  savedViewListQuerySchema,
  updateSavedViewSchema,
  type CreateSavedViewInput,
  type SavedViewFilters,
  type UpdateSavedViewInput
} from "./schemas.js";

/**
 * Saved triage views.
 *
 * Personal views are owner-only; workspace views are readable by every member.
 * A workspace owner/admin may also modify any shared view. Filters are validated
 * shapes, not executable expressions, and every repository id is checked against
 * the workspace before a view is stored.
 */

type SurfaceDto = "issues" | "pull_requests";
type VisibilityDto = "personal" | "workspace";

export interface SavedViewDto {
  id: string;
  name: string;
  description: string | null;
  surface: SurfaceDto;
  visibility: VisibilityDto;
  repository: { id: string; name: string; fullName: string } | null;
  filters: SavedViewFilters;
  owner: { id: string; name: string | null };
  isDefault: boolean;
  canEdit: boolean;
  canDelete: boolean;
  createdAt: string;
  updatedAt: string;
}

const surfaceToDb: Record<SurfaceDto, "ISSUES" | "PULL_REQUESTS"> = {
  issues: "ISSUES",
  pull_requests: "PULL_REQUESTS"
};

const surfaceFromDb: Record<"ISSUES" | "PULL_REQUESTS", SurfaceDto> = {
  ISSUES: "issues",
  PULL_REQUESTS: "pull_requests"
};

const visibilityToDb: Record<VisibilityDto, "PERSONAL" | "WORKSPACE"> = {
  personal: "PERSONAL",
  workspace: "WORKSPACE"
};

const visibilityFromDb: Record<"PERSONAL" | "WORKSPACE", VisibilityDto> = {
  PERSONAL: "personal",
  WORKSPACE: "workspace"
};

const canManageShared = (roles: string[]): boolean =>
  roles.includes("owner") || roles.includes("admin");

const assertRepositoryInWorkspace = async (
  organizationId: string,
  repositoryId: string | null | undefined
): Promise<void> => {
  if (!repositoryId) return;

  const repository = await prisma.repository.findFirst({
    where: { id: repositoryId, organizationId },
    select: { id: true }
  });

  if (!repository) {
    throw new ApiError(400, "VALIDATION_ERROR", "Repository does not belong to this workspace");
  }
};

const assertRepositoryIdsInWorkspace = async (
  organizationId: string,
  repositoryIds: string[] | undefined
): Promise<void> => {
  if (!repositoryIds || repositoryIds.length === 0) return;

  const count = await prisma.repository.count({
    where: { organizationId, id: { in: repositoryIds } }
  });

  if (count !== repositoryIds.length) {
    throw new ApiError(400, "VALIDATION_ERROR", "One or more repositories do not belong to this workspace");
  }
};

const normalizeFilters = (
  surface: SurfaceDto,
  raw: SavedViewFilters,
  repositoryId: string | null
): SavedViewFilters => {
  const parsed =
    surface === "issues"
      ? issueFiltersSchema.parse(raw)
      : pullFiltersSchema.parse(raw);

  const repositoryIds =
    repositoryId !== null
      ? [repositoryId]
      : parsed.repositoryIds && parsed.repositoryIds.length > 0
        ? parsed.repositoryIds
        : undefined;

  return {
    ...parsed,
    ...(repositoryIds ? { repositoryIds } : {}),
    ...(parsed.search ? { search: parsed.search.trim() } : {}),
    ...(parsed.author ? { author: parsed.author.trim() } : {}),
    ...("assignee" in parsed && parsed.assignee
      ? { assignee: parsed.assignee.trim() }
      : {}),
    ...("label" in parsed && parsed.label
      ? { label: parsed.label.trim() }
      : {}),
    ...("base" in parsed && parsed.base ? { base: parsed.base.trim() } : {})
  } as SavedViewFilters;
};

const toDto = (
  row: Prisma.SavedViewGetPayload<{
    include: {
      owner: { select: { id: true; name: true } };
      repository: { select: { id: true; name: true; fullName: true } };
    };
  }>,
  userId: string,
  roles: string[],
  defaultViewId: string | null
): SavedViewDto => {
  const editable =
    row.ownerUserId === userId ||
    (row.visibility === "WORKSPACE" && canManageShared(roles));

  return {
    id: row.id,
    name: row.name,
    description: row.description,
    surface: surfaceFromDb[row.surface],
    visibility: visibilityFromDb[row.visibility],
    repository: row.repository
      ? {
          id: row.repository.id,
          name: row.repository.name,
          fullName: row.repository.fullName
        }
      : null,
    filters: row.filters as SavedViewFilters,
    owner: { id: row.owner.id, name: row.owner.name },
    isDefault: row.id === defaultViewId,
    canEdit: editable,
    canDelete: editable,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  };
};

const VIEW_INCLUDE = {
  owner: { select: { id: true, name: true } },
  repository: { select: { id: true, name: true, fullName: true } }
} as const;

const defaultFor = async (
  organizationId: string,
  userId: string,
  surface: SurfaceDto
): Promise<string | null> => {
  const row = await prisma.savedViewDefault.findUnique({
    where: {
      organizationId_userId_surface: {
        organizationId,
        userId,
        surface: surfaceToDb[surface]
      }
    },
    select: { viewId: true }
  });
  return row?.viewId ?? null;
};

const setDefault = async (
  organizationId: string,
  userId: string,
  surface: SurfaceDto,
  viewId: string
): Promise<void> => {
  await prisma.savedViewDefault.upsert({
    where: {
      organizationId_userId_surface: {
        organizationId,
        userId,
        surface: surfaceToDb[surface]
      }
    },
    create: {
      organizationId,
      userId,
      surface: surfaceToDb[surface],
      viewId
    },
    update: { viewId }
  });
};

const loadAccessibleView = async (
  request: Request,
  organizationId: string,
  viewId: string
) => {
  const context = getAuthContext(request);
  const membership = await requireMembership(context.user.id, organizationId);

  const view = await prisma.savedView.findFirst({
    where: {
      id: viewId,
      organizationId,
      OR: [
        { visibility: "WORKSPACE" },
        { ownerUserId: context.user.id }
      ]
    },
    include: VIEW_INCLUDE
  });

  if (!view) {
    throw new ApiError(404, "NOT_FOUND", "Saved view not found");
  }

  return { context, membership, view };
};

const assertCanEdit = (
  view: { ownerUserId: string; visibility: "PERSONAL" | "WORKSPACE" },
  userId: string,
  roles: string[]
) => {
  if (view.ownerUserId === userId) return;
  if (view.visibility === "WORKSPACE" && canManageShared(roles)) return;
  throw new ApiError(403, "FORBIDDEN", "You cannot change this saved view");
};

export interface SavedViewList {
  items: SavedViewDto[];
  defaultViewId: string | null;
}

export const listSavedViews = async (
  request: Request,
  organizationId: string,
  rawQuery: unknown
): Promise<SavedViewList> => {
  const context = getAuthContext(request);
  const membership = await requireMembership(context.user.id, organizationId);
  const query = parseInput(savedViewListQuerySchema, rawQuery);
  const surface = query.surface;

  const repositoryFilter = query.repositoryId
    ? {
        OR: [
          { repositoryId: null },
          { repositoryId: query.repositoryId }
        ]
      }
    : {};

  const rows = await prisma.savedView.findMany({
    where: {
      organizationId,
      surface: surfaceToDb[surface],
      AND: [
        {
          OR: [
            { visibility: "WORKSPACE" },
            { ownerUserId: context.user.id }
          ]
        },
        repositoryFilter
      ]
    },
    orderBy: [{ updatedAt: "desc" }, { name: "asc" }],
    take: 200,
    include: VIEW_INCLUDE
  });

  const defaultViewId = await defaultFor(
    organizationId,
    context.user.id,
    surface
  );

  return {
    items: rows.map((row) =>
      toDto(row, context.user.id, membership.roles, defaultViewId)
    ),
    defaultViewId
  };
};

export const getSavedView = async (
  request: Request,
  organizationId: string,
  viewId: string
): Promise<SavedViewDto> => {
  const { context, membership, view } = await loadAccessibleView(
    request,
    organizationId,
    viewId
  );
  const surface = surfaceFromDb[view.surface];
  return toDto(
    view,
    context.user.id,
    membership.roles,
    await defaultFor(organizationId, context.user.id, surface)
  );
};

export const createSavedView = async (
  request: Request,
  organizationId: string,
  rawInput: unknown
): Promise<SavedViewDto> => {
  const context = getAuthContext(request);
  const membership = await requireMembership(context.user.id, organizationId);
  const input = parseInput(createSavedViewSchema, rawInput) as CreateSavedViewInput;

  await assertRepositoryInWorkspace(organizationId, input.repositoryId);
  await assertRepositoryIdsInWorkspace(
    organizationId,
    input.filters.repositoryIds
  );

  const repositoryId = input.repositoryId ?? null;
  const filters = normalizeFilters(input.surface, input.filters, repositoryId);

  const row = await prisma.savedView.create({
    data: {
      organizationId,
      ownerUserId: context.user.id,
      name: input.name,
      description: input.description ?? null,
      surface: surfaceToDb[input.surface],
      visibility: visibilityToDb[input.visibility],
      repositoryId,
      filters: filters as Prisma.InputJsonValue
    },
    include: VIEW_INCLUDE
  });

  if (input.makeDefault) {
    await setDefault(organizationId, context.user.id, input.surface, row.id);
  }

  return toDto(
    row,
    context.user.id,
    membership.roles,
    input.makeDefault ? row.id : await defaultFor(organizationId, context.user.id, input.surface)
  );
};

export const updateSavedView = async (
  request: Request,
  organizationId: string,
  viewId: string,
  rawInput: unknown
): Promise<SavedViewDto> => {
  const { context, membership, view } = await loadAccessibleView(
    request,
    organizationId,
    viewId
  );
  assertCanEdit(view, context.user.id, membership.roles);

  const input = parseInput(updateSavedViewSchema, rawInput) as UpdateSavedViewInput;

  if (input.surface !== surfaceFromDb[view.surface]) {
    throw new ApiError(400, "VALIDATION_ERROR", "A saved view cannot change surface");
  }

  await assertRepositoryInWorkspace(organizationId, input.repositoryId);
  if (input.filters?.repositoryIds) {
    await assertRepositoryIdsInWorkspace(
      organizationId,
      input.filters.repositoryIds
    );
  }

  const repositoryId =
    input.repositoryId === undefined ? view.repositoryId : input.repositoryId;
  const filters = input.filters
    ? normalizeFilters(input.surface, input.filters, repositoryId ?? null)
    : repositoryId !== view.repositoryId
      ? normalizeFilters(
          input.surface,
          view.filters as SavedViewFilters,
          repositoryId ?? null
        )
      : (view.filters as SavedViewFilters);

  const updated = await prisma.savedView.update({
    where: { id: view.id },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.description !== undefined
        ? { description: input.description ?? null }
        : {}),
      ...(input.visibility !== undefined
        ? { visibility: visibilityToDb[input.visibility] }
        : {}),
      ...(input.repositoryId !== undefined
        ? { repositoryId: repositoryId ?? null }
        : {}),
      ...(input.filters !== undefined
        ? { filters: filters as Prisma.InputJsonValue }
        : {})
    },
    include: VIEW_INCLUDE
  });

  if (input.makeDefault) {
    await setDefault(organizationId, context.user.id, input.surface, updated.id);
  }

  return toDto(
    updated,
    context.user.id,
    membership.roles,
    input.makeDefault
      ? updated.id
      : await defaultFor(organizationId, context.user.id, input.surface)
  );
};

export const deleteSavedView = async (
  request: Request,
  organizationId: string,
  viewId: string
): Promise<void> => {
  const { context, membership, view } = await loadAccessibleView(
    request,
    organizationId,
    viewId
  );
  assertCanEdit(view, context.user.id, membership.roles);

  await prisma.savedView.delete({ where: { id: view.id } });
};

export const duplicateSavedView = async (
  request: Request,
  organizationId: string,
  viewId: string
): Promise<SavedViewDto> => {
  const { context, membership, view } = await loadAccessibleView(
    request,
    organizationId,
    viewId
  );

  const copy = await prisma.savedView.create({
    data: {
      organizationId,
      ownerUserId: context.user.id,
      name: `Copy of ${view.name}`.slice(0, 80),
      description: view.description,
      surface: view.surface,
      visibility: "PERSONAL",
      repositoryId: view.repositoryId,
      filters: view.filters as Prisma.InputJsonValue
    },
    include: VIEW_INCLUDE
  });

  return toDto(
    copy,
    context.user.id,
    membership.roles,
    await defaultFor(organizationId, context.user.id, surfaceFromDb[copy.surface])
  );
};

export const setSavedViewDefault = async (
  request: Request,
  organizationId: string,
  viewId: string
): Promise<SavedViewDto> => {
  const { context, membership, view } = await loadAccessibleView(
    request,
    organizationId,
    viewId
  );
  const surface = surfaceFromDb[view.surface];

  await setDefault(organizationId, context.user.id, surface, view.id);

  return toDto(view, context.user.id, membership.roles, view.id);
};

export const clearSavedViewDefault = async (
  request: Request,
  organizationId: string,
  viewId: string
): Promise<void> => {
  const { context, view } = await loadAccessibleView(
    request,
    organizationId,
    viewId
  );

  await prisma.savedViewDefault.deleteMany({
    where: { organizationId, userId: context.user.id, viewId: view.id }
  });
};
