import { Icon } from "@/components/icons";
import { Status } from "@/components/ui/tag";
import type { Repository, SyncRun } from "@/lib/api/types";
import { formatDateTime, formatRelativeTime } from "@/lib/dates";

const statusTone = {
  COMPLETED: "green",
  RUNNING: "blue",
  PENDING: "neutral",
  FAILED: "rust",
  CANCELLED: "neutral"
} as const;

const statusLabel = {
  COMPLETED: "Succeeded",
  RUNNING: "Running",
  PENDING: "Queued",
  FAILED: "Failed",
  CANCELLED: "Cancelled"
} as const;

export function SyncPanel({
  repository,
  runs
}: {
  repository: Repository;
  runs: SyncRun[];
}) {
  const latest = runs[0];

  return (
    <div>
      <div className="flex items-center justify-between gap-4">
        {latest ? (
          <Status tone={statusTone[latest.status]} pulse={latest.status === "RUNNING"}>
            {statusLabel[latest.status]}
          </Status>
        ) : (
          <Status tone="neutral">{repository.lastSuccessfulSyncAt ? "No recent run history" : "Never synchronized"}</Status>
        )}
        <span className="text-2xs text-ink-muted">
          {runs.length} recorded {runs.length === 1 ? "run" : "runs"}
        </span>
      </div>

      <dl className="mt-4 divide-y divide-rule border-y border-rule">
        <div className="flex items-baseline justify-between gap-4 py-2.5">
          <dt className="text-xs text-ink-soft">Last successful sync</dt>
          <dd className="text-xs text-ink tabular">
            {formatRelativeTime(repository.lastSuccessfulSyncAt)}
          </dd>
        </div>
        <div className="flex items-baseline justify-between gap-4 py-2.5">
          <dt className="text-xs text-ink-soft">Last attempt</dt>
          <dd className="text-xs text-ink tabular">
            {formatRelativeTime(repository.lastSyncedAt)}
          </dd>
        </div>
        {latest ? (
          <>
            <div className="flex items-baseline justify-between gap-4 py-2.5">
              <dt className="text-xs text-ink-soft">Completed</dt>
              <dd className="text-xs text-ink tabular">
                {formatDateTime(latest.completedAt)}
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-4 py-2.5">
              <dt className="text-xs text-ink-soft">Records written</dt>
              <dd className="text-xs text-ink tabular">
                {(
                  latest.issuesSynced +
                  latest.pullRequestsSynced +
                  latest.commitsSynced +
                  latest.reviewsSynced
                ).toLocaleString("en-US")}
              </dd>
            </div>
          </>
        ) : null}
        <div className="flex items-baseline justify-between gap-4 py-2.5">
          <dt className="text-xs text-ink-soft">Checkpoint</dt>
          <dd className="text-xs text-ink tabular">
            {formatDateTime(repository.syncCheckpointAt)}
          </dd>
        </div>
      </dl>

      {latest?.error ? (
        <p className="mt-3 rounded-sm border-l-2 border-rust bg-rust-soft px-3 py-2 text-2xs leading-relaxed text-rust">
          {latest.error}
        </p>
      ) : null}

      <p className="mt-3 flex items-start gap-2 text-2xs leading-relaxed text-ink-muted">
        <Icon name="sync" size={13} className="mt-0.5 shrink-0" />
        The API stores raw GitHub data. Metrics are derived, never edited by hand.
      </p>
    </div>
  );
}
