"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { Icon } from "@/components/icons";
import type { AuthUser, Workspace } from "@/lib/api/types";
import { initials } from "@/lib/format";
import {
  activeWorkspace,
  isActivePath,
  repositorySlugFromPath,
  route,
  workspaceNav
} from "@/lib/navigation";
import { Wordmark } from "./wordmark";

function WorkspaceSwitcher({
  activeSlug,
  workspaces,
  onNavigate
}: {
  activeSlug: string | null;
  workspaces: Workspace[];
  onNavigate?: () => void;
}) {
  const active =
    workspaces.find((workspace) => workspace.slug === activeSlug) ?? workspaces[0];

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
          <span className="block truncate text-xs font-semibold text-ink">
            Create a workspace
          </span>
          <span className="block truncate text-2xs text-ink-muted">
            Start with a GitHub organisation
          </span>
        </span>
      </Link>
    );
  }

  return (
    <details className="group relative">
      <summary className="flex w-full items-center gap-2.5 rounded-sm border border-rule bg-paper px-2.5 py-2 text-left transition-colors hover:border-rule-strong hover:bg-paper-sunk">
        <span className="grid size-7 shrink-0 place-items-center rounded-xs bg-blue text-2xs font-semibold text-paper">
          {initials(active.name).slice(0, 1)}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-xs font-semibold text-ink">
            {active.name}
          </span>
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

      <div className="absolute inset-x-0 top-full z-50 mt-1.5 rounded-sm border border-rule bg-paper p-1 shadow-overlay">
        <p className="px-2 pb-1 pt-1.5 text-2xs font-medium text-ink-muted">
          Switch workspace
        </p>
        {workspaces.map((workspace) => {
          const isCurrent = workspace.slug === activeSlug;
          return (
            <Link
              key={workspace.id}
              href={route.workspace(workspace.slug)}
              onClick={onNavigate}
              className="flex items-center gap-2.5 rounded-xs px-2 py-2 text-xs text-ink-soft transition-colors hover:bg-paper-sunk hover:text-ink"
            >
              <span className="grid size-6 place-items-center rounded-xs border border-rule bg-paper-sunk text-[10px] font-medium text-ink-soft">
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

function RepositoryContext({
  pathname,
  activeSlug
}: {
  pathname: string;
  activeSlug: string | null;
}) {
  const repository = repositorySlugFromPath(pathname);
  if (!repository || !activeSlug) return null;

  return (
    <div className="mx-3 mt-6">
      <p className="px-2 pb-1.5 text-2xs font-medium text-ink-muted">Current repository</p>
      <div className="rounded-sm border border-rule bg-paper p-2.5">
        <Link
          href={route.repository(activeSlug, repository)}
          className="group flex items-center gap-2 rounded-xs"
        >
          <Icon name="repositories" size={15} className="shrink-0 text-ink-muted" />
          <span className="min-w-0 flex-1 truncate text-xs font-semibold text-ink group-hover:text-blue">
            {repository}
          </span>
        </Link>
        <div className="mt-2 flex items-center justify-between gap-2 border-t border-rule pt-2">
          <Link
            href={route.health(activeSlug, repository)}
            className="whitespace-nowrap text-2xs font-medium text-blue hover:underline"
          >
            Health report
          </Link>
          <Link
            href={route.repositories(activeSlug)}
            className="whitespace-nowrap text-2xs text-ink-muted hover:text-ink"
          >
            Switch
          </Link>
        </div>
      </div>
    </div>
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
  const pathname = usePathname();
  const current = activeWorkspace(pathname, workspaces);
  const activeSlug = current?.slug ?? null;
  const groups = activeSlug ? workspaceNav(activeSlug) : [];
  const settingsHref = activeSlug ? route.settings(activeSlug) : null;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-rule px-4">
        <Wordmark href={activeSlug ? route.workspace(activeSlug) : "/"} />
        {closeButton}
      </div>

      <div className="shrink-0 px-3 py-3">
        <WorkspaceSwitcher
          activeSlug={activeSlug}
          workspaces={workspaces}
          onNavigate={onNavigate}
        />
      </div>

      <nav
        aria-label="Workspace"
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-4"
      >
        {groups.map((group, groupIndex) => (
          <div key={group.label} className={groupIndex === 0 ? "" : "mt-5"}>
            <p className="px-2.5 pb-1.5 text-2xs font-medium text-ink-muted">{group.label}</p>
            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const active = isActivePath(pathname, item.href, item.exact);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={onNavigate}
                      aria-current={active ? "page" : undefined}
                      className={`relative flex h-10 items-center gap-2.5 rounded-sm px-2.5 text-xs transition-colors duration-150 lg:h-8 ${
                        active
                          ? "bg-paper-inset font-medium text-ink"
                          : "text-ink-soft hover:bg-paper-sunk hover:text-ink"
                      }`}
                    >
                      {active ? (
                        <span className="absolute inset-y-1 left-0 w-[2px] rounded-full bg-blue" />
                      ) : null}
                      <Icon
                        name={item.icon}
                        size={16}
                        className={active ? "text-blue" : "text-ink-muted"}
                      />
                      {item.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}

        {activeSlug ? <RepositoryContext pathname={pathname} activeSlug={activeSlug} /> : null}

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
            className={`flex h-10 items-center gap-2.5 rounded-sm px-2.5 text-xs transition-colors lg:h-8 ${
              isActivePath(pathname, settingsHref)
                ? "bg-paper-inset font-medium text-ink"
                : "text-ink-soft hover:bg-paper-sunk hover:text-ink"
            }`}
          >
            <Icon
              name="settings"
              size={16}
              className={isActivePath(pathname, settingsHref) ? "text-blue" : "text-ink-muted"}
            />
            Settings
          </Link>
        ) : null}

        <Link
          href={route.states()}
          onClick={onNavigate}
          className="mt-2 flex h-8 items-center gap-2.5 rounded-sm px-2.5 text-2xs text-ink-muted transition-colors hover:bg-paper-sunk hover:text-ink"
        >
          <Icon name="overview" size={14} />
          Interface states
        </Link>
      </div>
    </div>
  );
}

export function Sidebar({
  user,
  workspaces
}: {
  user: AuthUser | null;
  workspaces: Workspace[];
}) {
  return (
    <aside className="fixed inset-y-0 left-0 z-40 hidden w-[264px] border-r border-rule bg-paper-sunk lg:block">
      <SidebarContents user={user} workspaces={workspaces} />
    </aside>
  );
}
