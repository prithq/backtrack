import { Redis } from "ioredis";

import { env } from "@backtrack/config";

/**
 * Redis connection factory.
 *
 * Every BullMQ primitive needs its own connection (workers and queue events
 * issue blocking commands and duplicate internally), so this returns a fresh
 * client per call rather than sharing a singleton.
 *
 * `maxRetriesPerRequest: null` is required by BullMQ for blocking clients.
 */
export const createRedisConnection = (purpose: string): Redis =>
  new Redis(env.REDIS_URL, {
    // BullMQ requires blocking connections to retry forever.
    maxRetriesPerRequest: null,
    enableReadyCheck: true,
    // Named so `CLIENT LIST` shows which process owns a connection.
    connectionName: `backtrack:${purpose}`,
    // Bounded reconnect backoff keeps a dead Redis from spinning hot.
    retryStrategy: (times) => Math.min(times * 200, 5_000)
  });

export interface RedisReadinessResult {
  ok: boolean;
  error?: string;
}

/**
 * Fails fast with an actionable message instead of letting the worker hang on
 * a Redis that is not there. The API deliberately never calls this: accepted
 * webhooks live in PostgreSQL and must survive a Redis outage.
 */
export const checkRedisReadiness = async (
  timeoutMs = 5_000
): Promise<RedisReadinessResult> => {
  const connection = createRedisConnection("readiness");

  // ioredis emits `error` repeatedly while reconnecting. Without a listener it
  // floods stderr with unhandled events; we surface a single clear result
  // instead.
  let lastErrorMessage: string | null = null;
  connection.on("error", (error: Error) => {
    lastErrorMessage = error.message;
  });

  try {
    const pong = await Promise.race([
      connection.ping(),
      new Promise<never>((_resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error(`Redis ping timed out after ${timeoutMs}ms`)),
          timeoutMs
        );
        // Do not keep the process alive just for this timer.
        timer.unref();
      })
    ]);

    if (pong !== "PONG") {
      return { ok: false, error: `Unexpected Redis ping response: ${pong}` };
    }

    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error:
        lastErrorMessage ??
        (error instanceof Error ? error.message : "Unknown Redis error")
    };
  } finally {
    connection.disconnect();
  }
};

/** BullMQ connection options derived from the same validated REDIS_URL. */
export const bullConnection = (): { url: string } => ({ url: env.REDIS_URL });
