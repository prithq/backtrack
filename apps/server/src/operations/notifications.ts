import { Prisma, prisma } from "@backtrack/database";
import { OUTBOX_EVENT_TYPES } from "@backtrack/github";

const eventsForOrganization = async (organizationId: string) => {
  const [direct, completion] = await Promise.all([
    prisma.outboxEvent.findMany({
      where: {
        organizationId,
        eventType: OUTBOX_EVENT_TYPES.emitNotification
      },
      select: {
        id: true,
        status: true,
        payload: true,
        processingError: true,
        failedAt: true,
        lastError: true,
        createdAt: true
      }
    }),
    prisma.outboxEvent.findMany({
      where: {
        eventType: OUTBOX_EVENT_TYPES.emitNotification,
        payload: { path: ["kind"], equals: "action.completed" }
      },
      select: {
        id: true,
        status: true,
        payload: true,
        processingError: true,
        failedAt: true,
        lastError: true,
        createdAt: true
      }
    })
  ]);

  const actionIds = completion.flatMap((event) => {
    const payload = event.payload as Record<string, unknown>;
    return typeof payload.actionId === "string" ? [payload.actionId] : [];
  });
  const actions = await prisma.maintenanceAction.findMany({
    where: { organizationId, id: { in: actionIds } },
    select: { id: true }
  });
  const owned = new Set(actions.map((action) => action.id));

  return [
    ...direct,
    ...completion.filter((event) => {
      const payload = event.payload as Record<string, unknown>;
      return typeof payload.actionId === "string" && owned.has(payload.actionId);
    })
  ];
};

export const notificationEventsForOrganization = eventsForOrganization;

export const notificationEventBelongsToOrganization = async (
  client: Prisma.TransactionClient,
  organizationId: string,
  event: { payload: unknown; organizationId?: string | null }
): Promise<boolean> => {
  if (event.organizationId !== undefined && event.organizationId !== null) {
    return event.organizationId === organizationId;
  }
  const payload = event.payload as Record<string, unknown>;
  if (payload.organizationId === organizationId) return true;
  if (payload.kind !== "action.completed" || typeof payload.actionId !== "string") {
    return false;
  }
  const action = await client.maintenanceAction.findFirst({
    where: { id: payload.actionId, organizationId },
    select: { id: true }
  });
  return action !== null;
};
