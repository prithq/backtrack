import { redirect } from "next/navigation";

import { route } from "@/lib/navigation";

export default async function WorkspaceIndex({
  params
}: {
  params: Promise<{ workspace: string }>;
}) {
  const { workspace } = await params;
  redirect(route.inbox(workspace));
}
