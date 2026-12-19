import { PolicyWorkspace } from "@/components/policy/policy-workspace";
import { ButtonLink } from "@/components/ui/button";
import { PageHeader } from "@/components/shell/page-header";
import { listRepositories } from "@/lib/api/queries";
import { route } from "@/lib/navigation";
import { resolveWorkspace } from "@/lib/workspace";

export const metadata = { title: "Autopilot" };

export default async function Autopilot({ params,searchParams }: { params: Promise<{ workspace: string }>;searchParams:Promise<{project?:string;offset?:string}> }) {
  const workspace = await resolveWorkspace((await params).workspace);
  const projects = await listRepositories(workspace.id);
  const {project,offset}=await searchParams;
  const repository=project ? projects.find(repo=>repo.id===project) : projects.find(repo=>repo.isActive) ?? projects[0];
  if (!repository) return <>
    <PageHeader title="Autopilot" breadcrumbs={[]} description={projects.length?"The selected project is unavailable.":"Connect a project to inspect its maintenance policy."}/>
    <ButtonLink className="mt-5" href={projects.length?route.autopilot(workspace.slug):route.settings(workspace.slug)}>{projects.length?"Choose a project":"Open Settings"}</ButtonLink>
  </>;
  return <PolicyWorkspace key={repository.id} workspace={workspace} projects={projects} repository={repository} offset={offset}/>;
}
