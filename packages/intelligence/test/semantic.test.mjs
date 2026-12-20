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
