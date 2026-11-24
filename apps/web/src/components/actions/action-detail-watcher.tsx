"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import type { ActionRecord } from "@/lib/api/types";
import {
  actionIsTerminal,
  subscribeActions,
  trackAction
} from "@/lib/action-tracker";

/**
 * Keeps an action detail page current without its own polling loop. The shared
 * tracker owns the request cadence and stops at a terminal state.
 */
export function ActionDetailWatcher({
  organizationId,
  action
}: {
  organizationId: string;
  action: ActionRecord;
}) {
  const router = useRouter();

  useEffect(() => {
    if (actionIsTerminal(action.status)) return;

    trackAction(action.actor.id, organizationId, action);

    return subscribeActions(action.actor.id, (entries) => {
      const tracked = entries.find((entry) => entry.actionId === action.id);
      if (tracked && actionIsTerminal(tracked.status)) {
        router.refresh();
      }
    });
  }, [action, organizationId, router]);

  return null;
}
