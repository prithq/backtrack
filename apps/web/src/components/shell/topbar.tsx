"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { ActionActivity } from "@/components/actions/action-activity";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { Icon } from "@/components/icons";
import { NotificationCenter } from "@/components/notifications/notification-center";
import type { AuthUser, Workspace } from "@/lib/api/types";
import { initials } from "@/lib/format";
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
  const section = pathname.endsWith("/policy")
    ? "Policy"
    : pathname.includes("/inbox")
      ? "Inbox"
      : pathname.includes("/overview")
        ? "Overview"
        : pathname.includes("/repositories")
          ? "Repositories"
          : pathname.includes("/actions")
            ? "Activity"
            : pathname.includes("/settings")
              ? "Settings"
              : "Maintenance intelligence";

  return (
    <header className="no-print sticky top-0 z-30 border-b border-rule bg-paper">
      <div className="flex h-14 items-center gap-3 px-4 sm:px-6 lg:px-8">
        <MobileNav user={user} workspaces={workspaces} />

        <div className="lg:hidden">
          <Wordmark href={slug ? route.workspace(slug) : "/"} />
        </div>

        <div className="hidden min-w-0 items-center gap-2 text-xs lg:flex">
          <span className="truncate font-medium text-ink">
            {current?.name ?? "Backtrack"}
          </span>
          <span className="text-rule-strong" aria-hidden="true">
            /
          </span>
          <span className="text-ink-muted">{section}</span>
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
              <span className="h-5 w-px bg-rule" aria-hidden="true" />
              <details className="group relative">
                <summary className="flex items-center gap-2 rounded-sm p-1 pr-1.5 transition-colors hover:bg-paper-sunk">
                  <span className="grid size-7 place-items-center rounded-full bg-ink text-[10px] font-semibold text-paper">
                    {initials(user.name)}
                  </span>
                  <span className="hidden text-xs font-medium text-ink md:block">
                    {user.name}
                  </span>
                  <Icon name="chevronDown" size={13} className="hidden text-ink-muted md:block" />
                  <span className="sr-only">Open account menu</span>
                </summary>
                <div className="absolute right-0 top-full z-50 mt-1.5 w-64 rounded-md border border-rule bg-paper p-1 shadow-overlay">
                  <div className="border-b border-rule px-2 py-2">
                    <p className="text-xs font-semibold text-ink">{user.name}</p>
                    <p className="mt-0.5 truncate text-2xs text-ink-muted">{user.email}</p>
                    {current ? (
                      <p className="mt-1 text-2xs text-ink-muted">
                        {current.name}
                        {current.memberRole ? ` · ${current.memberRole}` : ""}
                      </p>
                    ) : null}
                  </div>
                  {slug ? (
                    <Link
                      href={route.settings(slug)}
                      className="mt-1 flex items-center gap-2 rounded-xs px-2 py-2 text-xs text-ink-soft hover:bg-paper-sunk hover:text-ink"
                    >
                      <Icon name="settings" size={14} />
                      Workspace settings
                    </Link>
                  ) : null}
                  <Link
                    href={route.onboarding()}
                    className="flex items-center gap-2 rounded-xs px-2 py-2 text-xs text-ink-soft hover:bg-paper-sunk hover:text-ink"
                  >
                    <Icon name="plus" size={14} />
                    New workspace
                  </Link>
                  <Link
                    href={route.states()}
                    className="flex items-center gap-2 rounded-xs px-2 py-2 text-xs text-ink-soft hover:bg-paper-sunk hover:text-ink"
                  >
                    <Icon name="overview" size={14} />
                    Interface states
                  </Link>
                  <SignOutButton className="mt-1 flex w-full items-center gap-2 rounded-xs border-t border-rule px-2 py-2 text-left text-xs text-ink-soft hover:bg-paper-sunk hover:text-ink" />
                </div>
              </details>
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
