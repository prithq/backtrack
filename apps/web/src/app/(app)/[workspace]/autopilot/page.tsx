import Link from "next/link";
import { PageHeader } from "@/components/shell/page-header";
import { listRepositories } from "@/lib/api/queries";
import { route } from "@/lib/navigation";
import { resolveWorkspace } from "@/lib/workspace";

export const metadata = { title: "Autopilot" };

export default async function Autopilot({ params }: { params: Promise<{ workspace: string }> }) {
  const workspace = await resolveWorkspace((await params).workspace);
  const projects = await listRepositories(workspace.id);
  return <>
    <PageHeader title="Autopilot" breadcrumbs={[]} description="Inspect project policies and shadow evaluations. Simulations never change GitHub." />
    <div className="mt-6 divide-y divide-rule rounded-lg border border-rule bg-paper">
      {projects.map(project => <Link key={project.id} className="block p-5 hover:bg-paper-sunk" href={route.repoPolicy(workspace.slug, project.name)}>{project.fullName}</Link>)}
      {!projects.length && <Link className="block p-5 underline" href={route.settings(workspace.slug)}>Connect a project to inspect its policy</Link>}
    </div>
  </>;
}
