import Link from "next/link";

import { PageHeader } from "@/components/shell/page-header";
import { ButtonLink } from "@/components/ui/button";
import { StatePanel } from "@/components/ui/state-panel";

export default function WorkspaceNotFound() {
  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: "Not found" }]}
        title="Workspace not found"
        description="This address does not resolve to a workspace the signed-in account belongs to."
      />
      <div className="mt-10">
        <StatePanel
          title="Nothing to read here"
          description="The workspace may have been renamed or removed, or this account may not be a member. Backtrack does not reveal whether a workspace exists to someone outside it."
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
