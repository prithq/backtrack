import { operations, type ChangeAI, type Operation, type Selection } from "@backtrack/shared";

type Keys = ChangeAI["keys"];

// Revoke is an explicit slot operation. Only discard replacement secrets
// when a selection stops using them or the user changes operating mode.
export function keysAfterSelection(keys: Keys, slot: Operation, selection?: Selection): Keys {
  const next = { ...keys };
  const replacement = next[slot];
  if (replacement && (selection?.credential !== slot || selection.provider !== replacement.provider))
    delete next[slot];
  return next;
}

export function pendingRevocations(keys: Keys): Keys {
  const pending: Keys = {};
  for (const slot of operations) if (keys[slot] === null) pending[slot] = null;
  return pending;
}
