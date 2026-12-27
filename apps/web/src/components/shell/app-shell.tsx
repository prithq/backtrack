import type { ReactNode } from "react";

import type { AuthUser, Workspace } from "@/lib/api/types";
import { Sidebar } from "./sidebar";
import { Topbar } from "./topbar";

export function AppShell({
  children,
  user,
  workspaces
}: {
  children: ReactNode;
  user: AuthUser | null;
  workspaces: Workspace[];
}) {
  return (
    <div className="workspace-shell min-h-dvh bg-paper">
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <Sidebar user={user} workspaces={workspaces} />
      <div className="workspace-body lg:ml-[236px]">
        <Topbar user={user} workspaces={workspaces} />
        <main
          id="main"
          tabIndex={-1}
          className="mx-auto w-full max-w-[1240px] wrap-anywhere px-4 pb-24 pt-0 sm:px-6 lg:px-8"
        >
          {children}
        </main>
      </div>
    </div>
  );
}
