import { redirect } from "next/navigation";
import { cache } from "react";

import { serverAuthFetch } from "./api/server";
import type { AuthSession } from "./api/types";

/**
 * Server-side session access.
 *
 * The guard lives in server components, not middleware: a session check must
 * never be the only authorisation step, and the API re-verifies every request.
 * This layer decides whether the page should render or send the visitor to the
 * sign-in screen.
 */

export const getSession = cache(async (): Promise<AuthSession | null> => {
  const session = await serverAuthFetch<AuthSession | null>("/get-session");
  return session ?? null;
});

export async function requireSession(): Promise<AuthSession> {
  const session = await getSession();

  if (!session) {
    redirect("/sign-in");
  }

  return session;
}

export function canManageWorkspace(role: string | undefined): boolean {
  if (!role) return false;
  return role.split(",").some((entry) => entry === "owner" || entry === "admin");
}
