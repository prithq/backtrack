/** Browser-safe idempotency key for one user intention. */
export const newIdempotencyKey = (): string =>
  globalThis.crypto?.randomUUID?.() ??
  `action-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
