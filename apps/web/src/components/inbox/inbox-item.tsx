"use client";

import { useDisclosureMenu, closeMenu } from "@/components/ui/use-disclosure-menu";
import { Icon } from "@/components/icons";
import type { InboxItem } from "@/lib/api/types";
import { formatShortDate } from "@/lib/dates";
import { severityLabel } from "@/lib/inbox";

const dotTone: Record<InboxItem["severity"], string> = {
  now: "bg-amber",
  soon: "bg-ink-muted",
  watch: "bg-rule-strong"
};

export function InboxItemRow({
  item,
  busy,
  onOpen,
  onDefer,
  onDismiss,
  onRestore
}: {
  item: InboxItem;
  busy: boolean;
  onOpen: () => void;
  onDefer: (until: "tomorrow" | "next_week") => void;
  onDismiss: () => void;
  onRestore: () => void;
}) {
  const { detailsRef, setOpen } = useDisclosureMenu();
  const closeRowMenu = (event: React.MouseEvent<HTMLElement>) => {
    closeMenu(event.currentTarget.closest("details"));
  };

  // When the context-aware reading knows who is waiting, let that lead the row.
  // The original attention reason remains in the detail drawer.
  const waitingSignal =
    item.workflow.state === "active"
      ? item.signals.find((signal) =>
          [
            "waiting_for_maintainer",
            "waiting_for_contributor",
            "waiting_for_review",
            "awaiting_information",
            "blocked"
          ].includes(signal.kind)
        )
      : undefined;

  const meta =
    item.workflow.state === "deferred" && item.workflow.deferUntil
      ? `Deferred until ${formatShortDate(item.workflow.deferUntil)}`
      : item.workflow.state === "dismissed"
        ? `Dismissed${item.workflow.dismissedReason ? ` · ${item.workflow.dismissedReason}` : ""}`
        : waitingSignal?.label ?? item.reason.message;

  const showAge =
    item.workflow.state === "active" &&
    (Boolean(waitingSignal) || !/\d/.test(item.reason.message));
  const otherSignals = item.signals.filter(
    (signal) => signal.kind !== waitingSignal?.kind
  );

  return (
    <li className="group relative border-b border-rule last:border-b-0">
      <div className="flex items-start gap-3 py-4 pl-1 pr-1 transition-colors group-hover:bg-paper-sunk/45 sm:gap-4 sm:pl-2">
        <span
          className={`mt-2 size-1.5 shrink-0 rounded-full ${dotTone[item.severity]}`}
          aria-hidden="true"
        />

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className="font-mono text-2xs text-ink-muted">
              {item.kind === "pull" ? "PR" : "Issue"} #{item.number}
            </span>
            <button
              type="button"
              aria-haspopup="dialog"
              onClick={onOpen}
              className="max-w-full rounded-xs text-left text-[15px] font-medium leading-6 text-ink decoration-rule-strong underline-offset-2 hover:underline focus-visible:underline"
            >
              {item.title}
            </button>
          </div>

          <p className="mt-1 text-xs leading-5 text-ink-soft">
            <span className={item.severity === "now" ? "font-medium text-amber" : ""}>
              {severityLabel(item.severity)}
            </span>
            <span className="text-ink-faint" aria-hidden="true">
              {" · "}
            </span>
            <span className="font-mono text-2xs text-ink-muted">{item.repository.fullName}</span>
            <span className="text-ink-faint" aria-hidden="true">
              {" · "}
            </span>
            <span>{meta}</span>
            {showAge ? (
              <>
                <span className="text-ink-faint" aria-hidden="true">
                  {" · "}
                </span>
                <span className="text-ink-muted">
                  {item.ageDays === 0 ? "today" : `${item.ageDays}d`}
                </span>
              </>
            ) : null}
          </p>

          {otherSignals.length > 0 ? (
            <p className="mt-0.5 text-2xs leading-5 text-ink-muted">
              {otherSignals.map((signal, index) => (
                <span key={signal.kind}>
                  {index > 0 ? (
                    <span className="text-ink-faint" aria-hidden="true">
                      {" · "}
                    </span>
                  ) : null}
                  {signal.label}
                </span>
              ))}
            </p>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-1.5 pt-0.5">
          {item.workflow.state === "active" ? (
            item.suggestedAction.href ? (
              <a
                href={item.suggestedAction.href}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-7 items-center gap-1 rounded-sm border border-rule bg-paper px-1.5 text-2xs font-medium text-ink-soft transition-colors hover:border-rule-strong hover:bg-paper-sunk hover:text-ink sm:px-2"
              >
                <span className="hidden sm:inline">{item.kind === "pull" ? "Review" : "Open"}</span>
                <span className="sm:hidden">
                  <Icon name="external" size={14} />
                </span>
                <Icon name="arrowUpRight" size={12} className="hidden text-ink-muted sm:block" />
                <span className="sr-only">
                  {item.suggestedAction.label} on GitHub
                </span>
              </a>
            ) : null
          ) : (
            <button
              type="button"
              onClick={onRestore}
              disabled={busy}
              className="inline-flex h-7 items-center rounded-sm border border-rule bg-paper px-2 text-2xs font-medium text-ink-soft transition-colors hover:border-rule-strong hover:bg-paper-sunk disabled:opacity-50"
            >
              Restore
            </button>
          )}

          <details
            ref={detailsRef}
            onToggle={(event) => setOpen(event.currentTarget.open)}
            className="relative"
          >
            <summary
              className="grid size-7 place-items-center rounded-sm text-ink-muted transition-colors hover:bg-paper-inset hover:text-ink"
              aria-label={`More actions for ${item.kind} ${item.number}`}
            >
              <Icon name="more" size={15} />
            </summary>

            <div className="menu-panel right-0 w-52">
              <button
                type="button"
                className="menu-item"
                onClick={(event) => {
                  closeRowMenu(event);
                  onOpen();
                }}
              >
                Inspect
              </button>

              {item.workflow.state === "active" ? (
                <>
                  <button
                    type="button"
                    className="menu-item"
                    disabled={busy}
                    onClick={(event) => {
                      closeRowMenu(event);
                      onDefer("tomorrow");
                    }}
                  >
                    <Icon name="clock" size={13} className="text-ink-muted" />
                    Defer until tomorrow
                  </button>
                  <button
                    type="button"
                    className="menu-item"
                    disabled={busy}
                    onClick={(event) => {
                      closeRowMenu(event);
                      onDefer("next_week");
                    }}
                  >
                    <Icon name="clock" size={13} className="text-ink-muted" />
                    Defer one week
                  </button>
                  <button
                    type="button"
                    className="menu-item"
                    disabled={busy}
                    onClick={(event) => {
                      closeRowMenu(event);
                      onDismiss();
                    }}
                  >
                    <Icon name="close" size={13} className="text-ink-muted" />
                    Dismiss
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="menu-item"
                  disabled={busy}
                  onClick={(event) => {
                    closeRowMenu(event);
                    onRestore();
                  }}
                >
                  Restore to inbox
                </button>
              )}

              <a
                href={item.htmlUrl}
                target="_blank"
                rel="noreferrer"
                className="menu-item"
                onClick={closeRowMenu}
              >
                <Icon name="external" size={13} className="text-ink-muted" />
                Open on GitHub
              </a>
            </div>
          </details>
        </div>
      </div>
    </li>
  );
}
