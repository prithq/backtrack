"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api/client";
import { repositoryPath } from "@/lib/api/paths";
import { route } from "@/lib/navigation";

type Report = { number:number; title:string; body:string; state:string; kind:string; created:string; label:string; revision:number };
type Pair = { id:string; left:Report; right:Report; outcome:string; similarity:number; analyzed:string|null; feedback?:string };
type Group = { id:string; theme:string; representative:Report; members:number[]; primary?:number; evidence:string[] };
type Budget = { requests:number; tokens:number; requestLimit:number; tokenLimit:number;
  embeddingAvailable:boolean; decisionAvailable:boolean };
type Reading = { state:string; updated?:string; total?:number; covered:number; decisions:boolean; needsDecision:boolean; canReview:boolean;
  retryEmbedding:boolean; retryDecision:boolean; needsEmbedding:boolean; embeddingPending:boolean; decisionPending:boolean; budget?:Budget;
  pairs?:Pair[]; groups?:Group[] };
type Props = { workspace:string; repository:string; slug:string; name:string; compact?:boolean };
const labels:Record<string,string> = { duplicate:"Potential duplicate", related:"Related but distinct",
  similarity:"Similar wording or meaning", distinct:"Distinct", insufficient:"Insufficient evidence" };
const messages:Record<string,string> = {
  cancelled:"Analysis was cancelled. Only completed comparisons are shown.",
  disabled:"AI is off. Relationship analysis is disabled.",
  unavailable:"Repository processing is unavailable. Only offline sample projects are eligible.",
  embeddings:"Embeddings unavailable. Enable an embedding capability before comparing reports.",
  idle:"Analyze sample reports to look for repeated issues and related requests.",

  partial:"Partial results. Some contributions haven’t been analyzed.",
  stale:"Outdated results were excluded. Review the current source revisions.",
  failed:"Some analysis failed. Completed results remain available.",
  budget:"Some work was refused by the daily budget. Those requests can be resubmitted after UTC rollover."
};
const actions:Record<string,string> = { confirm:"Confirmed", reject:"Rejected", dismiss:"Dismissed" };

function Source({report:r}:{report:Report}) {
  return <div className="min-w-0">
    <p className="text-xs text-ink-muted">{r.kind === "pull" ? "Pull request" : "Issue"} #{r.number} · {r.state} · {r.label}</p>
    <h4 className="my-1 font-medium">{r.title}</h4>
    <p className="text-ink-soft">{r.body}</p>
    <p className="mt-2 text-xs text-ink-muted">Opened {r.created} · Revision {r.revision}</p>
    <a className="inline-flex min-h-10 items-center text-xs font-medium underline" target="_blank" rel="noopener noreferrer"
      href={`https://github.com/fixture-org/fixture-repo/${r.kind === "pull" ? "pull" : "issues"}/${r.number}`}>
      Open #{r.number} on GitHub ↗</a>
  </div>;
}

export function Relationships({ workspace,repository,slug,name,compact }:Props) {
  const path = repositoryPath(workspace,repository)+"/relationships";
  const [data,setData] = useState<Reading>();
  const [progress,setProgress] = useState("");
  const [error,setError] = useState("");
  const busy = !!progress;
  const status = useRef<HTMLParagraphElement>(null);
  useEffect(()=>{
    const controller = new AbortController();
    apiFetch<Reading>(path,{signal:controller.signal}).then(value=>{
      if(!controller.signal.aborted) setData(value);
    }).catch(()=>{ if(!controller.signal.aborted) setError("Couldn’t load comparisons."); });
    return ()=>controller.abort();
  },[path]);

  async function update(action = "refresh",id?:string) {
    if(busy) return;
    const checking = action === "budget";
    const reading = checking || action === "refresh";
    setProgress(checking ? "Checking budget…" : reading ? "Refreshing comparisons…" :
      id ? "Saving review…" : action === "analyze" ? "Requesting sample analysis…" : "Requesting classification…");
    setError("");
    try {
      const next = await apiFetch<Reading>(checking ? path+"?budget=1" : path,
        reading ? {} : {method:"POST",body:{action,id}});
      setData(next);
      if(!id && !checking) status.current?.focus();
    } catch {
      setError(checking ? "Couldn’t check the budget. Try again." :
        reading ? "Couldn’t refresh comparisons." : id ? "Couldn’t confirm the review. Refresh to check what was saved." :
        action === "analyze" ? "Couldn’t confirm sample analysis. Refresh to check progress." :
        "Couldn’t confirm classification. Refresh to check progress.");
    } finally { setProgress(""); }
  }

  const budget = data?.budget;
  const pending = data?.embeddingPending && data.decisionPending ? "Analyzing samples and classifying pairs."
    : data?.embeddingPending ? "Analyzing samples." : data?.decisionPending ? "Classifying pairs." : "";
  const pairs = data?.pairs ?? [];
  const actionable = pairs.filter(p=>!p.feedback && ["related","duplicate","similarity"].includes(p.outcome));
  if(compact) {
    if(!actionable.length) return null;
    const count = actionable.filter(p=>p.outcome==="duplicate").length;
    return <Link className="my-3 block text-sm font-medium underline [overflow-wrap:anywhere]"
      href={route.insights(slug)+"?project="+encodeURIComponent(repository)+"#relationships"}>
      {name} · Review {count ? count+" potential duplicate "+(count===1?"pair":"pairs") : actionable.length+" related pairs"} (sample)</Link>;
  }
  return <section id="relationships" aria-label="Related contributions" className="my-6 scroll-mt-20 min-w-0 border-y border-rule py-5 text-sm [overflow-wrap:anywhere]">
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h2 className="text-lg font-semibold">Related contributions</h2>
      {data?.total && <span className="text-xs text-ink-muted">{data.covered} of {data.total} samples · {name}</span>}
    </div>
    <p role="status" ref={status} tabIndex={-1} className="mt-1 text-ink-muted">
      {busy ? progress : !data ? error ? "" : "Loading comparisons…" : data.state === "pending" ? "" : messages[data.state] ??
      (pairs.length ? "Similarity alone doesn’t establish a duplicate." : "No related contributions found in this sample.")}</p>
    {pending && <p className="text-ink-muted" role="status">{pending} Refresh to check progress.</p>}
    {error && <p role="alert">{error}</p>}
    {data?.total && <>
      <p className="mt-2 text-xs text-ink-muted">{data.updated && <>Last indexed {new Date(data.updated).toLocaleString()} · </>}Offline examples only. GitHub links use sample addresses. Reviews stay in Backtrack.</p>
      {!data.decisions && <p className="mt-2">Classification unavailable. Only similarity is shown.</p>}
      {(data.retryEmbedding || data.retryDecision) && <p className="mt-2">
        Some work was blocked before processing. {data.canReview ? "Retry to request it again." : "An administrator can retry it."}
      </p>}
      <div className="my-3 flex flex-wrap gap-2">
        {data.canReview && data.needsEmbedding &&
          <Button variant="primary" disabled={busy || data.embeddingPending || !(budget?.embeddingAvailable ?? data.state !== "budget")}
            onClick={()=>update("analyze")}>{data.retryEmbedding ? "Retry sample analysis" : "Analyze sample"}</Button>}
        {data.canReview && data.needsDecision &&
          <Button variant="primary" disabled={busy || data.decisionPending || !(budget?.decisionAvailable ?? data.state !== "budget")}
            onClick={()=>update("classify")}>{data.retryDecision ? "Retry classification" : "Classify pairs"}</Button>}
        <Button aria-disabled={busy} onClick={()=>update("budget")}>Check budget</Button>
        <Button aria-disabled={busy} onClick={()=>update()}>Refresh</Button>
      </div>
      {budget && !error && <p role="status" className="mb-3 text-xs text-ink-muted">
        Today (UTC) · {budget.requests} of {budget.requestLimit} requests · {budget.tokens} of {budget.tokenLimit} tokens charged or reserved.
        {" "}Budget for one more sample: {budget.embeddingAvailable ? "available" : "insufficient"}.
        {data.decisions && <> Budget for one more pair: {budget.decisionAvailable ? "available" : "insufficient"}.</>}
        {" "}The worker checks again before processing.
      </p>}
      {data.groups?.map(group=><details key={group.id} className="border-t border-rule py-2">
        <summary className="cursor-pointer py-2 font-medium"><Icon name="chevronDown" size={14} className="mr-2 inline"/>{group.theme} · {group.members.length} · {group.representative.title}</summary>
        <p className="my-2 text-ink-soft">Every pair in this group has the same assessment.
          {group.primary && " Suggested primary #"+group.primary+" is the oldest open issue."}</p>
        {pairs.filter(p=>group.evidence.includes(p.id)).map(p=><button key={p.id} className="mr-4 min-h-10 underline"
          onClick={()=>{
            const target=document.getElementById(p.id) as HTMLDetailsElement;
            target.open=true;
            target.querySelector("summary")?.focus();
            target.scrollIntoView({block:"center"});
          }}>Compare #{p.left.number} and #{p.right.number}</button>)}
      </details>)}
      {pairs.length>0 && <h3 className="mb-2 mt-5 font-semibold">Pair evidence · {pairs.length}</h3>}
      {pairs.map(p=><details key={p.id} id={p.id} className="border-t border-rule">
        <summary className="cursor-pointer py-3"><Icon name="chevronDown" size={14} className="mr-2 inline"/>#{p.left.number} &amp; #{p.right.number} · {labels[p.outcome]}
          {p.feedback && <span className="text-ink-muted"> · {actions[p.feedback]}</span>}</summary>
        <div className="mb-3 rounded-lg bg-paper-sunk p-4">
          <div className="grid min-w-0 gap-4 md:grid-cols-2"><Source report={p.left}/><Source report={p.right}/></div>
          <p className="my-2 text-xs text-ink-muted">Cosine similarity {p.similarity.toFixed(3)} · {p.analyzed ?
            "Assessed "+new Date(p.analyzed).toLocaleString() : "Unclassified"}</p>
          <div className="flex flex-wrap items-center gap-2">
            {data.canReview && ["confirm","reject","dismiss"].map(action=><Button key={action} size="sm"
              aria-disabled={busy} aria-pressed={p.feedback===action} onClick={()=>update(action,p.id)}>
              {action[0].toUpperCase()+action.slice(1)}</Button>)}
            <span role="status">{p.feedback && actions[p.feedback]}</span>
          </div>
        </div>
      </details>)}
    </>}
    {error && !data?.total && <Button onClick={()=>update()}>Try again</Button>}
  </section>;
}
