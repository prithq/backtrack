"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Icon } from "@/components/icons";
import { Tag } from "@/components/ui/tag";
import type { Repository } from "@/lib/api/types";
import { ApiError, api } from "@/lib/api/client";
import { formatRelativeTime } from "@/lib/dates";
import { route } from "@/lib/navigation";

export function RepositoryAccess({
  organizationId,
  workspaceSlug,
  repositories,
  canManage
}: {
  organizationId: string;
  workspaceSlug: string;
  repositories: Repository[];
  canManage: boolean;
}) {
  const router = useRouter();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(
    null
  );

  if (repositories.length === 0) {
    return (
      <p className="border-y border-rule py-5 text-xs text-ink-muted">
        No repositories are visible through an installation yet. Install the GitHub
        App, then reconcile the installation to list them.
      </p>
    );
  }

  async function toggle(repository: Repository) {
    setPendingId(repository.id);
    setMessage(null);
    try {
      await api.setRepositoryActive(organizationId, repository.id, !repository.isActive);
      setMessage({
        tone: "success",
        text: `${repository.name} is now ${repository.isActive ? "paused" : "active"}.`
      });
      router.refresh();
    } catch (cause) {
      setMessage({
        tone: "error",
        text:
          cause instanceof ApiError
            ? cause.message
            : "The activation change could not be saved."
      });
    } finally {
      setPendingId(null);
    }
  }

  async function sync(repository: Repository) {
    setPendingId(repository.id);
    setMessage(null);
    try {
      await api.triggerSync(organizationId, repository.id, "incremental");
      setMessage({
        tone: "success",
        text: `An incremental synchronization was queued for ${repository.name}.`
      });
    } catch (cause) {
      setMessage({
        tone: "error",
        text:
          cause instanceof ApiError
            ? cause.message
            : "The synchronization could not be queued."
      });
    } finally {
      setPendingId(null);
    }
  }

  return (
    <div>
      {message ? (
        <p
          role={message.tone === "error" ? "alert" : "status"}
          className={`mb-3 rounded-sm border-l-2 px-3 py-2 text-xs ${
            message.tone === "error"
              ? "border-rust bg-rust-soft text-rust"
              : "border-green bg-green-soft text-green-deep"
          }`}
        >
          {message.text}
        </p>
      ) : null}

      <div className="overflow-x-auto">
        <table className="access-table w-full min-w-[720px] border-collapse text-left text-xs">
          <caption className="sr-only">
            Repository activation and synchronization controls.
          </caption>
          <thead>
            <tr className="border-b border-rule text-2xs text-ink-muted">
              <th scope="col" className="py-2 pr-3 font-medium">Repository</th>
              <th scope="col" className="py-2 pr-3 font-medium">Analysis</th>
              <th scope="col" className="py-2 pr-3 font-medium">Availability</th>
              <th scope="col" className="py-2 pr-3 font-medium">Last sync</th>
              <th scope="col" className="py-2 text-right font-medium">Actions</th>
            </tr>
          </thead>
          <tbody>
            {repositories.map((repository) => {
              const pending = pendingId === repository.id;
              return (
                <tr key={repository.id} className="border-b border-rule/70">
                  <th scope="row" className="py-3 pr-3 text-left font-normal">
                    <Link
                      href={route.repository(workspaceSlug, repository.name)}
                      className="font-medium text-ink hover:text-blue hover:underline"
                    >
                      {repository.name}
                    </Link>
                    <span className="mt-0.5 block font-mono text-2xs text-ink-muted">
                      {repository.fullName}
                    </span>
                  </th>
                  <td className="py-3 pr-3">
                    <Tag tone={repository.isActive ? "green" : "neutral"}>
                      {repository.isActive ? "Active" : "Paused"}
                    </Tag>
                  </td>
                  <td className="py-3 pr-3 text-2xs text-ink-soft">
                    {repository.availability === "AVAILABLE"
                      ? "Available"
                      : repository.availability === "SUSPENDED"
                        ? "Suspended"
                        : "Removed"}
                  </td>
                  <td className="py-3 pr-3 text-2xs text-ink-muted">
                    {formatRelativeTime(repository.lastSuccessfulSyncAt ?? repository.lastSyncedAt)}
                  </td>
                  <td className="py-3">
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        disabled={!canManage || pending}
                        onClick={() => toggle(repository)}
                        className="inline-flex min-h-10 items-center rounded-sm border border-rule bg-paper px-2 text-2xs text-ink-soft hover:border-rule-strong hover:bg-paper-sunk disabled:opacity-50"
                      >
                        {repository.isActive ? "Pause" : "Activate"}
                      </button>
                      <button
                        type="button"
                        disabled={
                          !canManage ||
                          pending ||
                          repository.availability === "REMOVED"
                        }
                        onClick={() => sync(repository)}
                        className="inline-flex min-h-10 items-center gap-1 rounded-sm border border-rule bg-paper px-2 text-2xs text-ink-soft hover:border-rule-strong hover:bg-paper-sunk disabled:opacity-50"
                      >
                        <Icon name="sync" size={12} />
                        {pending ? "Working…" : "Sync"}
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {!canManage ? (
        <p className="mt-3 text-2xs text-ink-muted">
          Your workspace role can read this page but cannot change activation or
          trigger synchronization. The API enforces the same rule.
        </p>
      ) : null}
    </div>
  );
}
