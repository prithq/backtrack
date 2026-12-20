import { candidates, canonical, clusters, decide, heldOut, infer, offline, relationshipTask } from "../dist/index.js";

// Gold annotations are separate from the adapters. Unlisted pairs are distinct.
const gold = {
  duplicate: ["11-12","11-14","12-14"],
  related: ["16-17","11-18","12-18","13-18","14-18"],
  insufficient: ["11-15","12-15","13-15","14-15","15-18"]
};
const key = ({left,right}) => left.number+"-"+right.number;
const truth = p => Object.keys(gold).find(k=>gold[k].includes(key(p))) ?? "distinct";
const all = heldOut.flatMap((left,i)=>heldOut.slice(i+1).map(right=>({left,right})));
const relevant = outcome => ["duplicate","related"].includes(outcome);
const positive = all.filter(p=>relevant(truth(p))).length;

function score(pairs, classified=false) {
  const retrieved = pairs.filter(p=>relevant(truth(p))).length;
  const predicted = pairs.filter(p=>!classified || relevant(p.outcome));
  const hits = predicted.filter(p=>relevant(truth(p))).length;
  return { candidates:pairs.length, recallAt12:retrieved/positive, precision:predicted.length ? hits/predicted.length : null,
    falsePositiveRate:(predicted.length-hits)/(all.length-positive) };
}

export async function evaluate(encoder=offline, judge=offline) {
  let tokens=0;
  function record({input,output}) {
    if(input===undefined || output===undefined) tokens=null;
    else if(tokens!==null) tokens+=input+output;
  }
  const rows=[];
  for(const item of heldOut) {
    const result=await infer(encoder,{operation:"embed",source:String(item.number),text:canonical(item),maxOutput:0},15000,4096);
    record(result.usage);
    rows.push({item,embedding:result.embedding});
  }
  const start=performance.now();
  const pairs=candidates(rows);
  const latencyMs=performance.now()-start;
  const results=[];
  for(const p of pairs) {
    const result=await decide(judge,relationshipTask(p.left,p.right));
    record(result.usage);
    results.push({...p,id:key(p),outcome:result.answers[0].answer ?? "insufficient"});
  }
  const groups=clusters(results);
  const baseline=all.filter(p=>p.left.title===p.right.title).slice(0,12);
  return { version:"maintenance/v1", pairs:all.length, positive, baseline:score(baseline), retrieval:score(pairs),
    classified:score(results,true), latencyMs, requests:rows.length+results.length,tokens,
    duplicateAccuracy:results.filter(p=>(p.outcome==="duplicate")===(truth(p)==="duplicate")).length/results.length,
    abstention:results.filter(p=>p.outcome==="insufficient").length/results.length,
    exactClass:results.filter(p=>p.outcome===truth(p)).length/results.length,
    groups:groups.length, consistent:groups.filter(g=>g.evidence.every(id=>{
      const p=results.find(p=>p.id===id);
      return truth(p)===p.outcome;
    })).length };
}
