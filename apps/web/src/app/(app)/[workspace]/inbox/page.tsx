import type { Metadata } from "next";

import { InboxClient } from "@/components/inbox/inbox-client";
import { getSession } from "@/lib/auth";
import { getInbox } from "@/lib/api/queries";
import { route } from "@/lib/navigation";
import { resolveWorkspace } from "@/lib/workspace";

type Params = { workspace: string };
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const first = (value: string | string[] | undefined): string | undefined =>
  Array.isArray(value) ? value[0] : value;

const allowed = <T extends string>(
  value: string | undefined,
  values: readonly T[]
): T | undefined =>
  value && (values as readonly string[]).includes(value) ? (value as T) : undefined;

export async function generateMetadata({
  params
}: {
  params: Promise<Params>;
}): Promise<Metadata> {
  const { workspace } = await params;
  return {
    title: "Inbox",
    alternates: { canonical: route.inbox(workspace) }
  };
}

export default async function InboxPage({
  params,
  searchParams
}: {
  params: Promise<Params>;
  searchParams: SearchParams;
}) {
  const { workspace: slug } = await params;
  const raw = await searchParams;
  const workspace = await resolveWorkspace(slug);
  const session = await getSession();

  const query = {
    state: allowed(first(raw.state), ["active", "deferred", "dismissed"] as const) ?? "active",
    kind: allowed(first(raw.kind), ["issue", "pull"] as const),
    severity: allowed(first(raw.severity), ["now", "soon", "watch"] as const),
    repositoryId: first(raw.repositoryId),
    view: first(raw.view),
    cursor: first(raw.cursor),
    limit: 30
  };

  const inbox = await getInbox(workspace.id, query);

  return (
    <InboxClient
      workspace={workspace}
      userId={session?.user.id ?? null}
      organizationId={workspace.id}
      initial={inbox}
      initialItemId={first(raw.item) ?? null}
      filters={{
        state: query.state,
        kind: query.kind,
        severity: query.severity,
        repositoryId: query.repositoryId
      }}
    />
  );
}
