"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { ApiError, api } from "@/lib/api/client";
import type { ActionRecord } from "@/lib/api/types";
import { trackAction } from "@/lib/action-tracker";
import { newIdempotencyKey } from "@/lib/idempotency";

export function WorkspaceActionUndo({
  organizationId,
  action
}: {
  organizationId: string;
  action: ActionRecord;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [queued, setQueued] = useState(false);

  if (!action.undoAvailable) return null;

  return (
    <div>
      <Button
        variant="secondary"
        disabled={pending || queued}
        onClick={async () => {
          if (!window.confirm(`Queue a reversal of ${action.label} on ${action.repository.fullName} #${action.target.number}?`)) return;
          setPending(true);
          setError(null);
          try {
            const reversal = await api.undoWorkspaceAction(
              organizationId,
              action.id,
              newIdempotencyKey()
            );
            trackAction(reversal.actor.id, organizationId, reversal);
            setQueued(true);
            router.refresh();
          } catch (cause) {
            setError(cause instanceof ApiError ? cause.message : "The action could not be undone.");
          } finally {
            setPending(false);
          }
        }}
      >
        {pending ? "Queuing reversal…" : queued ? "Reversal queued" : "Undo this action"}
      </Button>
      {error ? (
        <p role="alert" className="mt-1 text-2xs text-rust">
          {error}
        </p>
      ) : null}
      <p className="mt-1 text-2xs text-ink-muted">
        Undo is a new audited action. It can fail if the external state changed.
      </p>
    </div>
  );
}
