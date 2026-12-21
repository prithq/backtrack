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
