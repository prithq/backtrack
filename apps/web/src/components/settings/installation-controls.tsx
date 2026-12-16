"use client";

import { useState } from "react";

import { Icon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { ApiError, api } from "@/lib/api/client";

export function ConnectInstallationButton({ organizationId, installationId }: { organizationId: string; installationId?: string }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <div>
      <Button
        variant="accent"
        onClick={async () => {
          setPending(true);
          setError(null);
          try {
            const result = await api.startInstallation(organizationId, installationId);
            window.location.assign(result.installUrl);
          } catch (cause) {
            setError(
              cause instanceof ApiError
                ? cause.message
                : "The GitHub App installation could not be started."
            );
            setPending(false);
          }
        }}
        disabled={pending}
      >
        <Icon name="repositories" size={15} />
        {pending ? "Opening GitHub…" : installationId ? "Verify with GitHub" : "Install GitHub App"}
      </Button>
      {error ? (
        <p role="alert" className="mt-2 text-2xs text-rust">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function ReconcileInstallationButton({
  organizationId,
  installationId
}: {
  organizationId: string;
  installationId: string;
}) {
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  return (
    <div>
      <button
        type="button"
        disabled={pending}
        onClick={async () => {
          setPending(true);
          setMessage(null);
          setError(null);
          try {
            const result = await api.reconcileInstallation(organizationId, installationId);
            setMessage(
              `Reconciled: ${result.added} added, ${result.updated} updated, ${result.deactivated} no longer available.`
            );
            window.location.reload();
          } catch (cause) {
            setError(
              cause instanceof ApiError
                ? cause.message
                : "Repository metadata could not be reconciled with GitHub."
            );
            setPending(false);
          }
        }}
        className="inline-flex h-7 items-center gap-1 rounded-sm border border-rule bg-paper px-2 text-2xs text-ink-soft hover:border-rule-strong hover:bg-paper-sunk disabled:opacity-50"
      >
        <Icon name="sync" size={12} />
        {pending ? "Reconciling…" : "Reconcile"}
      </button>
      {message ? <p className="mt-1 text-2xs text-green-deep">{message}</p> : null}
      {error ? (
        <p role="alert" className="mt-1 text-2xs text-rust">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function DisconnectInstallationButton({
  organizationId,
  installationId,
  accountLogin
}: {
  organizationId: string;
  installationId: string;
  accountLogin: string;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <div>
      <button
        type="button"
        disabled={pending}
        onClick={async () => {
          const confirmed = window.confirm(
            `Disconnect ${accountLogin}? Repositories stop synchronizing, but stored history is kept and can be restored by reinstalling.`
          );
          if (!confirmed) return;

          setPending(true);
          setError(null);
          try {
            await api.disconnectInstallation(organizationId, installationId);
            window.location.reload();
          } catch (cause) {
            setError(
              cause instanceof ApiError
                ? cause.message
                : "The installation could not be disconnected."
            );
            setPending(false);
          }
        }}
        className="text-2xs font-medium text-rust hover:underline disabled:opacity-50"
      >
        {pending ? "Disconnecting…" : "Disconnect"}
      </button>
      {error ? (
        <p role="alert" className="mt-1 text-2xs text-rust">
          {error}
        </p>
      ) : null}
    </div>
  );
}
