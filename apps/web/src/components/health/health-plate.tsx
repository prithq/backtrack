import Link from "next/link";

import { Icon } from "@/components/icons";
import { ComponentBar, HealthRuler } from "@/components/health/health-ruler";
import { Tag } from "@/components/ui/tag";
import type { HealthPoint, HealthResult } from "@/lib/health";
import { route } from "@/lib/navigation";

/**
 * The signature surface of the product: a compact health summary that behaves
 * like the front page of a report. It is one bordered panel, not a card grid.
 */
export function HealthPlate({
  health,
  points,
  workspaceSlug,
  repositorySlug,
  updatedLabel
}: {
  health: HealthResult;
  points: HealthPoint[];
  workspaceSlug: string;
  repositorySlug: string;
  updatedLabel: string;
}) {
  if (health.score === null) return null;

  const first = points[0];
  const last = points[points.length - 1];
  const delta = last && first ? last.score - first.score : 0;
  const tone =
    health.score >= 60 ? "green" : health.score >= 40 ? "amber" : "rust";

  return (
    <section
      aria-labelledby="health-plate-heading"
      className="enter-late overflow-hidden rounded-md border border-rule bg-paper"
    >
      <div className="grid lg:grid-cols-[1.25fr_1fr]">
        <div className="p-5 sm:p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="health-plate-heading" className="text-xs font-semibold text-ink">
              Maintenance index
            </h2>
            <span className="text-2xs text-ink-muted">
              {points.length} {points.length === 1 ? "snapshot" : "snapshots"} · {updatedLabel}
            </span>
          </div>

          <div className="mt-4 flex flex-wrap items-end gap-x-5 gap-y-3">
            <div className="flex items-start">
              <span className="text-[52px] font-semibold leading-[0.9] tracking-[-0.04em] text-ink tabular">
                {health.score}
              </span>
              <span className="ml-2 mt-2 text-xs text-ink-muted">/ 100</span>
            </div>

            <div className="mb-1">
              <Tag tone={tone}>{health.label}</Tag>
              <p className="mt-1.5 text-2xs text-ink-muted">
                <span
                  className={`font-medium ${
                    delta > 0 ? "text-green" : delta < 0 ? "text-amber" : "text-ink-muted"
                  }`}
                >
                  {delta >= 0 ? "↑" : "↓"} {Math.abs(delta)} points
                </span>{" "}
                over this window
              </p>
            </div>
          </div>

          <div className="mt-5">
            <HealthRuler score={health.score} />
          </div>

          <p className="mt-4 max-w-[58ch] text-2xs leading-relaxed text-ink-muted">
            Derived from {health.confidence}% of the nominal weight. Missing samples are
            excluded, never estimated. Four persisted signals, fixed weights, no model.
          </p>
        </div>

        <div className="border-t border-rule p-5 sm:p-6 lg:border-l lg:border-t-0">
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="text-xs font-semibold text-ink">What goes into it</h3>
            <Link
              href={route.health(workspaceSlug, repositorySlug)}
              className="inline-flex items-center gap-1 rounded-xs text-2xs font-medium text-blue hover:underline"
            >
              Full report
              <Icon name="arrowRight" size={12} />
            </Link>
          </div>

          <div className="mt-4 space-y-3.5">
            {health.components.map((component) => (
              <ComponentBar
                key={component.key}
                label={component.label}
                score={component.score}
                weight={component.weight}
                definition={component.definition}
              />
            ))}
          </div>

          <dl className="mt-4 grid grid-cols-2 gap-4 border-t border-rule pt-3">
            <div>
              <dt className="text-2xs text-ink-muted">Weighted score</dt>
              <dd className="mt-0.5 text-xs font-medium text-ink tabular">
                {health.weighted === null ? "—" : health.weighted.toFixed(1)}
              </dd>
            </div>
            <div>
              <dt className="text-2xs text-ink-muted">State threshold</dt>
              <dd className="mt-0.5 text-xs text-ink">60–79 Steady</dd>
            </div>
          </dl>
        </div>
      </div>
    </section>
  );
}
