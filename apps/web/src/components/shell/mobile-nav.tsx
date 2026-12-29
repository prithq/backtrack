"use client";

import { useRef } from "react";

import { Icon } from "@/components/icons";
import type { AuthUser, Workspace } from "@/lib/api/types";
import { SidebarContents } from "./sidebar";

/**
 * Mobile navigation uses the native dialog element: focus trapping, Escape to
 * close, and the top layer come from the platform instead of a custom trap.
 */
export function MobileNav({
  user,
  workspaces
}: {
  user: AuthUser | null;
  workspaces: Workspace[];
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  return (
    <>
      <button
        type="button"
        onClick={() => dialogRef.current?.showModal()}
        aria-label="Open navigation"
        className="grid size-9 shrink-0 place-items-center rounded-sm border border-rule bg-paper text-ink transition-colors hover:bg-paper-sunk lg:hidden"
      >
        <Icon name="menu" size={18} />
      </button>

      <dialog
        ref={dialogRef}
        aria-label="Navigation"
        className="m-0 h-dvh max-h-none w-[86vw] max-w-[320px] border-r border-rule bg-paper-sunk p-0 text-ink backdrop:bg-ink/30"
      >
        <div className="h-full">
          <SidebarContents
            user={user}
            workspaces={workspaces}
            onNavigate={() => dialogRef.current?.close()}
            closeButton={
              <button
                type="button"
                onClick={() => dialogRef.current?.close()}
                aria-label="Close navigation"
                className="grid size-9 place-items-center rounded-sm text-ink-muted transition-colors hover:bg-paper-inset hover:text-ink"
              >
                <Icon name="close" size={18} />
              </button>
            }
          />
        </div>
      </dialog>
    </>
  );
}
