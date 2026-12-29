import { AccountArt } from "@/components/shell/account-art";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { CreateWorkspaceForm } from "@/components/onboarding/create-workspace-form";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { MetaItem, PageHeader } from "@/components/shell/page-header";
import { BrandMark } from "@/components/shell/wordmark";
import { listWorkspaces } from "@/lib/api/queries";
import { getSession } from "@/lib/auth";

export const metadata: Metadata = { title: "Create a workspace" };

export default async function OnboardingPage() {
  const session = await getSession();
  if (!session) redirect("/sign-in");

  const workspaces = await listWorkspaces();

  return (
    <main className="min-h-dvh bg-paper-sunk">
      <div className="mx-auto flex min-h-dvh w-full max-w-[620px] flex-col px-6 pb-20">
        <header className="sticky top-0 z-30 flex h-16 bg-paper-sunk items-center justify-between border-b border-rule">
          <BrandMark href="/" withName />
          <SignOutButton className="text-2xs text-ink-muted hover:text-ink" />
        </header>

        <div className="my-8 rounded-lg border border-rule bg-paper">
          <AccountArt />
          <div className="px-5 pb-6 sm:px-8">
            <PageHeader
              breadcrumbs={[{ label: "Workspace setup" }]}
              title={workspaces.length ? "Create a workspace" : "Create your first workspace"}
              description="Give your projects a shared home. Next, connect GitHub and choose which repositories to sync."
              meta={<MetaItem>{session.user.email}</MetaItem>}
            />
            <CreateWorkspaceForm />
          </div>
        </div>

        <footer className="mt-auto border-t border-rule pt-4 text-2xs leading-relaxed text-ink-muted">
          Signed in as {session.user.name}.
        </footer>
      </div>
    </main>
  );
}
