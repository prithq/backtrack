export const replyLabels: Record<string, string> = {
  acknowledge: "Acknowledge and explain next step",
  information: "Request missing information",
  reproduction: "Request reproduction steps",
  behavior: "Clarify proposed behavior",
  testing: "Ask about testing",
  related: "Compare related work",
  "follow-up": "Follow up"
};
export const sections: Record<string, string> = {
  review: "Awaiting review",
  waiting: "Waiting for an owner",
  clarify: "Clarification",
  investigate: "Conflicting statements",
  related: "Related work",
  acknowledge: "Acknowledgment"
};
const states: Record<string, string> = {
  disabled: "AI is off. Your maintenance queue is still available.",
  unavailable: "Offline generation is unavailable with this provider configuration.",
  consent: "Workspace consent is missing. Generation is unavailable.",
  empty: "No eligible sample evidence here.",
  idle: "No current result yet.",
  pending: "Queued. Refresh to check progress.",
  running: "Generating. Refresh to check progress.",
  complete: "Current at last check.",
  stale: "Evidence changed. Previous output is hidden.",
  budget: "Daily budget exhausted. Check after UTC rollover.",
  configuration: "Generation stopped before execution. Check the configuration.",
  invalid: "Output failed evidence validation. Nothing was published.",
  abstained: "There isn’t enough supporting evidence for this request.",
  cancelled: "Generation cancelled.",
  uncertain: "Execution could not be confirmed. No automatic retry.",
  timeout: "Generation timed out. No automatic retry.",
  input: "Evidence exceeds the configured limit."
};
export function writingStatus(state: string) {
  return states[state] ?? "Generation failed. No automatic retry.";
}

export type LocalEdit = { identity: string; text: string };

export function draftView(
  edit: LocalEdit | undefined,
  generation: LocalEdit | undefined,
  verified: boolean
) {
  const changed = !!edit && edit.identity !== generation?.identity;
  const text = changed ? undefined : (edit ?? generation)?.text;
  return { changed, text, canCopy: verified && !!text?.trim() };
}
