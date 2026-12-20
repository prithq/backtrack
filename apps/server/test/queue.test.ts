import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { Queue, Worker } from "bullmq";

import { assertIntegrationPrerequisites } from "./helpers.js";

import {
  buildJobId,
  createRedisConnection,
  JOB_NAMES,
  JOB_QUEUE,
  parseJobPayload,
  processWebhookDeliveryPayloadSchema,
  QUEUE_NAMES,
  SCHEDULER_IDS
} from "@backtrack/queue";

/**
 * Queue contract tests.
 *
 * These exercise the shared queue package against a real Redis where one is
 * available, because producer idempotency and Job Scheduler behaviour are Redis
 * semantics that a mock would not prove. When `TEST_REDIS_URL` is not set the
 * Redis-backed cases skip explicitly and are reported as skipped.
 */

const REDIS_URL =
  process.env.TEST_REDIS_URL?.trim() ??
  process.env.REDIS_URL?.trim() ??
  "redis://127.0.0.1:6379";

const canReachRedis = async (): Promise<boolean> => {
  const connection = createRedisConnection("test-readiness");
  connection.on("error", () => {
    // Expected when Redis is absent; the ping below reports the result.
  });

  try {
    const result = await Promise.race([
      connection.ping(),
      new Promise<string>((resolve) => {
        const timer = setTimeout(() => resolve("timeout"), 1_500);
        timer.unref();
      })
    ]);

    return result === "PONG";
  } catch {
    return false;
  } finally {
    connection.disconnect();
  }
};

describe("queue payload contracts", () => {
  it("parses a valid webhook delivery payload", () => {
    const payload = parseJobPayload(JOB_NAMES.processWebhookDelivery, {
      webhookDeliveryId: "abc123"
    });

    assert.equal(payload.webhookDeliveryId, "abc123");
  });

  it("rejects a payload with missing identifiers", () => {
    assert.throws(() =>
      parseJobPayload(JOB_NAMES.processWebhookDelivery, { wrong: true })
    );
  });

  it("rejects a metrics payload with an invalid date", () => {
    assert.throws(() =>
      parseJobPayload(JOB_NAMES.calculateRepositoryMetrics, {
        repositoryId: "r1",
        snapshotDate: "30-06-2026"
      })
    );
  });

  it("accepts a metrics payload and defaults the window", () => {
    const payload = parseJobPayload(JOB_NAMES.calculateRepositoryMetrics, {
      repositoryId: "r1",
      snapshotDate: "2026-06-30"
    });

    assert.equal(payload.window, "30d");
  });

  it("maps every job to exactly one queue", () => {
    const queues = new Set(Object.values(JOB_QUEUE));

    assert.deepEqual(
      queues,
      new Set([
        QUEUE_NAMES.githubWebhooks,
        QUEUE_NAMES.githubSync,
        QUEUE_NAMES.repositoryMetrics,
        QUEUE_NAMES.analysis,
        QUEUE_NAMES.notifications
      ])
    );
  });

  it("parses notification and attention scan payloads", () => {
    assert.deepEqual(
      parseJobPayload(JOB_NAMES.processNotificationEvent, {
        outboxEventId: "outbox_1"
      }),
      { outboxEventId: "outbox_1" }
    );

    assert.deepEqual(parseJobPayload(JOB_NAMES.scanAttention, {}), {});
    assert.deepEqual(
      parseJobPayload(JOB_NAMES.scanAttention, { repositoryId: "repo_1" }),
      { repositoryId: "repo_1" }
    );
  });

  it("builds job ids BullMQ accepts", () => {
    // BullMQ rejects `:` in custom ids; this is the regression guard.
    const id = buildJobId("webhook", "ckxyz123");

    assert.equal(id, "webhook-ckxyz123");
    assert.match(id, /^[A-Za-z0-9_-]+$/);

    // Hostile input must still produce an acceptable id.
    const hostile = buildJobId("webhook", "../../etc/passwd:1");
    assert.match(hostile, /^[A-Za-z0-9_-]+$/);
    assert.equal(hostile.includes("/"), false);
    assert.equal(hostile.includes(":"), false);
  });

  it("exposes stable scheduler ids", () => {
    // Stability matters: a changed id would create a duplicate schedule on
    // the next deploy instead of updating the existing one.
    assert.equal(SCHEDULER_IDS.outboxDispatch, "outbox-dispatch");
    assert.equal(SCHEDULER_IDS.repositoryReconcile, "repository-reconcile");
    assert.equal(SCHEDULER_IDS.metricsDaily, "metrics-daily");
    assert.equal(SCHEDULER_IDS.payloadRetention, "payload-retention");
  });

  it("strips unknown fields from a payload", () => {
    const parsed = processWebhookDeliveryPayloadSchema.parse({
      webhookDeliveryId: "abc",
      injected: "ignored"
    });

    assert.equal("injected" in parsed, false);
  });
});

describe("queue redis integration", () => {
  let reachable = false;
  let queue: Queue;

  before(async () => {
    // In required-integration mode an unreachable Redis must fail the run, not
    // turn every Redis case into a skip. In normal mode the cases below skip.
    await assertIntegrationPrerequisites({ requireRedis: true });

    reachable = await canReachRedis();

    if (reachable) {
      queue = new Queue("backtrack-test-queue", {
        connection: { url: REDIS_URL }
      });
    }
  });

  after(async () => {
    if (!queue) {
      return;
    }

    await queue.obliterate({ force: true });
    await queue.close();
    // Explicitly drop the connection: a lingering ioredis socket would keep the
    // test process alive after the last assertion.
    queue.disconnect();
  });

  it("deduplicates jobs with the same stable id", async (t) => {
    if (!reachable) {
      t.skip("Redis not reachable at TEST_REDIS_URL");
      return;
    }

    const jobId = buildJobId("webhook", "dedupe-target");

    const first = await queue.add(
      JOB_NAMES.processWebhookDelivery,
      { webhookDeliveryId: "dedupe-target" },
      { jobId }
    );
    const second = await queue.add(
      JOB_NAMES.processWebhookDelivery,
      { webhookDeliveryId: "dedupe-target" },
      { jobId }
    );

    assert.equal(first.id, second.id);

    const waiting = await queue.getJobCountByTypes("waiting", "delayed");
    assert.equal(waiting, 1, "a duplicate submission must not create a second job");
  });

  it("upserts a scheduler without duplicating it", async (t) => {
    if (!reachable) {
      t.skip("Redis not reachable at TEST_REDIS_URL");
      return;
    }

    await queue.upsertJobScheduler(
      SCHEDULER_IDS.outboxDispatch,
      { every: 60_000 },
      { name: JOB_NAMES.dispatchOutbox, data: {} }
    );

    await queue.upsertJobScheduler(
      SCHEDULER_IDS.outboxDispatch,
      { every: 60_000 },
      { name: JOB_NAMES.dispatchOutbox, data: {} }
    );

    const schedulers = await queue.getJobSchedulers();
    const matching = schedulers.filter(
      (scheduler) => scheduler.key === SCHEDULER_IDS.outboxDispatch
    );

    assert.equal(matching.length, 1, "restart must not duplicate the schedule");

    await queue.removeJobScheduler(SCHEDULER_IDS.outboxDispatch);
  });

  it("runs a worker that processes an enqueued job", async (t) => {
    if (!reachable) {
      t.skip("Redis not reachable at TEST_REDIS_URL");
      return;
    }

    const workerQueue = new Queue("backtrack-test-worker", {
      connection: { url: REDIS_URL }
    });

    const received: string[] = [];

    const worker = new Worker(
      "backtrack-test-worker",
      async (job) => {
        const payload = parseJobPayload(JOB_NAMES.processWebhookDelivery, job.data);
        received.push(payload.webhookDeliveryId);
      },
      { connection: createRedisConnection("test-worker") }
    );

    const completed = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("job did not complete")), 10_000);
      timer.unref();

      worker.on("completed", () => {
        clearTimeout(timer);
        resolve();
      });
    });

    await workerQueue.add(JOB_NAMES.processWebhookDelivery, {
      webhookDeliveryId: "worker-target"
    });

    await completed;

    assert.deepEqual(received, ["worker-target"]);

    // `close` waits for in-flight work; `disconnect` releases the socket so the
    // process can exit even if BullMQ left a blocking connection open.
    await worker.close();
    await workerQueue.obliterate({ force: true });
    await workerQueue.close();
    await worker.disconnect();
  });
});
