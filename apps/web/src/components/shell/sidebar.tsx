"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { Icon } from "@/components/icons";
import type { AuthUser, Workspace } from "@/lib/api/types";
import { initials } from "@/lib/format";
import { activeWorkspace, isActivePath, route, workspaceNav } from "@/lib/navigation";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { useDisclosureMenu } from "@/components/ui/use-disclosure-menu";
import { BrandMark } from "./wordmark";

function WorkspaceSwitcher({
  activeSlug,
  workspaces,
  onNavigate
}: {
  activeSlug: string | null;
  workspaces: Workspace[];
  onNavigate?: () => void;
}) {
  const { menuProps } = useDisclosureMenu();
  const active = workspaces.find((workspace) => workspace.slug === activeSlug) ?? workspaces[0];

  if (!active) {
    return (
      <Link
        href={route.onboarding()}
        onClick={onNavigate}
        className="flex w-full items-center gap-2.5 rounded-sm border border-rule bg-paper px-2.5 py-2 text-left transition-colors hover:border-rule-strong hover:bg-paper-sunk"
      >
        <span className="grid size-7 shrink-0 place-items-center rounded-xs border border-rule bg-paper-sunk text-ink-muted">
          <Icon name="plus" size={15} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-xs font-semibold text-ink">Create a workspace</span>
          <span className="block truncate text-2xs text-ink-muted">
            Start with a GitHub organisation
          </span>
        </span>
      </Link>
    );
  }

  return (
    <details {...menuProps} className="group relative">
      <summary className="flex w-full items-center gap-2.5 rounded-sm border border-rule bg-paper px-2.5 py-2 text-left transition-colors hover:border-rule-strong hover:bg-paper-sunk">
        <span className="grid size-7 shrink-0 place-items-center rounded-xs bg-blue text-2xs font-semibold text-paper">
          {initials(active.name).slice(0, 1)}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-xs font-semibold text-ink">{active.name}</span>
          <span className="block truncate text-2xs text-ink-muted">
            {workspaces.length === 1 ? "1 workspace" : `${workspaces.length} workspaces`}
          </span>
        </span>
        <Icon
          name="chevronDown"
          size={14}
          className="shrink-0 text-ink-muted transition-transform duration-150 group-open:rotate-180"
        />
      </summary>

      <div className="absolute inset-x-0 top-full z-50 max-h-[48dvh] overflow-y-auto mt-1.5 rounded-sm border border-rule bg-paper p-1 shadow-overlay">
        <p className="px-2 pb-1 pt-1.5 text-2xs font-medium text-ink-muted">Switch workspace</p>
        {workspaces.map((workspace) => {
          const isCurrent = workspace.slug === activeSlug;
          return (
            <Link
              key={workspace.id}
              href={route.workspace(workspace.slug)}
              onClick={(event) => {
                event.currentTarget.closest("details")?.removeAttribute("open");
                onNavigate?.();
              }}
              className="flex items-center gap-2.5 rounded-xs px-2 py-2 text-xs text-ink-soft transition-colors hover:bg-paper-inset hover:text-ink"
            >
              <span className="grid size-6 place-items-center rounded-xs border border-rule bg-paper-sunk text-xs font-medium text-ink-soft">
                {initials(workspace.name).slice(0, 2)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{workspace.name}</span>
                <span className="block truncate font-mono text-2xs text-ink-muted">
                  {workspace.slug}
                </span>
              </span>
              {isCurrent ? <Icon name="check" size={13} className="text-blue" /> : null}
            </Link>
          );
        })}
        <Link
          href={route.onboarding()}
          onClick={onNavigate}
          className="mt-1 flex items-center gap-2 rounded-xs border-t border-rule px-2 py-2 text-2xs font-medium text-blue hover:underline"
        >
          <Icon name="plus" size={13} />
          New workspace
        </Link>
      </div>
    </details>
  );
}

export function SidebarContents({
  user,
  workspaces,
  onNavigate,
  closeButton
}: {
  user: AuthUser | null;
  workspaces: Workspace[];
  onNavigate?: () => void;
  closeButton?: ReactNode;
}) {
  const account = useDisclosureMenu();
  const pathname = usePathname();
  const current = activeWorkspace(pathname, workspaces);
  const activeSlug = current?.slug ?? null;
  const groups = activeSlug ? workspaceNav(activeSlug) : [];
  const settingsHref = activeSlug ? route.settings(activeSlug) : null;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-[72px] shrink-0 items-center justify-between px-4">
        <BrandMark href={activeSlug ? route.workspace(activeSlug) : "/"} />
        {closeButton}
      </div>

      {!current || workspaces.length > 1 ? (
        <div className="shrink-0 px-3 py-3">
          <WorkspaceSwitcher activeSlug={activeSlug} workspaces={workspaces} onNavigate={onNavigate} />
        </div>
      ) : null}

      <nav
        aria-label="Workspace"
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-4"
      >
        {groups.map((group, groupIndex) => (
          <div key={group.label} className={groupIndex === 0 ? "" : "mt-5"}>
            <p className="mb-2 px-3 font-mono text-[11px] uppercase tracking-[0.12em] text-ink-muted">{group.label}</p>
            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const active =
                  isActivePath(pathname, item.href, item.exact) ||
                  (item.icon === "activity" &&
                    activeSlug &&
                    [route.activity(activeSlug), route.notifications(activeSlug)].includes(pathname));
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={onNavigate}
                      aria-current={active ? "page" : undefined}
                      className={`relative flex h-10 items-center gap-3 rounded-sm px-3 text-sm font-medium transition-colors duration-150 ${
                        active
                          ? "bg-[#eae9e6] font-semibold text-ink"
                          : "text-ink-soft hover:bg-paper-inset hover:text-ink"
                      }`}
                    >
                      <Icon
                        name={item.icon}
                        size={19}
                        className={active ? "text-ink" : "text-ink-muted"}
                      />
                      {item.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}

        {!user ? (
          <div className="mt-5 rounded-sm border border-rule bg-paper p-3">
            <p className="text-xs font-semibold text-ink">Sign in to see your work</p>
            <p className="mt-1 text-2xs leading-relaxed text-ink-muted">
              Workspaces, repositories, and attention items appear after authentication.
            </p>
            <Link
              href={route.signIn()}
              onClick={onNavigate}
              className="mt-2 inline-flex text-2xs font-medium text-blue hover:underline"
            >
              Sign in
            </Link>
          </div>
        ) : null}
      </nav>

      <div className="shrink-0 border-t border-rule px-3 py-3">
        {settingsHref ? (
          <Link
            href={settingsHref}
            onClick={onNavigate}
            aria-current={isActivePath(pathname, settingsHref) ? "page" : undefined}
            className={`flex h-10 items-center gap-3 rounded-sm px-3 text-sm font-medium transition-colors ${
              isActivePath(pathname, settingsHref)
                ? "bg-[#eae9e6] font-semibold text-ink"
                : "text-ink-soft hover:bg-paper-inset hover:text-ink"
            }`}
          >
            <Icon
              name="settings"
              size={19}
              className={isActivePath(pathname, settingsHref) ? "text-ink" : "text-ink-muted"}
            />
            Settings
          </Link>
        ) : null}

        {user ? (
          <details {...account.menuProps} className="relative">
            <summary className="flex min-h-11 items-center gap-2 rounded-sm px-2 text-sm hover:bg-paper-sunk">
              <span className="grid size-8 place-items-center rounded-full bg-[#dfebff] text-[#254a89] text-xs">{initials(user.name)}</span>
              <span className="min-w-0 flex-1 truncate">{user.name}</span>
              <Icon name="chevronDown" size={16} />
            </summary>
            <div className="menu-panel inset-x-0 bottom-full max-h-[50dvh] overflow-auto">
              <p className="wrap-anywhere p-2 text-xs">{user.email}</p>
              <Link className="menu-item" href={route.onboarding()} onClick={onNavigate}>
                New workspace
              </Link>
              <SignOutButton className="menu-item" />
            </div>
          </details>
        ) : null}
      </div>
    </div>
  );
}

export function Sidebar({ user, workspaces }: { user: AuthUser | null; workspaces: Workspace[] }) {
  return (
    <aside className="fixed inset-y-0 left-0 z-40 hidden w-[236px] bg-paper-sunk lg:block">
      <SidebarContents user={user} workspaces={workspaces} />
    </aside>
  );
}
