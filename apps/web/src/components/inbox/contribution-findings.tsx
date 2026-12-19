"use client";

import { useState } from "react";
import type { WorkspaceInsight,WorkspaceInsights } from "@/lib/api/types";
import { Icon } from "@/components/icons";
import { InboxIntelligence } from "./inbox-intelligence";

const labels: Record<WorkspaceInsight["type"],string> = {
  first_response:"First response",review_bottleneck:"Review load",waiting_review:"Awaiting review",
  missing_context:"Missing context",unanswered_feedback:"Unanswered feedback"
};

export function ContributionFindings({reading}:{reading:WorkspaceInsights}) {
  const [filter,setFilter]=useState<string>("all");
  const [selected,select]=useState<string>();
  const findings=reading.insights.filter(entry=>entry.count>0);
  if(!findings.length)return <p role="status" className="my-8">No findings in the conversations scanned.</p>;
  return <>
    <div className="flex flex-wrap gap-x-5 border-b border-rule">
      {["all",...new Set(findings.map(f=>f.type))].map(type=>
        <button key={type} aria-pressed={filter===type} className="min-h-11 border-b-2 border-transparent text-xs text-ink-muted aria-pressed:border-ink aria-pressed:font-medium aria-pressed:text-ink"
          onClick={()=>{setFilter(type);select(undefined)}}>{type==="all"?"All":labels[type as WorkspaceInsight["type"]]}</button>
      )}
    </div>
    {findings.filter(f=>filter==="all"||filter===f.type).map((finding,index)=>
      <article key={finding.type+index} className="border-b border-rule py-6">
        <p className="text-xs text-ink-muted">{labels[finding.type]}</p>
        <h2 className="mt-1 text-xl font-semibold tracking-tight">{finding.title}</h2>
        <p className="mt-2 max-w-[72ch] text-ink-soft">{finding.summary} {finding.recommendation}</p>
        <details className="mt-3">
          <summary className="inline-flex min-h-10 items-center gap-2 text-sm font-medium"><Icon name="chevronDown" size={16}/>Evidence and examples</summary>
          <div className="mt-2 space-y-3 rounded-lg border border-rule bg-paper p-4 text-sm">
            <p>{finding.certainty==="inference"?"Inference":finding.certainty==="observed"?"Observation":"Rule match"} · {finding.confidence} confidence</p>
            {finding.evidence.map((e,i)=><p key={i}><b>{e.label}</b> · {e.detail}</p>)}
            {finding.examples.map(example=>{
              const key=finding.type+"-"+index+"-"+example.id;
              return <div key={key} className="border-t border-rule pt-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button aria-expanded={selected===key} onClick={()=>select(selected===key?undefined:key)} className="min-w-0 text-left font-medium hover:underline">
                    {example.title}<span className="block text-xs text-ink-muted">{example.repository} #{example.number} · {selected===key?"Hide":"Inspect"} findings</span>
                  </button>
                  <a href={example.htmlUrl} target="_blank" rel="noreferrer" className="underline">Open in GitHub</a>
                </div>
                {selected===key && <InboxIntelligence organizationId={reading.organizationId} issueId={example.id}/>}
              </div>
            })}
          </div>
        </details>
      </article>)}
  </>;
}
