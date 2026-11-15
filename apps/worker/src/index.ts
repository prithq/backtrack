import { env } from "@backtrack/config";
import { logger } from "@backtrack/logger";

async function main(): Promise<void> {
  logger.info(
    { environment: env.NODE_ENV },
    "Backtrack worker starting"
  );

  // Part 1 only establishes the worker process. No job processor exists yet, so
  // this keep-alive holds the event loop until a shutdown signal arrives. It is
  // replaced by the Redis/BullMQ worker loop when job processing is added.
  const keepAlive = setInterval(() => {}, 60_000);

  logger.info("Backtrack worker is running");

  const signal = await new Promise<NodeJS.Signals>((resolve) => {
    process.once("SIGTERM", resolve);
    process.once("SIGINT", resolve);
  });

  clearInterval(keepAlive);

  logger.info({ signal }, "Backtrack worker stopped");
}

main().catch((error: unknown) => {
  logger.error({ err: error }, "Worker startup failed");
  process.exitCode = 1;
});
