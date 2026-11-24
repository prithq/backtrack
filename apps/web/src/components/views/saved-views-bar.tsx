"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useRef, useState } from "react";

import { Icon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Tag } from "@/components/ui/tag";
import { ApiError, api } from "@/lib/api/client";
import type { SavedView, SavedViewSurface, SavedViewVisibility } from "@/lib/api/types";
import { queryToFilters, savedViewHref } from "@/lib/saved-views";

export function SavedViewsBar({
  organizationId,
  workspaceSlug,
  surface,
  repositoryId,
  views,
  repositoryNames,
  manageHref
}: {
  organizationId: string;
  workspaceSlug: string;
  surface: SavedViewSurface;
  repositoryId?: string;
  views: SavedView[];
  repositoryNames: Record<string, string>;
  manageHref: string;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [visibility, setVisibility] = useState<SavedViewVisibility>("personal");
  const [makeDefault, setMakeDefault] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeView = searchParams.get("view");
  const active = views.find((view) => view.id === activeView) ?? null;
  const rawFilters = Object.fromEntries(searchParams.entries()) as Record<
    string,
    string
  >;
  const repoValues = searchParams.getAll("repos");
  if (repoValues.length > 0) rawFilters.repos = repoValues.join(",");
  const currentFilters = queryToFilters(rawFilters, surface);

  const open = () => {
    setName("");
    setDescription("");
    setVisibility("personal");
    setMakeDefault(false);
    setError(null);
    dialogRef.current?.showModal();
  };

  async function save() {
    setPending(true);
    setError(null);

    try {
      await api.createSavedView(organizationId, {
        name,
        description: description.trim() || null,
        surface,
        visibility,
        repositoryId: repositoryId ?? null,
        filters: currentFilters,
        makeDefault
      });
      dialogRef.current?.close();
      router.refresh();
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : "The view could not be saved.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="mt-4 flex flex-wrap items-center gap-2 rounded-sm border border-rule bg-paper px-3 py-2">
      <span className="text-2xs font-medium text-ink-muted">Views</span>
      <div className="flex min-w-0 flex-1 basis-full flex-wrap items-center gap-1.5 sm:basis-0">
        {views.length === 0 ? (
          <span className="text-2xs text-ink-muted">
            No saved views yet. Configure filters, then save this view.
          </span>
        ) : (
          views.map((view) => {
            const active = view.id === activeView;
            return (
              <Link
                key={view.id}
                href={savedViewHref(view, workspaceSlug, repositoryNames)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-2xs transition-colors ${
                  active
                    ? "border-blue bg-blue-soft font-medium text-blue-deep"
                    : "border-rule bg-paper-sunk text-ink-soft hover:border-rule-strong hover:text-ink"
                }`}
                title={view.description ?? undefined}
              >
                {view.isDefault ? <Icon name="star" size={11} /> : null}
                {view.name}
                {view.visibility === "workspace" ? (
                  <Tag tone="neutral">Shared</Tag>
                ) : null}
              </Link>
            );
          })
        )}
      </div>
      {active?.canEdit ? (
        <button
          type="button"
          disabled={pending}
          onClick={async () => {
            setPending(true);
            setError(null);
            try {
              await api.updateSavedView(organizationId, active.id, {
                surface,
                filters: currentFilters
              });
              router.refresh();
            } catch (cause) {
              setError(
                cause instanceof ApiError
                  ? cause.message
                  : "The saved view filters could not be updated."
              );
            } finally {
              setPending(false);
            }
          }}
          className="inline-flex h-7 items-center gap-1 rounded-sm border border-rule bg-paper px-2 text-2xs text-ink-soft hover:border-rule-strong hover:bg-paper-sunk disabled:opacity-50"
        >
          <Icon name="check" size={12} />
          Update filters
        </button>
      ) : null}
      <button
        type="button"
        onClick={open}
        className="inline-flex h-7 items-center gap-1 rounded-sm border border-rule bg-paper px-2 text-2xs text-ink-soft hover:border-rule-strong hover:bg-paper-sunk"
      >
        <Icon name="plus" size={12} />
        Save view
      </button>
      <Link
        href={manageHref}
        className="inline-flex h-7 items-center rounded-sm px-2 text-2xs text-blue hover:underline"
      >
        Manage
      </Link>
      {error ? (
        <p role="alert" className="w-full text-2xs text-rust">
          {error}
        </p>
      ) : null}

      <dialog
        ref={dialogRef}
        aria-labelledby="save-view-title"
        className="m-auto w-[min(92vw,480px)] rounded-md border border-rule bg-paper p-0 text-ink backdrop:bg-ink/30"
      >
        <div className="flex items-start justify-between gap-4 border-b border-rule px-5 py-4">
          <div>
            <h2 id="save-view-title" className="text-sm font-semibold text-ink">
              Save this view
            </h2>
            <p className="mt-0.5 text-2xs text-ink-muted">
              {Object.keys(currentFilters).length} active filter
              {Object.keys(currentFilters).length === 1 ? "" : "s"}
            </p>
          </div>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            aria-label="Close"
            className="grid size-8 place-items-center rounded-sm text-ink-muted hover:bg-paper-sunk hover:text-ink"
          >
            <Icon name="close" size={16} />
          </button>
        </div>

        <div className="space-y-4 px-5 py-4">
          <div>
            <label htmlFor="view-name" className="text-xs font-medium text-ink">
              Name
            </label>
            <input
              id="view-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={80}
              className="field mt-1.5"
              placeholder="Critical issues"
            />
          </div>
          <div>
            <label htmlFor="view-description" className="text-xs font-medium text-ink">
              Description <span className="text-ink-muted">(optional)</span>
            </label>
            <textarea
              id="view-description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              maxLength={500}
              rows={2}
              className="field mt-1.5 h-auto py-2"
              placeholder="What this view is for"
            />
          </div>
          <div>
            <label htmlFor="view-visibility" className="text-xs font-medium text-ink">
              Visibility
            </label>
            <select
              id="view-visibility"
              value={visibility}
              onChange={(event) => setVisibility(event.target.value as SavedViewVisibility)}
              className="field mt-1.5"
            >
              <option value="personal">Personal to me</option>
              <option value="workspace">Shared with workspace</option>
            </select>
          </div>
          <label className="flex items-center gap-2 text-xs text-ink-soft">
            <input
              type="checkbox"
              checked={makeDefault}
              onChange={(event) => setMakeDefault(event.target.checked)}
            />
            Make this my default {surface === "issues" ? "issues" : "pull request"} view
          </label>

          {error ? (
            <p role="alert" className="rounded-sm border-l-2 border-rust bg-rust-soft px-3 py-2 text-xs text-rust">
              {error}
            </p>
          ) : null}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-rule px-5 py-3">
          <Button variant="secondary" onClick={() => dialogRef.current?.close()} disabled={pending}>
            Cancel
          </Button>
          <Button variant="accent" onClick={save} disabled={pending || !name.trim()}>
            {pending ? "Saving…" : "Save view"}
          </Button>
        </div>
      </dialog>
    </div>
  );
}
