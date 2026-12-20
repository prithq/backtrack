import { test } from "node:test";
import assert from "node:assert/strict";
import { clusters, development, candidates, canonical, vector } from "../dist/index.js";

test("complete linkage prevents a bridge and chooses the oldest open primary", () => {
  const [a,b,c] = development;
  const edge = (left,right) => ({ left,right,id:left.number+"-"+right.number,outcome:"duplicate",similarity:1 });
  const path = [edge(a,b), edge(b,c)];
  assert.deepEqual(clusters(path).map(g => g.members), [[1,2],[2,3]]);
  const clique = [...path, edge(a,c)];
  assert.deepEqual(clusters(clique), clusters(clique.toReversed()));
  assert.equal(clusters(clique).length, 1);
  assert.equal(clusters(clique)[0].primary, 1);
  assert.equal(clusters([edge({...a,state:"closed"}, b)])[0].primary, 2);
  assert.deepEqual(clusters([{...path[0], outcome:"insufficient"}]), []);
});

test("retrieval is invariant under row order and bounded for tied scores", () => {
  const rows = Array.from({length:32},(_,number)=>({ item:{...development[0],number}, embedding:vector(canonical(development[0])) }));
  assert.deepEqual(candidates(rows), candidates(rows.toReversed()));
  assert.equal(candidates(rows).length,12);
  assert.deepEqual(candidates(rows).slice(0,4).map(p=>p.right.number),[1,2,3,4]);
});

test("held-out offline comparison accounts for each bounded request", async () => {
  const {evaluate} = await import("./maintenance-evaluation.mjs");
  const report = await evaluate();
  console.log(JSON.stringify(report));
  assert.equal(report.pairs,36);
  assert.equal(report.requests,9+report.retrieval.candidates);
  assert.ok(report.requests<=21 && report.tokens>0);
  assert.ok(report.abstention>0 && report.groups>0);
  assert.equal(report.groups,report.consistent);
});

test("relationship questions preserve Jev probabilities and structured abstention offline", async t => {
  const { decide, hosted, relationshipTask } = await import("../dist/index.js");
  const task = relationshipTask(development[0], development[1]);
  const probabilities = { o0:0.7, o1:0.1, o2:0.1, o3:0.05, abstain:0.05 };
  t.mock.method(globalThis, "fetch", async () => Response.json({
    model:"jev-1.16.0", answers:{q0:{type:"choice", choice:"o0", probabilities, confidence:null}}
  }));
  const jev = await decide(hosted("jev","synthetic",{decide:"jev-1.16.0"}), task);
  assert.equal(jev.answers[0].answer,"duplicate");
  assert.deepEqual(jev.answers[0].probabilities,probabilities);
  const structured = await decide({name:"openai",models:{decide:"fixture"},
    invoke:async()=>({value:{answers:[{answer:null}]},usage:{}})},task);
  assert.equal(structured.answers[0].status,"abstained");
  assert.equal(structured.answers[0].probabilities,null);
});
