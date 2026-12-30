"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { MetricGrid } from "@/components/ui/metric-grid";
import { Icon } from "@/components/icons";
import { Focus } from "./focus";
import { FocusedReview } from "./focused-review";
import { buttonClass, ButtonLink } from "@/components/ui/button";
import { PageHeader } from "@/components/shell/page-header";
import { api, ApiError } from "@/lib/api/client";
import type {
  InboxItem,
  InboxPage,
  InboxSummary,
  InboxWorkflowState,
  Workspace
} from "@/lib/api/types";
import {
  actionIsTerminal,
  getTrackedActions,
  subscribeActions
} from "@/lib/action-tracker";
import { formatShortDate } from "@/lib/dates";
import {
  groupInboxItems,
  inboxHref,
  withWorkflowState,
  type InboxFilterState
} from "@/lib/inbox";
import { route } from "@/lib/navigation";
import { InboxDetail } from "./inbox-detail";
import { InboxFilters, InboxViewTabs } from "./inbox-filters";
import { InboxItemRow } from "./inbox-item";
import { SessionStrip } from "./session-strip";

type Notice = {
  tone: "success" | "error";
  message: string;
  itemId?: string;
  undo?: () => void;
};

const sectionDescription: Record<string, string> = {
  deferred: "Reminders you set. They return automatically.",
  dismissed: "Hidden until the reading materially changes."
};

export function InboxClient({
  context, incomplete, disconnected, workspace,
  userId,
  organizationId,
  initial,
  syncing,
  paginated,
  initialItemId,
  filters
}: {
  context: React.ReactNode;
  incomplete: boolean;
  disconnected: boolean;
  workspace: Workspace;
  userId: string | null;
  organizationId: string;
  initial: InboxPage;
  syncing: boolean;
  paginated: boolean;
  initialItemId: string | null;
  filters: InboxFilterState;
}) {
  const router = useRouter();
  const startRef = useRef<HTMLButtonElement>(null);
  const [review,setReview] = useState<{ids:string[]; position:number}|null>(null);
  const advance = (id?:string) => setReview(pass =>
    pass && (!id || pass.ids[pass.position]===id) ? {...pass,position:pass.position+1} : pass
  );
  const [items, setItems] = useState<InboxItem[]>(initial.items);
  const current = review ? items.find(item => item.id === review.ids[review.position]) : undefined;
  const [nextCursor, setNextCursor] = useState<string | null>(initial.nextCursor);
  const [summary, setSummary] = useState<InboxSummary>(initial.summary);
  const [activeId, setActiveId] = useState<string | null>(initialItemId);
  const [busyId, setBusyId] = useState<string | null>(null);
  const noticeRef = useRef<HTMLDivElement>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [sessionToken, setSessionToken] = useState(0);

  // A server refresh (filter change, action completion, router.refresh) is the
  // authoritative replacement for the optimistic list.
  useEffect(() => {
    setItems(initial.items);
    setNextCursor(initial.nextCursor);
    setSummary(initial.summary);
  }, [initial]);

  useEffect(() => {
    const onPopState = () => {
      const value = new URL(window.location.href).searchParams.get("item");
      setActiveId(value);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    if (!userId) return;

    const seen = new Set(
      getTrackedActions(userId)
        .filter((entry) => actionIsTerminal(entry.status))
        .map((entry) => entry.actionId)
    );

    return subscribeActions(userId, (entries) => {
      let completed = false;
      for (const entry of entries) {
        if (actionIsTerminal(entry.status) && !seen.has(entry.actionId)) {
          seen.add(entry.actionId);
          completed = true;
        }
      }
      if (completed) {
        setSessionToken((value) => value + 1);
        router.refresh();
      }
    });
  }, [userId, router]);

  const groups = useMemo(() => {
    if (filters.state === "active") return groupInboxItems(items);
    return [
      {
        key: filters.state,
        title: filters.state === "deferred" ? "Deferred" : "Dismissed",
        description: sectionDescription[filters.state] ?? "",
        items
      }
    ];
  }, [items, filters.state]);

  const visibleItem = activeId
    ? items.find((item) => item.id === activeId) ?? null
    : null;

  // A successful move removes the row that opened the dialog.
  useEffect(() => {
    if (notice?.tone === "success" && document.activeElement === document.body) {
      noticeRef.current?.focus();
    }
  }, [notice]);

  const hasFilters = Boolean(filters.view || filters.kind || filters.severity || filters.repositoryId);
  const activeRepository = filters.repositoryId
    ? initial.repositories.find((repository) => repository.id === filters.repositoryId)
    : null;

  const openItem = (id: string) => {
    setActiveId(id);
    const url = new URL(window.location.href);
    url.searchParams.set("item", id);
    window.history.pushState({}, "", url);
  };

  const closeDetail = () => {
    setActiveId(null);
    const url = new URL(window.location.href);
    url.searchParams.delete("item");
    window.history.replaceState({}, "", url);
  };

  const applyItem = (id: string, nextState: InboxWorkflowState, patch: Partial<InboxItem["workflow"]>) => {
    advance(id);
    // A pending request may finish after the user has opened another item.
    if (new URL(window.location.href).searchParams.get("item") === id) closeDetail();
    setItems((previous) =>
      previous
        .map((item) =>
          item.id === id
            ? {
                ...item,
                workflow: {
                  state: nextState,
                  deferUntil: patch.deferUntil ?? null,
                  dismissedReason: patch.dismissedReason ?? null,
                  updatedAt: patch.updatedAt ?? new Date().toISOString()
                }
              }
            : item
        )
        .filter((item) => item.workflow.state === filters.state)
    );
  };

  const defer = async (item: InboxItem, until: "later_today" | "tomorrow" | "next_week") => {
    setBusyId(item.id);
    setNotice(null);
    try {
      const result = await api.deferInboxItem(organizationId, item.id, { until });
      applyItem(item.id, "deferred", { deferUntil: result.deferUntil });
      setSummary((current) => withWorkflowState(current, item, "deferred"));
      setSessionToken((value) => value + 1);
      setNotice({
        tone: "success",
        message: `Deferred until ${formatShortDate(result.deferUntil)}. The GitHub issue was not changed.`,
        undo: () => void restore(item)
      });
      router.refresh();
    } catch (cause) {
      setNotice({
        tone: "error",
        itemId: item.id,
        message: cause instanceof ApiError ? cause.message : "The item could not be deferred."
      });
    } finally {
      setBusyId(null);
    }
  };

  const dismiss = async (item: InboxItem, reason: string) => {
    setBusyId(item.id);
    setNotice(null);
    try {
      await api.dismissInboxItem(organizationId, item.id, reason ? { reason } : {});
      applyItem(item.id, "dismissed", { dismissedReason: reason || null });
      setSummary((current) => withWorkflowState(current, item, "dismissed"));
      setSessionToken((value) => value + 1);
      setNotice({
        tone: "success",
        message: "Dismissed from Inbox. The GitHub issue was not changed.",
        undo: () => void restore(item)
      });
      router.refresh();
    } catch (cause) {
      setNotice({
        tone: "error",
        itemId: item.id,
        message: cause instanceof ApiError ? cause.message : "The item could not be dismissed."
      });
    } finally {
      setBusyId(null);
    }
  };

  const restore = async (item: InboxItem) => {
    setBusyId(item.id);
    setNotice(null);
    try {
      await api.restoreInboxItem(organizationId, item.id);
      applyItem(item.id, "active", {});
      setSummary((current) => withWorkflowState(current, item, "active"));
      setSessionToken((value) => value + 1);
      setNotice({ tone: "success", message: "Returned to the active inbox." });
      router.refresh();
    } catch (cause) {
      setNotice({
        tone: "error",
        itemId: item.id,
        message: cause instanceof ApiError ? cause.message : "The item could not be restored."
      });
    } finally {
      setBusyId(null);
    }
  };

  const loadMore = async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    setNotice(null);
    try {
      const page = await api.listInbox(organizationId, {
        ...filters,
        cursor: nextCursor,
        limit: 30
      });
      setItems((previous) => {
        const known = new Set(previous.map((item) => item.id));
        return [...previous, ...page.items.filter((item) => !known.has(item.id))];
      });
      setNextCursor(page.nextCursor);
      setSummary(page.summary);
    } catch (cause) {
      setNotice({
        tone: "error",
        message: cause instanceof ApiError ? cause.message : "More items could not be loaded."
      });
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <>
      <div className={!review && !disconnected ? "today-layout" : undefined}>
      <div className="min-w-0">
      {review ? <FocusedReview key={review.position} item={current} position={review.position}
        total={review.ids.length} busy={!!busyId}
        onNext={() => advance()}
        onExit={() => { setReview(null); requestAnimationFrame(() => (startRef.current ?? document.getElementById("main"))?.focus()); }}
        onInspect={() => current && openItem(current.id)}
        onDismiss={() => current && void dismiss(current,"")}
        onDefer={() => current && void defer(current,"tomorrow")}
      /> : <>
      <PageHeader title="Inbox" breadcrumbs={[]}
        actions={filters.state==="active" && items.length ? <button ref={startRef} disabled={!!busyId}
          className={buttonClass({variant:"primary",className:"w-full sm:w-auto"})}
          onClick={()=>setReview({ids:items.map(item=>item.id),position:0})}>
          Start review <Icon name="arrowRight" size={17}/>
        </button> : undefined} />
      <Focus workspace={organizationId} slug={workspace.slug} refresh={sessionToken} inspect={openItem} loaded={items.map(i=>i.id)} />
      {incomplete && !disconnected && !syncing && <p className="mt-3 text-sm text-amber">Coverage is incomplete. Some projects may be paused, unsynced or missing data. <Link className="underline" href={route.settings(workspace.slug)}>Check synchronization</Link></p>}
      {!disconnected && !syncing && summary.totalActive > 0 && (
        <MetricGrid metrics={[
          { label: "Active items", value: summary.totalActive, icon: "inbox" },
          { label: "Needs attention", value: summary.needsAttention, icon: "alert" },
          { label: "Up next", value: summary.upNext, icon: "clock" },
          { label: "Watch", value: summary.watch, icon: "activity" }
        ]} />
      )}
      </>}
      {notice ? (
        <div
          ref={noticeRef}
          tabIndex={-1}
          role={notice.tone === "error" ? "alert" : "status"}
          className={`mt-4 flex items-start justify-between gap-4 rounded-sm border px-3 py-2 text-xs ${
            notice.tone === "error"
              ? "border-rust/30 bg-rust-soft/50 text-rust"
              : "border-green/25 bg-green-soft/40 text-ink-soft"
          }`}
        >
          <span className="leading-5">{notice.message}</span>
          <span className="flex shrink-0 items-center gap-3">
            {notice.undo ? (
              <button
                type="button"
                onClick={() => {
                  setNotice(null);
                  notice.undo?.();
                }}
                className="font-medium text-ink underline decoration-rule-strong underline-offset-2"
              >
                Undo
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => setNotice(null)}
              aria-label="Dismiss message"
              className="text-ink-muted hover:text-ink"
            >
              <Icon name="close" size={13} />
            </button>
          </span>
        </div>
      ) : null}

      {!review && <section className="mt-7 min-w-0" aria-label="Maintenance queue">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">Maintenance queue</h2>
          <Link href={route.issues(workspace.slug)} className="text-xs font-medium">Triage →</Link>
        </div>
      <div className="mt-4 flex flex-wrap items-end justify-between gap-3 border-b border-rule">
        <InboxViewTabs slug={workspace.slug} filters={filters} summary={summary} />
        <p className="pb-2.5 text-2xs text-ink-muted">
          {hasFilters ? (
            <>
              {activeRepository ? activeRepository.fullName : "All repositories"}
              {filters.view ? " · Saved view" : ""}
              {filters.kind ? ` · ${filters.kind === "pull" ? "Pull requests" : "Issues"}` : ""}
              {filters.severity ? ` · ${filters.severity}` : ""}
              {" · "}
              <Link
                href={inboxHref(workspace.slug, { state: filters.state })}
                className="text-ink-muted underline decoration-rule-strong underline-offset-2 hover:text-ink"
              >
                Clear
              </Link>
            </>
          ) : (
            null
          )}
        </p>
      </div>

      <div className="my-4 flex flex-wrap gap-2">
        <InboxFilters slug={workspace.slug} filters={filters} repositories={initial.repositories}/>
        <ButtonLink href={route.savedViews(workspace.slug)}>Saved views</ButtonLink>
        {activeRepository && <ButtonLink href={route.repoIssues(workspace.slug,activeRepository.name)}>Bulk issue actions</ButtonLink>}
      </div>
      {items.length === 0 && !nextCursor ? (
        <EmptyInbox
          noRepositories={disconnected}
          incomplete={incomplete}
          syncing={syncing}
          startHref={paginated ? inboxHref(workspace.slug, filters) : undefined}
          state={filters.state}
          hasFilters={hasFilters}
          slug={workspace.slug}
          repositoryName={activeRepository?.fullName ?? null}
        />
      ) : (
        <div className="mt-2">
          {groups.map((group) => (
            <section
              key={group.key}
              aria-labelledby={`inbox-section-${group.key}`}
              className="mt-4 first:mt-2"
            >
              <div className="flex items-baseline justify-between gap-4">
                <h2
                  id={`inbox-section-${group.key}`}
                  className="text-xs font-semibold text-ink"
                >
                  {group.title}
                </h2>
                <span className="tabular text-2xs text-ink-muted">{group.items.length}</span>
              </div>
              <p className="sr-only">{group.description}</p>

              <ul className="mt-2 rounded-lg border border-rule bg-paper">
                {group.items.map((item) => (
                  <InboxItemRow
                    key={item.id}
                    item={item}
                    busy={busyId === item.id}
                    onOpen={() => openItem(item.id)}
                    onDefer={(until) => void defer(item, until)}
                    onDismiss={() => void dismiss(item, "")}
                    onRestore={() => void restore(item)}
                  />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-rule pt-4">
        <p className="max-w-[62ch] text-2xs leading-5 text-ink-muted">
          Ordered by priority and age. Review covers the loaded items.
        </p>
        {nextCursor ? (
          <button
            type="button"
            onClick={() => void loadMore()}
            disabled={loadingMore}
            className="inline-flex h-8 items-center rounded-sm border border-rule bg-paper px-3 text-xs text-ink-soft transition-colors hover:border-rule-strong hover:bg-paper-sunk disabled:opacity-50"
          >
            {loadingMore ? "Loading…" : "Load more"}
          </button>
        ) : null}
      </div>

      {initial.scan.truncated ? (
        <p className="mt-3 text-2xs leading-5 text-ink-muted">
          This reading covers the first {initial.scan.issuesScanned} open issues and{" "}
          {initial.scan.pullsScanned} open pull requests. Counts above that bound are
          not claimed.
        </p>
      ) : null}

      </section>}
      </div>
      {!review && <aside className="today-context min-w-0" aria-label="Project context">
        {!disconnected && context}
        <details>
          <summary className="flex items-center gap-2 py-2 text-sm font-medium"><Icon name="chevronDown" size={16}/>Recent queue activity</summary>
        <SessionStrip
          userId={userId}
          organizationId={organizationId}
          remaining={summary.totalActive}
          refreshToken={sessionToken}
        />
        </details>
      </aside>}
      </div>
      {visibleItem ? (
        <InboxDetail
          item={visibleItem}
          organizationId={organizationId}
          workspaceSlug={workspace.slug}
          capabilities={initial.capabilities[visibleItem.repository.id]}
          busy={busyId === visibleItem.id}
          error={notice?.tone === "error" && notice.itemId === visibleItem.id ? notice.message : null}
          onClose={closeDetail}
          onDefer={(until) => void defer(visibleItem, until)}
          onDismiss={(reason) => void dismiss(visibleItem, reason)}
          onRestore={() => void restore(visibleItem)}
        />
      ) : null}
    </>
  );
}

export function EmptyInbox({
  incomplete = false,
  noRepositories = false,
  syncing = false,
  startHref,
  state,
  hasFilters,
  slug,
  repositoryName
}: {
  incomplete?: boolean;
  noRepositories?: boolean;
  syncing?: boolean;
  startHref?: string;
  state: InboxWorkflowState;
  hasFilters: boolean;
  slug: string;
  repositoryName: string | null;
}) {
  const getCopy = () => {
    if (startHref) return { title: "No more items", body: "Return to the first page of this view." };
    if (noRepositories) return {
      title: "No repositories connected",
      body: "Connect a repository in Settings, then activate it to begin synchronization."
    };
    if (syncing) return {
      title: "Repository sync in progress",
      body: "Check back after synchronization finishes."
    };
    if (incomplete) return { title: "No items in the available data", body: "Check project coverage before relying on this queue." };
    return hasFilters
      ? {
          title: "No items match this view",
          body: `Nothing in ${repositoryName ?? "this scope"} currently meets these filters.`
        }
      : state === "deferred"
        ? {
            title: "Nothing deferred",
            body: "Deferred items return automatically. They never close or edit the GitHub issue."
          }
        : state === "dismissed"
          ? {
              title: "Nothing dismissed",
              body: "Dismissed items stay hidden until the deterministic reading materially changes."
            }
          : {
              title: "Nothing needs you right now",
              body: "No items in the current reading need attention."
            };
  };
  const copy = getCopy();

  return (
    <div role="status" className="mt-5 rounded-lg border border-rule p-6">
      <span className="grid size-8 place-items-center rounded-sm border border-rule bg-paper-sunk text-ink-muted">
        <Icon name="inbox" size={16} />
      </span>
      <h2 className="mt-4 font-display text-xl font-medium text-ink">{copy.title}</h2>
      <p className="mt-2 text-sm leading-6 text-ink-soft">{copy.body}</p>
      <div className="mt-4 flex flex-wrap items-center gap-3 text-xs">
        <Link
          href={startHref ?? (noRepositories ? route.settings(slug) : route.repositories(slug))}
          className="font-medium text-blue underline decoration-blue/25 underline-offset-2 hover:text-blue-deep"
        >
          {startHref ? "Back to start" : noRepositories ? "Workspace settings" : "Browse repositories"}
        </Link>
        {hasFilters ? (
          <Link
            href={inboxHref(slug, { state })}
            className="text-ink-muted hover:text-ink"
          >
            Clear filters
          </Link>
        ) : null}
        {state !== "active" ? (
          <Link href={inboxHref(slug, { state: "active" })} className="text-ink-muted hover:text-ink">
            Back to active
          </Link>
        ) : null}
      </div>
    </div>
  );
}
