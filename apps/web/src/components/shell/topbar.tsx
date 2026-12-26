"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { ActionActivity } from "@/components/actions/action-activity";
import { NotificationCenter } from "@/components/notifications/notification-center";
import type { AuthUser, Workspace } from "@/lib/api/types";
import { activeWorkspace, route } from "@/lib/navigation";
import { MobileNav } from "./mobile-nav";
import { Wordmark } from "./wordmark";

export function Topbar({
  user,
  workspaces
}: {
  user: AuthUser | null;
  workspaces: Workspace[];
}) {
  const pathname = usePathname();
  const current = activeWorkspace(pathname, workspaces);
  const slug = current?.slug ?? null;
  return (
    <header className="no-print sticky top-0 z-30 border-b border-rule bg-paper">
      <div className="flex h-16 items-center gap-2 px-3 sm:px-6 lg:px-8">
        <MobileNav user={user} workspaces={workspaces} />

        <div className="lg:hidden">
          <Wordmark className="w-[112px] sm:w-[138px]" href={slug ? route.workspace(slug) : "/"} />
        </div>

        <div className="hidden min-w-0 items-center gap-2 text-xs lg:flex">
          <span className="truncate font-medium text-ink">
            {current?.name ?? "Backtrack"}
          </span>
        </div>

        <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
          {user ? (
            <>
              <ActionActivity userId={user.id} />
              {current ? (
                <NotificationCenter
                  userId={user.id}
                  organizationId={current.id}
                  workspaceSlug={current.slug}
                />
              ) : null}
            </>
          ) : (
            <Link
              href={route.signIn()}
              className="inline-flex h-8 items-center rounded-sm border border-blue bg-blue px-3 text-xs font-medium text-paper transition-colors hover:border-blue-deep hover:bg-blue-deep"
            >
              Sign in
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
