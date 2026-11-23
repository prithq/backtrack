import type { ReactNode } from "react";

import { Crumb, PageHeader } from "@/components/shell/page-header";
import { ButtonLink } from "@/components/ui/button";
import { SectionHeading } from "@/components/ui/section-heading";
import { StatePanel } from "@/components/ui/state-panel";

interface PlannedSurfaceProps {
  breadcrumbs: Crumb[];
  title: string;
  description: string;
  meta?: ReactNode;
  planned: { title: string; detail: string }[];
  backHref: string;
  backLabel: string;
  note?: string;
}

/**
 * Honest placeholder. It does not pretend the page works, but it does record
 * what the surface is for so the information architecture can be reviewed.
 */
export function PlannedSurface({
  breadcrumbs,
  title,
  description,
  meta,
  planned,
  backHref,
  backLabel,
  note
}: PlannedSurfaceProps) {
  return (
    <>
      <PageHeader
        breadcrumbs={breadcrumbs}
        title={title}
        description={description}
        meta={meta}
        actions={
          <ButtonLink href={backHref} variant="secondary">
            {backLabel}
          </ButtonLink>
        }
      />

      <div className="mt-10 grid gap-12 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:gap-16">
        <StatePanel
          tone="info"
          title="Designed, not connected"
          description="This surface is part of the information architecture for the next implementation pass. The layout, navigation, and tokens are settled; the data wiring is not."
          detail={note}
        />

        <section>
          <SectionHeading title="What belongs here" />
          <ul className="mt-2">
            {planned.map((item) => (
              <li key={item.title} className="flex gap-3 border-b border-rule py-3.5 last:border-b-0">
                <span className="mt-[7px] size-1.5 shrink-0 bg-blue" aria-hidden="true" />
                <div>
                  <p className="text-xs font-medium text-ink">{item.title}</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-ink-muted">{item.detail}</p>
                </div>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-2xs leading-relaxed text-ink-muted">
            No sample actions are wired here: nothing on this page writes data or changes the GitHub
            App installation.
          </p>
        </section>
      </div>
    </>
  );
}
