"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { Notice } from "@/components/ui/notice";
import { Skeleton } from "@/components/ui/skeleton";
import { Tag } from "@/components/ui/tag";
import { api, ApiError } from "@/lib/api/client";
import type {
  NotificationCategory,
  NotificationPreference
} from "@/lib/api/types";
import {
  notificationCategoryDescription,
  notificationCategoryLabel
} from "@/lib/notifications";

const CATEGORY_ORDER: NotificationCategory[] = [
  "action_completion",
  "github_activity",
  "maintenance_attention"
];

type PreferenceMap = Record<NotificationCategory, NotificationPreference>;

/**
 * Per-workspace notification preferences.
 *
 * The displayed value is `desired` when the user has toggled and the request is
 * in flight, otherwise the last persisted server value. Rapid toggles are
 * serialized per category: the loop always sends the latest desired value and
 * only adopts a response that still matches it. A failed save falls back to the
 * persisted state instead of faking success.
 */
export function NotificationPreferences({
  organizationId
}: {
  organizationId: string;
}) {
  const [preferences, setPreferences] = useState<PreferenceMap | null>(null);
  const [desired, setDesired] = useState<Partial<Record<NotificationCategory, boolean>>>(
    {}
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<Set<NotificationCategory>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const desiredRef = useRef<Partial<Record<NotificationCategory, boolean>>>({});
  const inflightRef = useRef<Set<NotificationCategory>>(new Set());

  useEffect(() => {
    let cancelled = false;

    void api
      .getNotificationPreferences(organizationId)
      .then((result) => {
        if (cancelled) return;
        const map = {} as PreferenceMap;
        for (const category of CATEGORY_ORDER) {
          const entry = result.categories.find(
            (item) => item.category === category
          );
          map[category] =
            entry ??
            ({
              category,
              enabled: true,
              isDefault: true,
              updatedAt: null
            } satisfies NotificationPreference);
        }
        setPreferences(map);
      })
      .catch((loadError: unknown) => {
        if (!cancelled) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "Notification preferences could not be loaded"
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [organizationId]);

  const setSavingFor = (category: NotificationCategory, value: boolean) => {
    setSaving((current) => {
      const next = new Set(current);
      if (value) next.add(category);
      else next.delete(category);
      return next;
    });
  };

  const flush = async (category: NotificationCategory): Promise<void> => {
    if (inflightRef.current.has(category)) return;

    const target = desiredRef.current[category];
    if (target === undefined) return;

    inflightRef.current.add(category);
    setSavingFor(category, true);
    setError(null);
    setSaved(false);

    try {
      const updated = await api.updateNotificationPreference(organizationId, {
        category,
        enabled: target
      });

      // Adopt the server row only if it still represents the latest intent.
      if (desiredRef.current[category] === target) {
        setPreferences((current) =>
          current ? { ...current, [category]: updated } : current
        );
        setSaved(true);
        delete desiredRef.current[category];
        setDesired({ ...desiredRef.current });
      }
    } catch (saveError) {
      // A failed request cannot be treated as saved. Drop this attempt and fall
      // back to the last persisted value.
      if (desiredRef.current[category] === target) {
        delete desiredRef.current[category];
        setDesired({ ...desiredRef.current });
      }

      setError(
        saveError instanceof ApiError
          ? saveError.message
          : "The preference could not be saved"
      );
    } finally {
      inflightRef.current.delete(category);
      setSavingFor(category, false);

      // A rapid second toggle may have arrived while this request was running.
      if (desiredRef.current[category] !== undefined) {
        void flush(category);
      }
    }
  };

  const toggle = (category: NotificationCategory, current: boolean) => {
    const next = !current;
    desiredRef.current[category] = next;
    setDesired({ ...desiredRef.current });
    setSaved(false);
    void flush(category);
  };

  const entries = useMemo(
    () =>
      preferences
        ? CATEGORY_ORDER.map((category) => {
            const preference = preferences[category];
            return {
              category,
              preference,
              enabled: desired[category] ?? preference.enabled
            };
          })
        : [],
    [preferences, desired]
  );

  if (loading) {
    return (
      <div className="divide-y divide-rule border-y border-rule" aria-busy="true">
        {[0, 1, 2].map((index) => (
          <div key={index} className="py-4">
            <Skeleton className="h-3 w-40" />
            <Skeleton className="mt-2 h-2.5 w-3/5" />
          </div>
        ))}
      </div>
    );
  }

  if (!preferences) {
    return (
      <div className="mt-4">
        <Notice tone="attention" title="Preferences are unavailable">
          {error ?? "The backend did not return notification preferences."}
        </Notice>
      </div>
    );
  }

  return (
    <div>
      {error ? (
        <div className="mb-4">
          <Notice tone="attention" title="Preference not saved">
            {error}
          </Notice>
        </div>
      ) : null}

      <ul className="divide-y divide-rule border-y border-rule">
        {entries.map(({ category, preference, enabled }) => {
          const isSaving = saving.has(category);
          return (
            <li
              key={category}
              className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0 max-w-[62ch]">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-xs font-semibold text-ink">
                    {notificationCategoryLabel[category]}
                  </p>
                  <Tag tone={preference.isDefault ? "neutral" : "blue"}>
                    {preference.isDefault ? "Default" : "Custom"}
                  </Tag>
                  {isSaving ? (
                    <span className="text-2xs text-ink-muted">Saving…</span>
                  ) : null}
                </div>
                <p className="mt-1 text-2xs leading-5 text-ink-muted">
                  {notificationCategoryDescription[category]}
                </p>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={enabled}
                aria-label={`${notificationCategoryLabel[category]} notifications`}
                onClick={() => toggle(category, enabled)}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${
                  enabled
                    ? "border-blue bg-blue"
                    : "border-rule-strong bg-paper-inset"
                }`}
              >
                <span
                  className={`inline-block size-4 rounded-full bg-paper shadow-sm transition-transform ${
                    enabled ? "translate-x-[22px]" : "translate-x-1"
                  }`}
                  aria-hidden="true"
                />
              </button>
            </li>
          );
        })}
      </ul>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-2xs text-ink-muted">
          Defaults: action completions on, GitHub activity opt-in, attention on
          for owners and admins.
        </p>
        {saved && !error ? (
          <p role="status" className="text-2xs font-medium text-green">
            Preferences saved
          </p>
        ) : null}
      </div>
    </div>
  );
}
