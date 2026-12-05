import assert from 'node:assert/strict';
import {loadProductionBefore} from './helpers/production-loader.mjs';
globalThis.window=globalThis;
loadProductionBefore('src/ui/core.js');
const E=SimEngine;
const n=(id,availability,extra={})=>({id,availability,...extra});
const branch=(id,alternatives)=>n(id,'unmet',{alternatives});
const leaf=(id,candidateRef,information=false)=>n(id,information?'information':'supported',{candidateRef});
const run=nodes=>E.evaluateNeedDrivenIntentChain({rootId:'test:need',rootMotive:100,nodes});
const candidates=r=>r.candidates.map(x=>x.candidateRef);
{
 const r=run([branch('test:need',[['a'],['b'],['unknown','other'],['info','physical'],['cycle'],['block','other']]),leaf('a',0),branch('b',[['duplicate']]),leaf('duplicate',0),n('unknown','unknown'),n('block','blocked'),leaf('other',1),leaf('info',2,true),leaf('physical',3),branch('cycle',[['cycle']])]);
 assert.deepEqual(candidates(r),[0,2]);assert.equal(r.candidates[0].depth,1);assert.equal(r.candidates[0].inheritedMotive,95);
 assert.equal(r.candidates[1].quality,.75);assert.ok(r.reasons.includes('cycle'));assert.ok(r.reasons.includes('blocked'));assert.ok(r.reasons.includes('unknown'));
 assert.equal(E.needDrivenIntentCandidateScore(68,18,95),77);
 assert.equal(E.needDrivenIntentCandidateScore(110,18,95),92);
}
{
 const nodes=[branch('test:need',Array.from({length:40},(_,i)=>['leaf'+i])),...Array.from({length:40},(_,i)=>leaf('leaf'+i,i))];
 const r=run(nodes);assert.equal(r.visitedNodes,32);assert.ok(r.reasons.includes('nodeBudget'));assert.ok(r.evaluatedEdges<=64);
}
{
 const nodes=[branch('test:need',Array.from({length:65},()=>['known'])),leaf('known',0)];
 const r=run(nodes);assert.equal(r.evaluatedEdges,64);assert.ok(r.reasons.includes('edgeBudget'));assert.deepEqual(candidates(r),[0]);
}
{
 const nodes=[branch('test:need',[['d1'],['ok']]),...Array.from({length:5},(_,i)=>branch('d'+(i+1),[['d'+(i+2)]])),leaf('d6',1),leaf('ok',2)];
 const r=run(nodes);assert.ok(r.reasons.includes('depthBudget'));assert.deepEqual(candidates(r),[2]);
}
{
 const r=run([branch('test:need',[['next','support']]),leaf('next',0),n('support','satisfied',{evidenceRefs:[{key:'known-tool'}]})]);
 assert.deepEqual(candidates(r),[0]);
 assert.ok(r.candidates[0].proof.some(p=>p.id==='support'&&p.evidenceRefs[0].key==='known-tool'));
}
assert.throws(()=>run([branch('test:need',[['missing']])]),/Unresolved/);
assert.throws(()=>run([branch('test:need',[['a']]),leaf('a',0),leaf('a',1)]),/duplicate/);
E.reset(20260911);const st=E.getState(),a=st.agents.zhen;
a.needs.hunger=100;
// Synthetic admitted option, solely testing the Food adapter's score boundary;
// the separate R4B/B3 tests exercise real provider/Action adoption and return.
const option={id:'inspectContainer',decisionProviderId:'food.physicalReplenishment',sourceId:'pantryA',observedTick:st.tick,score:50,needChainScore:{localBase:68,cost:18,effect:'storageInformation',information:true},decisionContributors:[{kind:'observation',key:'containerKnowledgeUnknownOrStale',sourceId:'pantryA',observedTick:st.tick}]};
const before=JSON.stringify(st);
const [out]=E.applyNeedDrivenIntentChains(st,a,[option]);
assert.equal(JSON.stringify(st),before,'derived evaluation cannot mutate State or RNG');
assert.equal(out.needChainScore,undefined);
const c=out.decisionContributors.find(x=>x.kind==='needChain');
assert.equal(c.depth,3);assert.equal(c.quality,.75);assert.equal(c.path[0],'hunger:satisfyHunger');assert.equal(c.cost,18);
assert.ok(out.score>option.score);
assert.equal(E.applyNeedDrivenIntentChains(st,a,[option,{id:'eat',score:120}])[0].score,50,'direct relief leaves original score unchanged');
const supply={...option,id:'externalSupply',mode:'physicalIngredient',needChainScore:{localBase:68,cost:18,effect:'carriedIngredient',information:false,recipeCompatible:true}};
const assignments=a.knownObjectStorageAssignmentIds;
a.knownObjectStorageAssignmentIds=[];assert.equal(E.applyNeedDrivenIntentChains(st,a,[supply])[0].score,50,'unknown storage purpose cannot support physical acquisition uplift');a.knownObjectStorageAssignmentIds=assignments;
console.log('Need-driven Intent Chain: bounded generic dependencies and Food initial-score boundary ok');