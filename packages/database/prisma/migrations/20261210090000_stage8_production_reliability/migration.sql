-- Stage 8: additive action fencing and durable processing-failure metadata.
ALTER TABLE "maintenance_action"
ADD COLUMN "executionToken" TEXT,
ADD COLUMN "recoveryCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "recoveredByUserId" TEXT,
ADD COLUMN "recoveredAt" TIMESTAMP(3);

ALTER TABLE "outbox_event"
ADD COLUMN "processingError" TEXT,
ADD COLUMN "failedAt" TIMESTAMP(3),
ADD COLUMN "recoveredByUserId" TEXT,
ADD COLUMN "recoveredAt" TIMESTAMP(3),
ADD COLUMN "organizationId" TEXT;

CREATE INDEX "maintenance_action_organizationId_status_updatedAt_idx"
ON "maintenance_action"("organizationId", "status", "updatedAt");

CREATE INDEX "outbox_event_status_updatedAt_idx"
ON "outbox_event"("status", "updatedAt");

CREATE INDEX "outbox_event_organizationId_eventType_status_idx"
ON "outbox_event"("organizationId", "eventType", "status");
