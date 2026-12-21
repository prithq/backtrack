import test from "node:test";
import assert from "node:assert/strict";
import { gateJob, applyGateDecision, syntheticGate, decide } from "../dist/index.js";

const scope = {organizationId:"review",repositoryId:"sample"};
const facts = "Observed: 500\nExpected: 200\n";
const ready = "Ready for triage";
const clarify = "Needs clarification";
const judge = "Needs maintainer judgment";
const source = {kind:"issue",number:42,label:"bug",revision:1,title:"Export fails"};
async function both(body,expected,extra={}) {
  const job = gateJob(scope,{...source,body,...extra},false);
  const { usage,...decision } = await decide(syntheticGate,job.task);
  assert.ok(usage.input);
  assert.equal(job.assessment.outcome,expected,body);
  assert.equal(applyGateDecision(job.assessment,decision).outcome,expected,body);
  return job;
}
test("F1 equivalent titles and procedure wording preserve both outcomes",async()=>{
  for (const title of ["Export doesn't work on Windows","Export does not work on Windows","EXPORT FAILS!",
    "hey, export's busted","The export operation fails on a Windows workstation when attempting a download."])
    for(const step of ["Click Export","click EXPORT!","Please click Export to download the entire file."])
      await both(facts+"Steps: "+step,ready,{title});
  await both(facts,clarify);
  await both(facts+"Always reproduces\nNever reproduces",judge);
});

test("F4 normalized logical lines preserve raw identity and revision fences",async()=>{
  const lines=["## Observed","","500","Expected:","200","","## Steps","", "Click Export","then Save"];
  const keys=new Set();
  for(const sep of ["\n","\r\n","\r","mixed"]){
    const body=lines.map((line,i)=>line+(sep==="mixed"?["\n","\r\n","\r"][i%3]:sep)).join("");
    const job=await both(body,ready);
    assert.deepEqual(job.assessment.criteria.map(c=>c.references),[["body:3"],["body:5"],["body:9"]]);
    keys.add(job.data.dedupeKey);
    assert.notEqual(job.data.dedupeKey,gateJob(scope,{...source,body,revision:2},false).data.dedupeKey);
    await both((facts+"Steps: GET /index").replaceAll("\n",sep==="mixed"?"\r":sep),ready);
  }
  assert.equal(keys.size,4);
});

test("F2 frequency and unsupported successes are not reproduction procedures",async()=>{
 for(const text of ["Never reproduces","Always reproduces","Sometimes reproduces","I reproduced it successfully","Steps: reproduced","Steps: 100% reproducible","Steps: reproduction succeeded","Steps: couldn't reproduce","Steps: Always reproduces on Windows\nNever reproduces on Mac"]){
   const j=await both(facts+text,clarify);
   assert.ok(j.assessment.missing.includes("steps"));
 }
 await both(facts,clarify);
 await both(null,"Insufficient evidence");
});
test("F2 concise procedures, intermittence and scoped conflicts",async()=>{
 for(const step of ["GET /index","click Save","Reload","npm test","1. Press Enter","open Settings"])
   await both(facts+"Steps: "+step+"\nSometimes reproduces",ready);
 await both(facts+"Steps: click Save\nAlways reproduces on Windows\nNever reproduces on Mac",ready);
 await both(facts+"Steps: click Save\nAlways reproduces on Windows\nNever reproduces on Windows",judge);
});
