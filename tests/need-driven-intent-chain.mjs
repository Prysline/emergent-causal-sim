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
// Trace actual initial Deliberation through the production Engine, not a second
// evaluation. Use a controlled provider whose distinct raw refs share an id.
E.registerDecisionOptionProvider('test.diagnosticFixture',(_st,actor)=>actor.id==='zhen'?[
  {...group('rest',20,20,0,'test.trace.main'),decisionProviderId:'test.diagnosticFixture'},
  {...group('rest',5,5,0,'test.trace.main'),decisionProviderId:'test.diagnosticFixture'},
  {...group('rest',6,6,0,'test.trace.main'),decisionProviderId:'test.diagnosticFixture'},
  {...group('rest',0,0,0,'test.trace.cutoff'),decisionProviderId:'test.diagnosticFixture'},
  {...group('rest',1,1,0,'test.trace.main'),decisionProviderId:'test.diagnosticFixture'}
]:null);
E.registerNeedDrivenIntentChainProvider('test.diagnosticFixture',(_st,_actor,options)=>{
 const refs=options.map((o,i)=>o.decisionProviderId==='test.diagnosticFixture'?i:null).filter(i=>i!==null);
 if(!refs.length)return null;
 return {rootId:'test:diagnostic',rootMotive:10,pressure:10,nodes:[
   branch('test:diagnostic',[['zeroDelta'],['unknown','unknownLeaf'],['blocked','blockedLeaf'],['loser']]),
   leaf('zeroDelta',refs[0]),n('unknown','unknown'),leaf('unknownLeaf',refs[1]),
   n('blocked','blocked'),leaf('blockedLeaf',refs[2]),leaf('loser',refs[4])
 ]};
});
function runInitialTrace(enabled){
 E.reset(20260911);
 const state=E.getState();state.agents.zhen.needs.hunger=100;
 const rows=[];
 if(enabled)E.setCandidateFeasibilityDiagnosticSink(row=>rows.push(row));
 try{E.tick();}finally{E.setCandidateFeasibilityDiagnosticSink(null);}
 return {state:JSON.stringify(state),rows};
}
const traceOff=runInitialTrace(false),traceOn=runInitialTrace(true);
assert.equal(traceOn.state,traceOff.state,'trace must preserve entire State and RNG');
const trace=traceOn.rows.find(r=>r.actor==='zhen');
assert.ok(trace,'actual initial decision must be observed');
const raw=trace.events.find(e=>e.stage==='rawCandidates').candidates;
const refs=raw.filter(x=>x.provider==='test.diagnosticFixture').map(x=>x.candidateRef);
assert.equal(refs.length,5);
const dispositions=refs.map(ref=>trace.events.find(e=>e.stage==='candidateDisposition'&&e.candidateRef===ref));
assert.equal(dispositions[0].uplift,'zeroScoreDelta');
assert.equal(dispositions[0].disposition,'admitted');
assert.equal(dispositions[1].uplift,'noUplift');
assert.equal(dispositions[2].uplift,'noUplift');
assert.equal(dispositions[3].disposition,'scoreCutoff');
assert.equal(dispositions[4].uplift,'positiveDelta');
assert.equal(dispositions[4].disposition,'groupEliminated');
assert.equal(dispositions[4].winnerRef,refs[0]);
const visits=trace.events.filter(e=>e.stage==='proofVisit'&&e.rootId==='test:diagnostic');
assert.ok(visits.some(e=>e.nodeId==='unknown'&&e.availability==='unknown'));
assert.ok(visits.some(e=>e.nodeId==='blocked'&&e.availability==='blocked'));
assert.ok(!visits.some(e=>e.nodeId==='unknownLeaf'||e.nodeId==='blockedLeaf'),'short-circuited leaves are not evaluated');
const final=trace.events.find(e=>e.stage==='finalRanking').candidates;
assert.ok(final.some(c=>c.candidateRef===refs[0]));
assert.ok(!final.some(c=>refs.slice(1).includes(c.candidateRef)));
assert.equal(final.filter(c=>c.disposition==='candidateSelected').length,1);
assert.ok(trace.events.some(e=>e.stage==='directEat'));
assert.ok(trace.events.some(e=>e.stage==='directEatEvidence'));
assert.ok(trace.events.some(e=>e.stage==='providerAdmission'&&e.id==='test.diagnosticFixture'&&e.candidateRefs.length===5));
assert.throws(()=>E.setCandidateFeasibilityDiagnosticSink({}),/diagnostic sink/);
console.log('Candidate feasibility trace: initial identity, proof, ranking and State/RNG neutrality ok');
