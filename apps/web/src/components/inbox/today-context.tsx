import { Communication } from "@/components/inbox/communication";
import { Gate } from "@/components/inbox/gate";
import { Relationships } from "@/components/inbox/relationships";
import Link from "next/link";
import { getWorkspaceInsights } from "@/lib/api/queries";
import type { WorkspaceHealth, Workspace } from "@/lib/api/types";
import { route } from "@/lib/navigation";

export async function TodayContext({workspace,health}:{workspace:Workspace;health:WorkspaceHealth|null}){
  const insights=await getWorkspaceInsights(workspace.id).catch(()=>null);
  const recommendation=insights?.insights.find(entry=>entry.count>0);
  return <>
    <Link href={route.repositories(workspace.slug)} className="flex justify-between text-lg font-semibold">Project health <span aria-hidden="true">›</span></Link>
    <p className="mb-2 text-xs text-ink-muted">Latest index out of 100</p>
    {!health && <p className="text-sm">Health is unavailable.</p>}
    {health?.repositories.slice(0,4).map(({repository,score,status})=>
      <Link key={repository.id} href={route.health(workspace.slug,repository.name)} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 rounded-sm py-2.5 text-sm hover:underline">
        <span>{repository.name}</span>
        <span className="shrink-0 text-right">{status!=="ready" && <span className="text-xs text-ink-muted">{status} </span>}{score??"—"}</span>
        {score !== null && <span aria-hidden="true" className="score-strip col-span-2">
          <span className="block h-full bg-[#346de0]" style={{width: score + "%"}} />
        </span>}
      </Link>)}
    <div className="my-5 border-y border-rule py-5">
      <h2 className="font-semibold">Maintenance guidance</h2>
      <Communication key={workspace.id} workspace={workspace.id} slug={workspace.slug}/>
      {health?.repositories.slice(0,4).map(({repository})=><Gate mode="today" key={"gate"+repository.id} workspace={workspace.id} repository={repository.id} name={repository.name} slug={workspace.slug}/>)}
      {health?.repositories.slice(0,4).map(({repository})=><Relationships compact key={repository.id} workspace={workspace.id} repository={repository.id} name={repository.name} slug={workspace.slug}/>)}
      {recommendation ? <><p className="mt-2 text-sm">{recommendation.title}</p><p className="my-2 text-sm text-ink-muted">{recommendation.recommendation}</p>
      <Link href={route.insights(workspace.slug)} className="text-xs font-medium underline">Inspect evidence</Link></> :
        <p className="my-2 text-sm text-ink-muted">{insights?"No recommendations in this scan.":"Recommendations are unavailable."}</p>}
      <Link href={route.autopilot(workspace.slug)} className="mt-3 block text-xs font-medium underline">Inspect shadow evaluations</Link>
    </div>
  </>;
}
