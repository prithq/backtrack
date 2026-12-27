"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { ActionActivity } from "@/components/actions/action-activity";
import { NotificationCenter } from "@/components/notifications/notification-center";
import type { AuthUser, Workspace } from "@/lib/api/types";
import {
  activeWorkspace,
  route,
  workspaceNav,
  type NavItem
} from "@/lib/navigation";
import { PageSearch } from "./page-search";
import { MobileNav } from "./mobile-nav";
import { useDisclosureMenu } from "@/components/ui/use-disclosure-menu";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { initials } from "@/lib/format";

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
  const pages: NavItem[] = slug
    ? [
        ...workspaceNav(slug).flatMap((group) => group.items),
        {
          label: "Contributors",
          icon: "contributors",
          href: route.contributors(slug)
        },
        { label: "Events", icon: "activity", href: route.activity(slug) },
        {
          label: "Notifications",
          icon: "bell",
          href: route.notifications(slug)
        },
        { label: "Settings", icon: "settings", href: route.settings(slug) }
      ]
    : [];
  const account = useDisclosureMenu();
  return (
    <header className="no-print sticky top-0 z-30 bg-paper">
      <div className="flex h-[72px] items-center gap-2 px-3 sm:px-6 lg:px-8">
        <MobileNav user={user} workspaces={workspaces} />

        {slug && <PageSearch pages={pages} />}
        <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
          {user ? (
            <>
              <a
                href="https://github.com"
                aria-label="GitHub"
                className="hidden size-9 place-items-center rounded-sm hover:bg-paper-inset sm:grid"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 16 16"
                  width="20"
                  height="20"
                  fill="currentColor"
                >
                  <path d="M8 0a8 8 0 0 0-2.53 15.59c.4.07.55-.17.55-.38v-1.49c-2.23.48-2.7-1.08-2.7-1.08-.36-.93-.89-1.18-.89-1.18-.73-.5.05-.49.05-.49.81.06 1.23.83 1.23.83.72 1.22 1.88.87 2.34.66.07-.52.28-.87.51-1.07-1.78-.2-3.65-.89-3.65-3.96 0-.88.31-1.59.83-2.15-.08-.2-.36-1.02.08-2.12 0 0 .68-.22 2.2.82A7.66 7.66 0 0 1 8 3.72c.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.52.56.83 1.27.83 2.15 0 3.08-1.87 3.75-3.66 3.95.29.25.55.74.55 1.49v2.33c0 .21.15.46.55.38A8 8 0 0 0 8 0Z" />
                </svg>
              </a>
              <ActionActivity userId={user.id} />
              {current ? (
                <NotificationCenter
                  userId={user.id}
                  organizationId={current.id}
                  workspaceSlug={current.slug}
                />
              ) : null}
              <details {...account.menuProps} className="relative">
                <summary
                  aria-label="Account menu"
                  className="grid size-10 place-items-center rounded-full"
                >
                  <span className="grid size-9 place-items-center rounded-full bg-[#dfebff] text-[#254a89] text-xs">
                    {initials(user.name)}
                  </span>
                  <span className="sr-only">{user.name}</span>
                </summary>
                <div className="menu-panel right-0 w-56 top-full max-h-[50dvh] overflow-auto">
                  <p className="wrap-anywhere p-2 text-xs">{user.email}</p>
                  <Link
                    className="menu-item"
                    href={route.onboarding()}
                    onClick={(e) =>
                      e.currentTarget
                        .closest("details")
                        ?.removeAttribute("open")
                    }
                  >
                    New workspace
                  </Link>
                  <SignOutButton className="menu-item" />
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
