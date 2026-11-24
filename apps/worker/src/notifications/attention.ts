import { randomUUID } from "node:crypto";

import type {
  AttentionItemDto,
  AttentionTransitionEvent
} from "@backtrack/shared";

/**
 * Attention transition planning.
 *
 * Attention is recomputed from current rows. This pure function compares that
 * reading with persisted state and emits an event only when an item becomes
 * high severity ("now") or a previously-notified high-severity item clears.
 * Repeated scans over an unchanged item produce no event.
 */

export type StoredAttentionSeverity = "NOW" | "SOON" | "WATCH";
export type StoredAttentionSubjectKind = "ISSUE" | "PULL_REQUEST";

export interface StoredAttentionState {
  id: string;
  subjectKind: StoredAttentionSubjectKind;
  subjectId: string;
  number: number | null;
  title: string | null;
  htmlUrl: string | null;
  severity: StoredAttentionSeverity;
  reasonCode: string;
  active: boolean;
  lastBecameNowAt: Date | null;
  notifiedAt: Date | null;
  resolvedAt: Date | null;
  firstDetectedAt: Date;
  lastDetectedAt: Date;
}

export interface AttentionStateUpsert {
  id: string;
  subjectKind: StoredAttentionSubjectKind;
  subjectId: string;
  issueId: string | null;
  number: number;
  title: string;
  htmlUrl: string;
  severity: StoredAttentionSeverity;
  reasonCode: string;
  active: boolean;
  firstDetectedAt: Date;
  lastDetectedAt: Date;
  lastBecameNowAt: Date | null;
  notifiedAt: Date | null;
  resolvedAt: Date | null;
}

export interface AttentionTransitionPlan {
  upserts: AttentionStateUpsert[];
  events: AttentionTransitionEvent[];
}

const severityToDb = (severity: AttentionItemDto["severity"]): StoredAttentionSeverity =>
  severity === "now" ? "NOW" : severity === "soon" ? "SOON" : "WATCH";

export const attentionStateKey = (
  kind: StoredAttentionSubjectKind,
  subjectId: string
): string => `${kind}:${subjectId}`;

const itemKey = (item: AttentionItemDto): string =>
  attentionStateKey(item.kind === "pull" ? "PULL_REQUEST" : "ISSUE", item.id);

interface TransitionSnapshot {
  stateId: string;
  subjectKind: "issue" | "pull";
  number: number;
  title: string;
  htmlUrl: string;
  severity: AttentionItemDto["severity"];
  reasonCode: string;
  reasonMessage: string;
}

const buildEvent = (
  input: {
    organizationId: string;
    repository: { id: string; name: string; fullName: string };
    now: Date;
  },
  snapshot: TransitionSnapshot,
  transition: "became_now" | "resolved"
): AttentionTransitionEvent => ({
  kind: "attention.transition",
  organizationId: input.organizationId,
  repositoryId: input.repository.id,
  stateId: snapshot.stateId,
  subjectKind: snapshot.subjectKind,
  transition,
  transitionKey: String(input.now.getTime()),
  severity: snapshot.severity,
  reasonCode: snapshot.reasonCode,
  reasonMessage: snapshot.reasonMessage.slice(0, 500),
  number: snapshot.number,
  title: snapshot.title.slice(0, 500),
  htmlUrl: snapshot.htmlUrl,
  repositoryName: input.repository.name,
  repositoryFullName: input.repository.fullName
});

export const planAttentionTransitions = (input: {
  organizationId: string;
  repository: { id: string; name: string; fullName: string };
  items: AttentionItemDto[];
  existing: StoredAttentionState[];
  now: Date;
}): AttentionTransitionPlan => {
  const { now } = input;
  const existingByKey = new Map(
    input.existing.map((state) => [
      attentionStateKey(state.subjectKind, state.subjectId),
      state
    ])
  );
  const seen = new Set<string>();
  const upserts: AttentionStateUpsert[] = [];
  const events: AttentionTransitionEvent[] = [];

  for (const item of input.items) {
    const key = itemKey(item);
    seen.add(key);
    const state = existingByKey.get(key) ?? null;
    const stateId = state?.id ?? randomUUID();
    const severity = severityToDb(item.severity);
    const wasHigh =
      state?.active === true &&
      state.severity === "NOW" &&
      state.notifiedAt !== null;
    const becomingNow = item.severity === "now" && !wasHigh;

    // Persist only states that matter for transition detection: an existing
    // tracked item, or one that is becoming high severity now. Soon/watch items
    // with no history are recomputed on every scan and need no row.
    if (!state && !becomingNow) {
      continue;
    }

    upserts.push({
      id: stateId,
      subjectKind: item.kind === "pull" ? "PULL_REQUEST" : "ISSUE",
      subjectId: item.id,
      issueId: item.kind === "issue" ? item.id : null,
      number: item.number,
      title: item.title.slice(0, 500),
      htmlUrl: item.htmlUrl,
      severity,
      reasonCode: item.reason.code,
      active: true,
      firstDetectedAt: state?.firstDetectedAt ?? now,
      lastDetectedAt: now,
      lastBecameNowAt: becomingNow ? now : (state?.lastBecameNowAt ?? null),
      notifiedAt: becomingNow ? now : (state?.notifiedAt ?? null),
      resolvedAt: null
    });

    if (becomingNow) {
      events.push(
        buildEvent(
          input,
          {
            stateId,
            subjectKind: item.kind,
            number: item.number,
            title: item.title,
            htmlUrl: item.htmlUrl,
            severity: item.severity,
            reasonCode: item.reason.code,
            reasonMessage: item.reason.message
          },
          "became_now"
        )
      );
    }
  }

  // Items no longer present: resolve any state that was notified.
  for (const state of input.existing) {
    const key = attentionStateKey(state.subjectKind, state.subjectId);
    if (seen.has(key)) continue;

    const shouldResolve = state.active && state.notifiedAt !== null;
    if (!state.active && !shouldResolve) continue;

    upserts.push({
      id: state.id,
      subjectKind: state.subjectKind,
      subjectId: state.subjectId,
      issueId: state.subjectKind === "ISSUE" ? state.subjectId : null,
      number: state.number ?? 0,
      title: state.title ?? "Attention item",
      htmlUrl: state.htmlUrl ?? "",
      severity: state.severity,
      reasonCode: state.reasonCode,
      active: false,
      firstDetectedAt: state.firstDetectedAt,
      lastDetectedAt: now,
      lastBecameNowAt: state.lastBecameNowAt,
      notifiedAt: state.notifiedAt,
      resolvedAt: now
    });

    if (shouldResolve) {
      events.push(
        buildEvent(
          input,
          {
            stateId: state.id,
            subjectKind:
              state.subjectKind === "PULL_REQUEST" ? "pull" : "issue",
            number: state.number ?? 0,
            title: state.title ?? "Attention item",
            htmlUrl: state.htmlUrl ?? "",
            severity:
              state.severity === "NOW"
                ? "now"
                : state.severity === "SOON"
                  ? "soon"
                  : "watch",
            reasonCode: state.reasonCode,
            reasonMessage: "Attention item resolved"
          },
          "resolved"
        )
      );
    }
  }

  return { upserts, events };
};
