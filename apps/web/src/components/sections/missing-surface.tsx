import type { ReactNode } from "react";

import { Crumb, PageHeader } from "@/components/shell/page-header";
import { ButtonLink } from "@/components/ui/button";
import { StatePanel } from "@/components/ui/state-panel";

/**
 * In-prototype replacement for notFound(). The production implementation will
 * call notFound() so the response carries a real 404, but this keeps the design
 * review free of a framework dev-overlay artifact while the shell is on screen.
 */
export function MissingSurface({
  title,
  description,
  breadcrumbs,
  actionHref,
  actionLabel,
  detail,
  children
}: {
  title: string;
  description: string;
  breadcrumbs?: Crumb[];
  actionHref: string;
  actionLabel: string;
  detail?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <>
      <PageHeader
        breadcrumbs={breadcrumbs ?? [{ label: "Not found" }]}
        title={title}
        description={description}
      />
      <div className="mt-10">
        <StatePanel
          title="That is not part of this prototype"
          description="The shell and navigation are real. This address does not resolve to a sample workspace or repository."
          action={
            <ButtonLink href={actionHref} variant="accent">
              {actionLabel}
            </ButtonLink>
          }
          detail={detail}
        />
      </div>
      {children}
    </>
  );
}
