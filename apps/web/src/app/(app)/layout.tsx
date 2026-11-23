import type { ReactNode } from "react";

import { AppShell } from "@/components/shell/app-shell";
import { listWorkspaces } from "@/lib/api/queries";
import { getSession } from "@/lib/auth";

export default async function ApplicationLayout({ children }: { children: ReactNode }) {
  const session = await getSession();
  const workspaces = session ? await listWorkspaces() : [];

  return (
    <AppShell user={session?.user ?? null} workspaces={workspaces}>
      {children}
    </AppShell>
  );
}
