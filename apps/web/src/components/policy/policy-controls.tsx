"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { api, ApiError } from "@/lib/api/client";
import type { PolicyMode, PolicyStatus } from "@/lib/api/types";
import { newIdempotencyKey } from "@/lib/idempotency";

export function PolicyControls({
  organizationId,
  repositoryId,
  canManage,
  status,
  mode
}: {
  organizationId: string;
  repositoryId: string;
  canManage: boolean;
  status: PolicyStatus;
  mode: PolicyMode | null;
}) {
  const router = useRouter();
  const [pending, setPending] = useState<"sync" | "evaluate" | null>(null);
  const [message, setMessage] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);

  const sync = async () => {
    setPending("sync");
    setMessage(null);
    try {
      const policy = await api.syncRepositoryPolicy(organizationId, repositoryId);
      setMessage({
        tone: "success",
        text:
          policy.status === "valid"
            ? "The policy file was read and validated."
            : policy.lastError ?? "The policy file was checked."
      });
      router.refresh();
    } catch (cause) {
      setMessage({
        tone: "error",
        text:
          cause instanceof ApiError
            ? cause.message
            : "The policy file could not be checked."
      });
    } finally {
      setPending(null);
    }
  };

  const evaluate = async () => {
    setPending("evaluate");
    setMessage(null);
    try {
      const result = await api.evaluateRepositoryPolicy(
        organizationId,
        repositoryId,
        newIdempotencyKey(),
        25
      );
      setMessage({
        tone: "success",
        text: `Evaluated ${result.summary.evaluated} inbox ${
          result.summary.evaluated === 1 ? "item" : "items"
        }. ${result.summary.simulated} simulated recommendation${
          result.summary.simulated === 1 ? "" : "s"
        }, 0 GitHub writes.`
      });
      router.refresh();
    } catch (cause) {
      setMessage({
        tone: "error",
        text:
          cause instanceof ApiError
            ? cause.message
            : "The shadow evaluation could not be completed."
      });
    } finally {
      setPending(null);
    }
  };

  if (!canManage) {
    return (
      <p className="max-w-[32ch] text-2xs leading-5 text-ink-muted">
        Owners and admins can refresh the policy file or run a shadow evaluation.
        You can inspect the current policy and its history.
      </p>
    );
  }

  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="secondary"
          onClick={() => void sync()}
          disabled={pending !== null}
        >
          {pending === "sync" ? "Checking…" : "Refresh from GitHub"}
        </Button>
        <Button
          variant="accent"
          onClick={() => void evaluate()}
          disabled={
            pending !== null || status !== "valid" || mode !== "shadow"
          }
          title={
            status !== "valid"
              ? "A valid policy is required before evaluation."
              : mode !== "shadow"
                ? "The policy mode is disabled."
                : undefined
          }
        >
          {pending === "evaluate" ? "Evaluating…" : "Run shadow evaluation"}
        </Button>
      </div>
      {message ? (
        <p
          role={message.tone === "error" ? "alert" : "status"}
          className={`max-w-[42ch] text-right text-2xs leading-5 ${
            message.tone === "error" ? "text-rust" : "text-ink-muted"
          }`}
        >
          {message.text}
        </p>
      ) : null}
    </div>
  );
}
