import { Gate } from "@/components/inbox/gate";
import { Relationships } from "@/components/inbox/relationships";
import { PageHeader } from "@/components/shell/page-header";
import { ContributionFindings } from "@/components/inbox/contribution-findings";
import { ButtonLink } from "@/components/ui/button";
import { getWorkspaceInsights, listRepositories } from "@/lib/api/queries";
import { route } from "@/lib/navigation";
import { resolveWorkspace } from "@/lib/workspace";

export const metadata = { title: "Contributions" };

export default async function ContributionsPage({params,searchParams}:{
  params: Promise<{workspace:string}>;
  searchParams: Promise<{project?:string}>;
}) {
  const workspace=await resolveWorkspace((await params).workspace);
  const {project}=await searchParams;
  const repositories=await listRepositories(workspace.id);
  const selected=repositories.find(repo=>repo.id===project);
  const reading=await getWorkspaceInsights(workspace.id,selected?.id);
  return <>
    <PageHeader title="Contributions" breadcrumbs={[]} description="Where a response, clarification or review could help."
      actions={<ButtonLink href={route.contributors(workspace.slug)}>Contributor activity</ButtonLink>}/>
    <form action={route.insights(workspace.slug)} className="mt-6 flex items-center gap-2">
      <select key={selected?.id} aria-label="Project" className="field min-w-0 max-w-xs" name="project" defaultValue={selected?.id}>
        <option value="">All projects</option>
        {repositories.map(repo=><option key={repo.id} value={repo.id}>{repo.fullName}</option>)}
      </select>
      <button className="shrink-0 min-h-10 rounded-sm border border-rule bg-paper px-4 text-sm">Apply</button>
    </form>
    {selected ? <Gate key={"gate"+selected.id} workspace={workspace.id} repository={selected.id} name={selected.name} slug={workspace.slug}/> : null}
    {selected ? <Relationships key={selected.id} workspace={workspace.id} repository={selected.id} name={selected.name} slug={workspace.slug}/> :
      repositories.length > 0 && <p className="mt-3 text-sm text-ink-muted">Choose a project to inspect readiness and related contributions.</p>}
    <p className="my-4 text-sm text-ink-muted">{reading.scanned.truncated?"Partial scan":"Scanned"} · {reading.scanned.openIssues} open issues and {reading.scanned.openPullRequests} open pull requests</p>
    {repositories.length ? <ContributionFindings key={selected?.id} reading={reading}/> : <ButtonLink href={route.settings(workspace.slug)}>Connect a project</ButtonLink>}
    {reading.limitations.length>0 && <details className="mt-6 text-sm text-ink-muted"><summary>About this scan ↓</summary>{reading.limitations.map(note=><p key={note} className="mt-2">{note}</p>)}</details>}
  </>;
}
