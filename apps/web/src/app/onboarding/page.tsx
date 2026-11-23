import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { CreateWorkspaceForm } from "@/components/onboarding/create-workspace-form";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { MetaItem, PageHeader } from "@/components/shell/page-header";
import { Wordmark } from "@/components/shell/wordmark";
import { listWorkspaces } from "@/lib/api/queries";
import { getSession } from "@/lib/auth";

export const metadata: Metadata = { title: "Create a workspace" };

export default async function OnboardingPage() {
  const session = await getSession();
  if (!session) redirect("/sign-in");

  const workspaces = await listWorkspaces();
  if (workspaces.length > 0) redirect(`/${workspaces[0]!.slug}`);

  return (
    <main className="min-h-dvh bg-paper">
      <div className="mx-auto flex min-h-dvh w-full max-w-[720px] flex-col px-6 pb-20">
        <header className="flex h-14 items-center justify-between border-b border-rule">
          <Wordmark />
          <SignOutButton className="text-2xs text-ink-muted hover:text-ink" />
        </header>

        <div className="pt-10">
          <PageHeader
            breadcrumbs={[{ label: "Workspace setup" }]}
            title="Create your first workspace"
            description="A workspace owns one or more GitHub App installations. Repository analysis is opt-in, but creating the workspace is the first step."
            meta={<MetaItem>{session.user.email}</MetaItem>}
          />
          <CreateWorkspaceForm />
        </div>

        <footer className="mt-auto border-t border-rule pt-4 text-2xs leading-relaxed text-ink-muted">
          Signed in as {session.user.name}. Workspaces are Better Auth organisations;
          membership and roles are enforced by the API on every request.
        </footer>
      </div>
    </main>
  );
}
