"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import { Icon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Tag } from "@/components/ui/tag";
import { ApiError, api } from "@/lib/api/client";
import type { SavedView, SavedViewVisibility } from "@/lib/api/types";
import { savedViewHref } from "@/lib/saved-views";

export function SavedViewManager({
  organizationId,
  workspaceSlug,
  views,
  repositoryNames
}: {
  organizationId: string;
  workspaceSlug: string;
  views: SavedView[];
  repositoryNames: Record<string, string>;
}) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [editing, setEditing] = useState<SavedView | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [visibility, setVisibility] = useState<SavedViewVisibility>("personal");
  const [makeDefault, setMakeDefault] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const openEdit = (view: SavedView) => {
    setEditing(view);
    setName(view.name);
    setDescription(view.description ?? "");
    setVisibility(view.visibility);
    setMakeDefault(view.isDefault);
    setError(null);
    dialogRef.current?.showModal();
  };

  async function run(id: string, operation: () => Promise<unknown>) {
    setPendingId(id);
    setError(null);
    try {
      await operation();
      router.refresh();
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : "The saved view operation failed.");
    } finally {
      setPendingId(null);
    }
  }

  async function saveEdit() {
    if (!editing) return;
    await run(editing.id, async () => {
      await api.updateSavedView(organizationId, editing.id, {
        surface: editing.surface,
        name,
        description: description.trim() || null,
        visibility,
        makeDefault
      });
      dialogRef.current?.close();
    });
  }

  return (
    <>
      {error ? (
        <p role="alert" className="mb-3 rounded-sm border-l-2 border-rust bg-rust-soft px-3 py-2 text-xs text-rust">
          {error}
        </p>
      ) : null}

      {views.length === 0 ? (
        <p className="border-y border-rule py-5 text-sm text-ink-muted">
          No saved views yet. Open issues or pull requests, choose filters, and use
          Save view.
        </p>
      ) : (
        <ul className="divide-y divide-rule border-y border-rule">
          {views.map((view) => {
            const pending = pendingId === view.id;
            return (
              <li key={view.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2">
                    <Link
                      href={savedViewHref(view, workspaceSlug, repositoryNames)}
                      className="text-sm font-semibold text-ink hover:text-blue hover:underline"
                    >
                      {view.name}
                    </Link>
                    <Tag tone={view.visibility === "workspace" ? "blue" : "neutral"}>
                      {view.visibility === "workspace" ? "Shared" : "Personal"}
                    </Tag>
                    {view.isDefault ? <Tag tone="green">Default</Tag> : null}
                    <Tag tone="neutral">
                      {view.surface === "issues" ? "Issues" : "Pull requests"}
                    </Tag>
                    {view.repository ? (
                      <span className="font-mono text-2xs text-ink-muted">
                        {view.repository.fullName}
                      </span>
                    ) : (
                      <span className="text-2xs text-ink-muted">Workspace</span>
                    )}
                  </p>
                  {view.description ? (
                    <p className="mt-1 max-w-[80ch] text-xs text-ink-muted">{view.description}</p>
                  ) : null}
                  <p className="mt-1 text-2xs text-ink-muted">
                    {Object.entries(view.filters)
                      .filter(([, value]) => value !== undefined)
                      .map(([key, value]) =>
                        Array.isArray(value) ? `${key}=${value.length} repos` : `${key}=${value}`
                      )
                      .join(" · ") || "No filters"}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href={savedViewHref(view, workspaceSlug, repositoryNames)}
                    className="text-2xs font-medium text-blue hover:underline"
                  >
                    Open
                  </Link>
                  {view.canEdit ? (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => openEdit(view)}
                      className="text-2xs text-ink-soft hover:text-ink disabled:opacity-50"
                    >
                      Edit
                    </button>
                  ) : null}
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => run(view.id, () => api.duplicateSavedView(organizationId, view.id))}
                    className="text-2xs text-ink-soft hover:text-ink disabled:opacity-50"
                  >
                    Duplicate
                  </button>
                  {!view.isDefault ? (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => run(view.id, () => api.setDefaultSavedView(organizationId, view.id))}
                      className="text-2xs text-ink-soft hover:text-ink disabled:opacity-50"
                    >
                      Set default
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => run(view.id, () => api.clearDefaultSavedView(organizationId, view.id))}
                      className="text-2xs text-ink-soft hover:text-ink disabled:opacity-50"
                    >
                      Clear default
                    </button>
                  )}
                  {view.canDelete ? (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => {
                        if (!window.confirm(`Delete “${view.name}”?`)) return;
                        void run(view.id, () => api.deleteSavedView(organizationId, view.id));
                      }}
                      className="text-2xs font-medium text-rust hover:underline disabled:opacity-50"
                    >
                      Delete
                    </button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <dialog
        ref={dialogRef}
        aria-labelledby="edit-view-title"
        className="m-auto w-[min(92vw,480px)] rounded-md border border-rule bg-paper p-0 text-ink backdrop:bg-ink/30"
      >
        <div className="flex items-start justify-between gap-4 border-b border-rule px-5 py-4">
          <h2 id="edit-view-title" className="text-sm font-semibold text-ink">
            Edit saved view
          </h2>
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
            <label htmlFor="edit-view-name" className="text-xs font-medium text-ink">
              Name
            </label>
            <input
              id="edit-view-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={80}
              className="field mt-1.5"
            />
          </div>
          <div>
            <label htmlFor="edit-view-description" className="text-xs font-medium text-ink">
              Description
            </label>
            <textarea
              id="edit-view-description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              maxLength={500}
              rows={2}
              className="field mt-1.5 h-auto py-2"
            />
          </div>
          <div>
            <label htmlFor="edit-view-visibility" className="text-xs font-medium text-ink">
              Visibility
            </label>
            <select
              id="edit-view-visibility"
              value={visibility}
              onChange={(event) => setVisibility(event.target.value as SavedViewVisibility)}
              className="field mt-1.5"
            >
              <option value="personal">Personal</option>
              <option value="workspace">Shared with workspace</option>
            </select>
          </div>
          <label className="flex items-center gap-2 text-xs text-ink-soft">
            <input
              type="checkbox"
              checked={makeDefault}
              onChange={(event) => setMakeDefault(event.target.checked)}
            />
            Make this my default view
          </label>
          <p className="text-2xs leading-relaxed text-ink-muted">
            Filters are edited by opening the view, changing filters, and saving a new
            view. This dialog changes the name, description, visibility, and default.
          </p>
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-rule px-5 py-3">
          <Button variant="secondary" onClick={() => dialogRef.current?.close()} disabled={pendingId !== null}>
            Cancel
          </Button>
          <Button variant="accent" onClick={saveEdit} disabled={pendingId !== null || !name.trim()}>
            {pendingId ? "Saving…" : "Save changes"}
          </Button>
        </div>
      </dialog>
    </>
  );
}
