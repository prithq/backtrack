import type { ReactNode } from "react";

import { resolveWorkspace } from "@/lib/workspace";

export default async function WorkspaceLayout({
  children,
  params
}: {
  children: ReactNode;
  params: Promise<{ workspace: string }>;
}) {
  const { workspace } = await params;
  await resolveWorkspace(workspace);

  return children;
}
