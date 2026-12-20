import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PolicyWorkspace } from "@/components/policy/policy-workspace";
import { findRepositoryByName } from "@/lib/api/queries";
import { resolveWorkspace } from "@/lib/workspace";

type Params = { workspace: string; repo: string };

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { repo } = await params;
  return { title: `${decodeURIComponent(repo)} — policy` };
}

export default async function RepositoryPolicyPage({
  params, searchParams
}: {
  params: Promise<Params>; searchParams: Promise<{offset?:string}>;
}) {
  const { workspace: slug, repo } = await params;
  const workspace = await resolveWorkspace(slug);
  const repository = await findRepositoryByName(workspace.id, repo);
  if (!repository) notFound();

  return <PolicyWorkspace repository={repository} workspace={workspace} offset={(await searchParams).offset}/>;
}
