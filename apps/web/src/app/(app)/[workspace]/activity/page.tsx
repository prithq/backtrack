import { PageHeader } from "@/components/shell/page-header";
import { ActivityTabs } from "@/components/shell/activity-tabs";
import { ButtonLink } from "@/components/ui/button";
import { Pagination } from "@/components/data/pagination";
import { listActivity,listRepositories } from "@/lib/api/queries";
import type { ActivityItem } from "@/lib/api/types";
import { route } from "@/lib/navigation";
import { formatDateTime } from "@/lib/dates";
import { resolveWorkspace } from "@/lib/workspace";

const labels:Record<ActivityItem["kind"],string>={
  issue_opened:"opened an issue",issue_closed:"closed an issue",pull_request_opened:"opened a pull request",
  pull_request_merged:"merged a pull request",comment:"commented",review:"submitted a review"
};
export const metadata={title:"GitHub activity"};

export default async function GitHubActivity({params,searchParams}:{
  params:Promise<{workspace:string}>;searchParams:Promise<{project?:string;offset?:string}>
}){
  const {workspace:slug}=await params;
  const workspace=await resolveWorkspace(slug);
  const query=await searchParams;
  const repositories=await listRepositories(workspace.id);
  const repo=repositories.find(row=>row.id===query.project)??repositories.find(row=>row.isActive)??repositories[0];
  const offset=Math.max(0,parseInt(query.offset??"0",10)||0);
  const page=repo?await listActivity(workspace.id,repo.id,{limit:25,offset}):null;
  return <>
    <PageHeader title="Activity" breadcrumbs={[]} description="Synchronized events for one project at a time."/>
    <ActivityTabs slug={slug}/>
    {repo&&page?<><form className="my-6 flex gap-2" action={route.activity(slug)}>
      <select name="project" className="field min-w-0 max-w-xs" aria-label="Project" key={repo.id} defaultValue={repo.id}>
        {repositories.map(row=><option key={row.id} value={row.id}>{row.fullName}</option>)}
      </select>
      <button className="shrink-0 rounded-sm border border-rule bg-paper px-4 text-sm">Show events</button>
    </form>
    {!repo.isActive && <p className="text-sm text-amber">Sync paused. Showing recorded history.</p>}
    {!page.items.length && <p>No events recorded on this page.</p>}
    <ol className="divide-y divide-rule">{page.items.map((event,i)=>
      <li key={event.subject.id+i} className="flex flex-wrap items-center justify-between gap-3 py-4">
        <div className="min-w-0">
          <p className="font-medium">{event.actorLogin??"Someone"} {labels[event.kind]} {event.subject.number && "#"+event.subject.number}</p>
          {event.subject.url ? <a href={event.subject.url} target="_blank" rel="noreferrer" className="text-sm text-ink-soft underline">{event.subject.title||"View on GitHub"}</a>:event.subject.title}
        </div>
        <time className="text-xs text-ink-muted" dateTime={event.occurredAt}>{formatDateTime(event.occurredAt)}</time>
      </li>)}</ol>
      <Pagination basePath={route.activity(slug)} params={{project:repo.id}} limit={page.limit} total={page.total} offset={page.offset}/>
    </>:<ButtonLink className="mt-5" href={route.settings(slug)}>Connect a project</ButtonLink>}
  </>;
}
