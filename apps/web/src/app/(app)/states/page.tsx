import type { Metadata } from "next";

import { MetaItem, PageHeader } from "@/components/shell/page-header";
import { ButtonLink } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { SectionHeading } from "@/components/ui/section-heading";
import { PageSkeleton } from "@/components/ui/skeleton";
import { StatePanel } from "@/components/ui/state-panel";
import { Status, Tag } from "@/components/ui/tag";
import { route } from "@/lib/navigation";

export const metadata: Metadata = { title: "Interface states" };

export default function StatesPage() {
  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: "Design review" }]}
        title="Interface states"
        description="Loading, empty, error, and success are designed surfaces, not afterthoughts. These are the exact components the application uses; the content here is illustrative."
        meta={<MetaItem>Design review · static examples</MetaItem>}
        actions={
          <ButtonLink href="/" variant="secondary">
            Open Backtrack
          </ButtonLink>
        }
      />

      <section aria-labelledby="empty-heading" className="mt-12">
        <SectionHeading
          id="empty-heading"
          title="Empty"
          description="An empty screen names the missing prerequisite and offers the one action that resolves it."
        />
        <div className="mt-5">
          <StatePanel
            title="No metric snapshot yet"
            description="Backtrack needs one completed synchronization before it can write a metric snapshot. The first snapshot usually appears within a few minutes of activating a repository."
            action={
              <>
                <ButtonLink href={route.signIn()} variant="accent">
                  Sign in
                </ButtonLink>
                <ButtonLink href="/" variant="secondary">
                  Open Backtrack
                </ButtonLink>
              </>
            }
            detail="No estimate is shown when data is missing."
          />
        </div>
      </section>

      <section aria-labelledby="loading-heading" className="mt-14">
        <SectionHeading
          id="loading-heading"
          title="Loading"
          description="Skeletons preserve the final layout. They use a quiet neutral, never a shimmering gradient."
        />
        <div className="mt-5 overflow-hidden rounded-sm border border-rule bg-paper-raised px-6 py-2 sm:px-8">
          <PageSkeleton />
        </div>
      </section>

      <div className="mt-14 grid gap-10 lg:grid-cols-2 lg:gap-14">
        <section aria-labelledby="error-heading">
          <SectionHeading
            id="error-heading"
            title="Error"
            description="Errors say what failed and keep the retry next to the message."
          />
          <div className="mt-5">
            <StatePanel
              tone="error"
              title="This view could not load"
              description="The API did not respond in time. Repository data is unchanged; this is a read failure."
              action={
                <>
                  <ButtonLink href={route.states()} variant="primary">
                    Try again
                  </ButtonLink>
                  <ButtonLink href="/" variant="ghost">
                    Back to overview
                  </ButtonLink>
                </>
              }
              detail="Reference: 8f31c2 · 504 Gateway Timeout"
            />
          </div>
        </section>

        <section aria-labelledby="success-heading">
          <SectionHeading
            id="success-heading"
            title="Success and attention"
            description="Confirmations are quiet. Attention is amber; failure is brick. Colour is never the only signal."
          />
          <div className="mt-5 space-y-4">
            <Notice tone="success" title="Synchronization completed">
              Issues, pull requests, and commits are current. The next scheduled sweep
              will pick up new activity.
            </Notice>
            <Notice tone="attention" title="A repository is paused">
              Its GitHub App installation was suspended. History is kept; new data is
              not collected.
            </Notice>
            <Notice tone="info" title="First snapshot queued">
              Health will appear after the current synchronization completes. Nothing
              else is required.
            </Notice>
            <div className="flex flex-wrap items-center gap-4 border-t border-rule pt-4">
              <Status tone="green" pulse>
                Current
              </Status>
              <Status tone="amber">Needs review</Status>
              <Status tone="rust">Sync failed</Status>
              <Status tone="neutral">Paused</Status>
              <Tag tone="green">Healthy</Tag>
              <Tag tone="amber">Strained</Tag>
              <Tag tone="neutral">No snapshot</Tag>
            </div>
          </div>
        </section>
      </div>
    </>
  );
}
