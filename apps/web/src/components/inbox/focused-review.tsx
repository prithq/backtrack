"use client";

import { useEffect, useRef } from "react";
import { Icon } from "@/components/icons";
import { Button, buttonClass } from "@/components/ui/button";
import type { InboxItem } from "@/lib/api/types";

export function FocusedReview({item, position, total, busy, onExit, onNext, onDismiss, onDefer, onInspect}: {
  item?: InboxItem;
  position: number;
  total: number;
  busy: boolean;
  onExit: () => void;
  onNext: () => void;
  onDismiss: () => void;
  onDefer: () => void;
  onInspect: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus({preventScroll:true});
    window.scrollTo(0,0);
  }, [position]);
  return <section className="mx-auto mt-8 max-w-[690px]">
    <div className="flex items-center justify-between gap-3 text-sm">
      <Button onClick={onExit} variant="ghost">← Today</Button>
      <span aria-live="polite">{position < total ? `Item ${position + 1} of ${total}` : "End of review"}</span>
    </div>
    <progress className="mt-2 h-1 w-full accent-ink" aria-label="Position in loaded items" max={total} value={Math.min(total,position+1)} />
    <div className="mt-6 rounded-lg border border-rule bg-paper p-5 sm:p-9">
      {item && <p className="text-sm text-ink-muted">{item.repository.fullName} · {item.kind === "pull" ? "Pull request" : "Issue"} #{item.number}</p>}
      <h1 ref={heading} tabIndex={-1} className="mt-3 text-2xl font-semibold leading-tight tracking-tight outline-none sm:text-3xl">{item?.title ?? (position < total ? "This item left the current view" : "End of this review")}</h1>
      {item ? <>
        <p className="mt-3 text-lg text-ink-soft">{item.signals.find(signal => signal.kind.startsWith("waiting_") || signal.kind === "blocked" || signal.kind === "awaiting_information")?.label ?? item.reason.message}</p>
        <details className="my-6 border-y border-rule py-4">
          <summary className="flex items-center gap-2 text-sm font-medium"><Icon name="chevronDown" size={16}/>View evidence</summary>
          {item.reasons.map(reason=><p key={reason.code} className="my-3 text-sm">{reason.message} · Threshold {reason.thresholdDays} days</p>)}
          {item.signals.map(signal=><p key={signal.kind} className="mb-2 text-sm">{signal.label}</p>)}
          <Button onClick={onInspect} aria-haspopup="dialog">Inspect details and actions</Button>
        </details>
        <div className="flex flex-wrap gap-2">
          <a className={buttonClass({variant:"primary"})} href={item.htmlUrl} target="_blank" rel="noreferrer">Open in GitHub <Icon name="arrowUpRight" size={16}/></a>
          <Button disabled={busy} onClick={onDefer}>Defer until tomorrow</Button>
          <Button disabled={busy} onClick={onDismiss} variant="ghost">Dismiss</Button>
          <Button disabled={busy} onClick={onNext} variant="ghost">Skip <Icon name="arrowRight" size={16}/></Button>
        </div>
        <p className="mt-5 text-xs text-ink-muted">Defer and dismiss only affect your list. Skipping or opening GitHub leaves this item active.</p>
      </> : <div className="mt-5 flex flex-wrap gap-3">
        {position < total && <Button onClick={onNext}>Next item</Button>}
        <Button onClick={onExit}>Return to queue</Button>
      </div>}
    </div>
  </section>;
}
