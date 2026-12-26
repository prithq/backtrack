import { redirect } from "next/navigation";

import { listWorkspaces } from "@/lib/api/queries";
import { getSession } from "@/lib/auth";

/**
 * Resolves the landing workspace from the session and the caller's real
 * memberships. It never guesses a slug.
 */
export default async function HomePage() {
  const session = await getSession();

  if (!session) {
    redirect("/sign-in");
  }

  const workspaces = await listWorkspaces();

  if (workspaces.length === 0) {
    redirect("/onboarding");
  }

  const preferred =
    workspaces.find(
      (workspace) => workspace.id === session.session.activeOrganizationId,
    ) ?? workspaces[0];

  redirect(`/${preferred.slug}`);
}
