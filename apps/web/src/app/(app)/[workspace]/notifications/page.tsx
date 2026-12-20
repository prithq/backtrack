import type { Metadata } from "next";

import { NotificationPageClient } from "@/components/notifications/notification-page-client";
import { ActivityTabs } from "@/components/shell/activity-tabs";
import { PageHeader } from "@/components/shell/page-header";
import { getSession } from "@/lib/auth";

import { resolveWorkspace } from "@/lib/workspace";

type Params = { workspace: string };

export const metadata: Metadata = { title: "Notifications" };

export default async function NotificationsPage({
  params
}: {
  params: Promise<Params>;
}) {
  const { workspace: slug } = await params;
  const workspace = await resolveWorkspace(slug);
  const session = await getSession();

  return (
    <>
      <PageHeader breadcrumbs={[]} title="Activity" description="Your in-app updates for this workspace."/>
      <ActivityTabs slug={slug}/>

      {session ? (
        <NotificationPageClient
          userId={session.user.id}
          organizationId={workspace.id}
          workspaceSlug={workspace.slug}
        />
      ) : null}
    </>
  );
}
