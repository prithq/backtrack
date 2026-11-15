import { fromNodeHeaders } from "better-auth/node";
import type { Request } from "express";

import { prisma } from "@backtrack/database";

import { auth } from "../auth/index.js";
import { ApiError } from "../errors.js";
import { getAuthContext } from "../middleware/auth.middleware.js";

export type WorkspaceRole = "owner" | "admin" | "member";

const KNOWN_ROLES: readonly WorkspaceRole[] = ["owner", "admin", "member"];

/**
 * Better Auth stores a member's role as a comma-separated string when multiple
 * roles are assigned. We split on commas and compare whole role tokens; we do
 * not substring-match (which would treat "owner" as containing "own", etc.).
 */
export const parseMemberRoles = (rawRole: string): WorkspaceRole[] => {
  const tokens = rawRole
    .split(",")
    .map((token) => token.trim())
    .filter((token): token is WorkspaceRole =>
      (KNOWN_ROLES as readonly string[]).includes(token)
    );

  return [...new Set(tokens)];
};

export interface WorkspaceMembership {
  organizationId: string;
  memberId: string;
  role: string;
  roles: WorkspaceRole[];
}

/**
 * Looks up the caller's membership directly from the `member` table. This is
 * the authoritative check for tenant isolation: every organization-scoped
 * query is gated on the organizationId returned here, never on client input.
 */
export const getMembership = async (
  userId: string,
  organizationId: string
): Promise<WorkspaceMembership | null> => {
  const member = await prisma.member.findFirst({
    where: { userId, organizationId },
    select: { id: true, organizationId: true, role: true }
  });

  if (!member) {
    return null;
  }

  return {
    organizationId: member.organizationId,
    memberId: member.id,
    role: member.role,
    roles: parseMemberRoles(member.role)
  };
};

/**
 * Requires membership, raising 403 when the user is authenticated but not a
 * member of the requested organization. Deliberately does not reveal whether
 * the organization exists.
 */
export const requireMembership = async (
  userId: string,
  organizationId: string
): Promise<WorkspaceMembership> => {
  const membership = await getMembership(userId, organizationId);

  if (!membership) {
    throw new ApiError(
      403,
      "FORBIDDEN",
      "You do not have access to this workspace"
    );
  }

  return membership;
};

/**
 * Requires one of the supplied roles. Role checks use parsed tokens, and
 * "owner" is not implicitly granted by "admin".
 */
export const requireRole = async (
  userId: string,
  organizationId: string,
  allowedRoles: readonly WorkspaceRole[]
): Promise<WorkspaceMembership> => {
  const membership = await requireMembership(userId, organizationId);

  const hasRole = membership.roles.some((role) => allowedRoles.includes(role));

  if (!hasRole) {
    throw new ApiError(
      403,
      "FORBIDDEN",
      "Your role does not permit this action"
    );
  }

  return membership;
};

/**
 * Resolves the target organization for a request:
 *  - an explicit `:organizationId`/`organizationId` input, or
 *  - the session's active organization.
 * The authenticated user is always verified as a member.
 */
export const resolveOrganizationContext = async (
  request: Request,
  requestedOrganizationId?: string
): Promise<{ context: ReturnType<typeof getAuthContext>; membership: WorkspaceMembership }> => {
  const context = getAuthContext(request);
  const organizationId =
    requestedOrganizationId ?? context.activeOrganizationId;

  if (!organizationId) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "An organization must be specified or set as active"
    );
  }

  const membership = await requireMembership(context.user.id, organizationId);

  return { context, membership };
};

/**
 * Confirms the caller can manage GitHub connections (owner or admin).
 */
export const requireGitHubManagement = async (
  userId: string,
  organizationId: string
): Promise<WorkspaceMembership> =>
  requireRole(userId, organizationId, ["owner", "admin"]);

/**
 * Uses the plugin's own permission check for endpoints where Better Auth's
 * access control is the source of truth.
 */
export const hasOrganizationPermission = async (
  request: Request,
  organizationId: string,
  permissions: Record<string, string[]>
): Promise<boolean> => {
  const result = await auth.api.hasPermission({
    headers: fromNodeHeaders(request.headers),
    body: { organizationId, permissions }
  });

  return result.success;
};
