import { createHash, randomBytes } from "node:crypto";

import type { Prisma } from "@backtrack/database";

/** Installation state tokens expire quickly; GitHub redirects are immediate. */
export const INSTALLATION_STATE_TTL_MS = 10 * 60 * 1000;

/**
 * State tokens are 256 bits of CSPRNG output, URL-safe encoded. Only the
 * SHA-256 hash is persisted, so a database leak cannot be replayed.
 */
export const generateStateToken = (): string =>
  randomBytes(32).toString("base64url");

export const hashStateToken = (token: string): string =>
  createHash("sha256").update(token).digest("hex");

export interface InstallationStateRecord {
  sessionHash: string | null;
  githubUserId: bigint | null;
  installationId: bigint | null;
  id: string;
  organizationId: string;
  userId: string;
  expiresAt: Date;
}

export type ConsumeStateResult =
  | { ok: true; state: InstallationStateRecord }
  | { ok: false; reason: "not_found" | "expired" | "already_used" };

export interface InstallationStateStore {
  create(input: {
    tokenHash: string;
    organizationId: string;
    userId: string;
    expiresAt: Date;
  }): Promise<void>;
  consume(tokenHash: string, now: Date): Promise<ConsumeStateResult>;
}

/**
 * Atomically claims a state token. The conditional `updateMany` guarantees a
 * single consumer even if two callbacks race, because only one request can
 * flip `consumedAt` from null.
 */
export const consumeStateToken = async (
  prisma: Prisma.TransactionClient,
  tokenHash: string,
  now: Date
): Promise<ConsumeStateResult> => {
  const existing = await prisma.gitHubInstallationState.findUnique({
    where: { tokenHash }
  });

  if (!existing) {
    return { ok: false, reason: "not_found" };
  }

  if (existing.consumedAt !== null) {
    return { ok: false, reason: "already_used" };
  }

  if (existing.expiresAt.getTime() <= now.getTime()) {
    return { ok: false, reason: "expired" };
  }

  const claimed = await prisma.gitHubInstallationState.updateMany({
    where: { tokenHash, consumedAt: null, expiresAt: { gt: now } },
    data: { consumedAt: now }
  });

  if (claimed.count !== 1) {
    return { ok: false, reason: "already_used" };
  }

  return {
    ok: true,
    state: {
      id: existing.id,
      sessionHash: existing.sessionHash,
      githubUserId: existing.githubUserId,
      installationId: existing.installationId,
      organizationId: existing.organizationId,
      userId: existing.userId,
      expiresAt: existing.expiresAt
    }
  };
};
