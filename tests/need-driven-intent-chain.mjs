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
// Explicit groups are only query-local; prove ranking after transfer,
// including a legally admitted candidate whose old local score was zero.
E.registerNeedDrivenIntentChainProvider('test.scoreBeforeCutoff',(_st,_actor,options)=>{
  if(!options.some(x=>x.decisionProviderId==='test.provider'))return null;
  return {rootId:'test:need',rootMotive:100,pressure:100,nodes:[
    branch('test:need',[['rescued','known'],['unknown','cutoff']]),
    leaf('rescued',1),n('known','satisfied',{evidenceRefs:[{key:'observed-tool'}]}),
    n('unknown','unknown'),leaf('cutoff',2)
  ]};
});
const group=(id,score,localBase,cost,rankGroup='test.provider')=>({id,score,decisionProviderId:'test.provider',
  needChainScore:{localBase,cost},needChainRankGroup:rankGroup,needChainPositiveOnly:true});
const original=[group('oldWinner',5,5,0),group('rescued',0,2,12),group('zeroWithoutProof',0,1,5,'test.other')];
const before=JSON.stringify(st);
const result=E.applyNeedDrivenIntentChains(st,a,original);
assert.equal(JSON.stringify(st),before,'derived evaluation cannot mutate State or RNG');
assert.equal(result.length,1);assert.equal(result[0].id,'rescued');
assert.equal(result[0].score,83);assert.equal(result[0].needChainScore,undefined);
assert.equal(result[0].needChainRankGroup,undefined);assert.equal(result[0].needChainPositiveOnly,undefined);
const evidence=result[0].decisionContributors.find(x=>x.kind==='needChain');
assert.equal(evidence.scoreDelta,83);assert.equal(evidence.depth,1);
assert.ok(evidence.proof.some(x=>x.id==='known'&&x.evidenceRefs[0].key==='observed-tool'));
// A group not reached by a chain keeps its local stable winner and original cutoff.
const tie=E.applyNeedDrivenIntentChains(st,a,[
  {...group('first',7,7,0),decisionProviderId:'other'},
  {...group('second',7,7,0),decisionProviderId:'other'}
]);
assert.deepEqual(tie.map(x=>x.id),['first']);
console.log('Need-driven Intent Chain: bounded generic dependencies and Food initial-score boundary ok');