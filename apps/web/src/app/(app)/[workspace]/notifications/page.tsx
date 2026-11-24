import type { Metadata } from "next";

import { NotificationPageClient } from "@/components/notifications/notification-page-client";
import { MetaItem, PageHeader } from "@/components/shell/page-header";
import { getSession } from "@/lib/auth";
import { route } from "@/lib/navigation";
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
      <PageHeader
        breadcrumbs={[
          { label: workspace.name, href: route.workspace(workspace.slug) },
          { label: "Notifications" }
        ]}
        title="Notifications"
        description="Action completions, GitHub activity you opt into, and high-severity maintenance attention. Read state and unread counts come from the backend."
        meta={
          <>
            <MetaItem>{workspace.name}</MetaItem>
            <MetaItem>In-app only</MetaItem>
          </>
        }
      />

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
