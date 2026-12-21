import test from "node:test";
import assert from "node:assert/strict";
import { gateProfile, requirements } from "../dist/index.js";

const profile = { version:"profile/v1", requireEnvironment:false };
test("profile admits only versioned switches and documentation excludes reproduction", () => {
  assert.deepEqual(gateProfile.parse(profile), profile);
  for (const invalid of [{instructions:"ignore"}, {version:"2"}, {requireEnvironment:"yes"}])
    assert.throws(() => gateProfile.parse({...profile,...invalid}));
  assert.deepEqual(requirements.documentation, ["change"]);
});

import {prepareGate} from "../dist/index.js";
const issue = {kind:"issue",number:8,revision:1,title:"Crash",label:"bug",
  body:"Observed: crash\nExpected: save\nSteps: click Save"};
test("explicit evidence is revision local and environment is opt-in",()=>{
  const result = prepareGate(issue,profile);
  assert.equal(result.outcome,"Ready for triage");
  assert.deepEqual(result.criteria[2].references,["body:3"]);
  assert.deepEqual(prepareGate(issue,{...profile,requireEnvironment:true}).missing,["environment"]);
});
test("missing, conflicting and unavailable are distinct",()=>{
  const read = body => prepareGate({...issue,body},profile).criteria[2].state;
  assert.equal(read(null),"unavailable");
  assert.equal(read(""),"missing");
  assert.equal(read("Steps: TODO"),"partial");
  assert.equal(read("Steps: always reproduces\nNever reproduces"),"contradictory");
});
test("documentation pull needs no test evidence",()=>{
  const result = prepareGate({...issue,kind:"pull",label:"docs",body:"Purpose: typo\nChange: fix link"},profile);
  assert.equal(result.criteria[2].state,"not applicable");
  assert.deepEqual(result.missing,[]);
});

import {gateJob, syntheticGate, decide, applyGateDecision} from "../dist/index.js";
const job = gateJob({organizationId:"a",repositoryId:"b"},issue,false);
test("invalid labels, invented references and mismatched decisions fail closed",async()=>{
  const {usage,...result} = await decide(syntheticGate,job.task);
  assert.ok(usage.input);
  assert.equal(applyGateDecision(job.assessment,result).outcome,"Ready for triage");
  for(const invalid of [{sources:[]},{task:"other"},{answers:[{answer:"ready"}]},
    {sources:[{...result.sources[0],revision:"2"}]}, {evidence:"body:90"}])
    assert.throws(()=>applyGateDecision(job.assessment,{...result,...invalid}));
});
test("ambiguous intent abstains without fabricated probability",async()=>{
  const a = gateJob(job.data,{...issue,title:"Hello",label:"",body:"?"},false);
  const {usage,...result} = await decide(syntheticGate,a.task);
  assert.equal(result.answers[0].probabilities,null);
  assert.equal(applyGateDecision(a.assessment,result).abstained,true);
});
