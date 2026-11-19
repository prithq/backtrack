import { env } from "@backtrack/config";
import { prisma } from "@backtrack/database";
import { logger } from "@backtrack/logger";
import { checkRedisReadiness, closeProducers } from "@backtrack/queue";

import { startWorkers, type WorkerRuntime } from "./lifecycle.js";
import { registerSchedulers } from "./schedulers.js";

/**
 * Worker entry point.
 *
 * Startup order is deliberate:
 *  1. Redis readiness is checked first and the process fails fast with an
 *     actionable message, because a worker without Redis silently does nothing.
 *  2. PostgreSQL is verified with a trivial query.
 *  3. Schedulers are upserted with stable ids (idempotent), then workers start.
 *
 * Shutdown drains in-flight jobs, closes producers, then disconnects Prisma.
 */
const main = async (): Promise<void> => {
  logger.info({ environment: env.NODE_ENV }, "Backtrack worker starting");

  const redis = await checkRedisReadiness();

  if (!redis.ok) {
    logger.fatal(
      { error: redis.error },
      "Redis is unreachable; the worker cannot start. Start Redis (docker compose up -d redis) and verify REDIS_URL."
    );
    process.exitCode = 1;
    return;
  }

  logger.info("Redis connection verified");

  await prisma.$queryRaw`SELECT 1`;
  logger.info("Database connection verified");

  await registerSchedulers();

  const runtime: WorkerRuntime = startWorkers();

  let shuttingDown = false;

  const shutdown = async (signal: NodeJS.Signals): Promise<void> => {
    if (shuttingDown) {
      return;
    }

    shuttingDown = true;

    logger.info({ signal }, "Shutting down worker");

    const hardStop = setTimeout(() => {
      logger.error("Worker shutdown exceeded the grace period; exiting");
      process.exit(1);
    }, 45_000);
    hardStop.unref();

    try {
      await runtime.shutdown();
      await closeProducers();
      await prisma.$disconnect();
      clearTimeout(hardStop);
      logger.info("Worker shutdown complete");
      process.exit(0);
    } catch (error) {
      logger.error(
        { err: { message: error instanceof Error ? error.message : "unknown" } },
        "Worker shutdown failed"
      );
      process.exit(1);
    }
  };

  process.on("SIGTERM", (signal) => {
    void shutdown(signal);
  });

  process.on("SIGINT", (signal) => {
    void shutdown(signal);
  });

  logger.info("Backtrack worker is running");
};

main().catch((error: unknown) => {
  logger.error(
    { err: { message: error instanceof Error ? error.message : "unknown" } },
    "Worker startup failed"
  );
  process.exitCode = 1;
});
