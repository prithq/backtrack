import Link from "next/link";

import { PageHeader } from "@/components/shell/page-header";
import { ButtonLink } from "@/components/ui/button";
import { StatePanel } from "@/components/ui/state-panel";

export default function WorkspaceNotFound() {
  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: "Not found" }]}
        title="Page not found"
        description="This page is unavailable to the signed-in account."
      />
      <div className="mt-10">
        <StatePanel
          title="Check the link and your account"
          description="The workspace, repository or action may be unavailable, or you may need to switch accounts."
          action={
            <>
              <ButtonLink href="/" variant="accent">
                Back to workspace
              </ButtonLink>
              <Link
                href="/states"
                className="inline-flex h-9 items-center rounded-sm px-3 text-xs text-ink-soft hover:text-ink"
              >
                Interface states
              </Link>
            </>
          }
        />
      </div>
    </>
  );
}
