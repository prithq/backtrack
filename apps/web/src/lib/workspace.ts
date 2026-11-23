import { notFound, redirect } from "next/navigation";
import { cache } from "react";

import type { Workspace } from "./api/types";
import { findWorkspaceBySlug, getWorkspace } from "./api/queries";
import { getSession } from "./auth";

/**
 * Resolves the workspace segment for a product route.
 *
 * The API is the authority: if the caller is not a member, the workspace is
 * treated as missing rather than revealing that it exists. The detail read adds
 * the caller's role for role-aware controls.
 */
export const resolveWorkspace = cache(async (slug: string): Promise<Workspace> => {
  const session = await getSession();
  if (!session) redirect("/sign-in");

  const workspace = await findWorkspaceBySlug(slug);
  if (!workspace) notFound();

  return getWorkspace(workspace.id);
});
