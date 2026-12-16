// Opt-in 2A diagnostic. Controlled Action binding is not autonomous adoption.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const MAIN='782162d83cae7766f0c4f355bdb4a7be8b2a74be';
const TREE='0ec2652bfd6e2e45fcb868be9a61efd1dca26de6';
const MATCHED_HEAD='9895dc3a51c2e84ddde53d7b3e561250be1bfe0c';
const CASES=[
  ['intact',20261121,16655474909],['intact',20261126,16655354564],
  ['intact',20260911,16656625063],['no-initial-food',20261121,16656003455],
  ['no-initial-food',20261126,16656625013],['no-initial-food',20260911,16655433911],
  ['cat-witness',20261121,16655438325]
];
const args=Object.fromEntries(process.argv.slice(2).map(s=>{
  const m=/^--(repo|reference|case|seed|fixtures)=(.+)$/.exec(s);
  assert.ok(m,'Unknown argument '+s);return [m[1],m[2]];
}));
const repo=resolve(args.repo),dir=resolve(args.reference),seed=Number(args.seed),mode=args.case;
const entry=CASES.find(c=>c[0]===mode&&c[1]===seed);
assert.ok(entry,'Unrecognized matched case');
const git=(...xs)=>execFileSync('git',['-C',repo,...xs],{encoding:'utf8',env:{...process.env,GIT_OPTIONAL_LOCKS:'0',GIT_TERMINAL_PROMPT:'0'}}).trim();
assert.equal(git('rev-parse','HEAD'),MAIN);
assert.equal(git('rev-parse','HEAD^{tree}'),TREE);
assert.equal(git('status','--porcelain','--untracked-files=no'),'');
const read=p=>JSON.parse(fs.readFileSync(resolve(dir,p),'utf8'));
const original=read('report.json'),off=read('head-trace-off/report.json');
for(const x of [original,off]){
  assert.equal(x.sha,MATCHED_HEAD);assert.equal(x.mode,mode);assert.equal(x.seed,seed);
  assert.equal(x.release,'11.94.0-unified-sleep-disturbance');assert.equal(x.failure,null);
  assert.equal(x.completedTicks,mode==='cat-witness'?80:320);
  assert.equal(x.stateHashes.length,x.completedTicks+1);
  assert.equal(x.finalValidation.issueCount,0);assert.equal(x.materialLedger.unexplainedGrams,0);
  assert.deepEqual(x.eventGaps,[]);
}
assert.deepEqual(original.stateHashes,off.stateHashes);
assert.ok(Array.isArray(original.feasibilityDecisions));
const {loadProductionBefore}=await import(pathToFileURL(resolve(repo,'tests/helpers/production-loader.mjs')).href);
globalThis.window=globalThis;
const scripts=loadProductionBefore('src/ui/core.js');
const E=SimEngine,A=SimWorldAuthoring,W=SimWorld,SP=SimSpatial,P=SimPerception,K=SimContainerKnowledge,V=SimValidator,I=SimIngredient;
assert.equal(SimRelease.VERSION,original.release);
const copy=x=>JSON.parse(JSON.stringify(x));
const hash=st=>createHash('sha256').update(JSON.stringify(st)).digest('hex');
const report={main:MAIN,tree:TREE,referenceHead:MATCHED_HEAD,referenceRun:49065959677,artifactId:entry[2],mode,seed,release:SimRelease.VERSION,scripts:scripts.length,
  scope:'Read-only historical replay; controlled Action binding is NOT autonomous adoption. Findings are observations, not a semantic acceptance gate.',
  parity:{matched:0,expected:original.stateHashes.length,firstMismatch:null},witnesses:[],fixtures:[]};
let doc;
E.configureResetStateSource('r4c1-'+mode,s=>W.createInitialStateFromAuthoring(doc,s));
function reset(scene,s){
  doc=A.cloneAuthoring(A.DEFAULT_WORLD_AUTHORING);
  if(scene==='no-initial-food'){delete doc.entities.objects.readyMealF0;delete doc.entities.objects.ingredientA1;}
  if(scene==='cat-witness'){
    const meal=doc.entities.objects.readyMealF0;
    delete meal.supportId;meal.position={x:9,y:7,z:0};meal.interactions.eatFrom.mode='reach';
    const cat=doc.residents.orange.initial;cat.facing='east';
    Object.assign(cat.needs,{hunger:80,thirst:0,fatigue:0,sleepNeed:0,social:0,groomingNeed:0});
  }
  const v=A.validateAuthoring(doc);assert.equal(v.ok,true,JSON.stringify(v.errors));
  E.reset(s);return E.getState();
}
function consumers(st,a){
  return {supply:E.physicalReplenishmentOption(st,a,null,{enumerate:true}),
    unload:E.physicalUnloadingOption(st,a,{enumerate:true}),
    exposedCook:E.cookingDecisionOption(st,a,{enumerate:true}),
    pantryCook:E.pantryCookingDecisionOption(st,a,{enumerate:true}),
    equipmentObservation:E.equipmentObservationOptions(st,a),directEat:E.canSatisfyHunger(a)};
}
function opportunity(st,a,id){
  const before=hash(st),pot=st.objects[id],target={kind:'object',id};
  const q={actor:a.id,tick:st.tick,position:copy(a.position),facing:a.facing,held:a.held??null,potId:id,
    potPosition:pot?.position??null,support:pot?.supportId??null,holder:E.holderOf(id)?.id??null,
    potReservation:st.reservations['object:'+id]??null,
    stationReservation:pot?.supportId?st.reservations['furniture:'+pot.supportId]??null:null,
    contact:E.inspectContainedObjects(a,id),memory:K.readContainer(st,a,id),
    visual:pot?P.classifyObjectPointVisualAvailability(st,a,pot):null,
    admission:E.containerInspectionTarget(st,a,id),
    builder:E.buildAction(a,{id:'inspectContainer',sourceId:id,observedTick:st.tick}),
    pickup:pot?SP.bestInteractionPositionResult(st,a,target,'pickup'):null,
    receive:pot?SP.bestInteractionPositionResult(st,a,target,'receive'):null,
    eatFrom:pot?SP.bestInteractionPositionResult(st,a,target,'eatFrom'):null,
    pick:st.thoughts?.[a.id]?.pick??null,independent:consumers(st,a)};
  assert.equal(hash(st),before,'Observer mutated canonical State/RNG');return copy(q);
}
function classification(row){
  const unknown=[...new Set(row.events.filter(e=>e.stage==='foodEvidence'&&e.reason==='downstream.potOccupancyUnknown').map(e=>e.potId))].sort();
  const contact=row.events.filter(e=>e.stage==='downstreamProof'&&(e.evidenceRefs||[]).some(r=>r.key==='downstreamContainerContact'&&r.sourceId==='potA'));
  return {unknown,contactCount:contact.length};
}
function replay(){
  const st=reset(mode,seed),key=r=>r.tick+':'+r.actor;
  const expected=new Map(original.feasibilityDecisions.map(r=>[key(r),{tick:r.tick,actor:r.actor,hunger:r.hunger,...classification(r)}]).filter(([,r])=>r.unknown.length||r.contactCount));
  E.setCandidateFeasibilityDiagnosticSink(row=>{
    const w=expected.get(key(row));if(!w)return;
    const actual=classification(row);
    assert.deepEqual(actual,{unknown:w.unknown,contactCount:w.contactCount},'Historical classification mismatch at '+key(row));
    assert.equal(row.hunger,w.hunger);
    const ids=[...new Set([...actual.unknown,...(actual.contactCount?['potA']:[])])];
    report.witnesses.push({expected:w,actual,queries:ids.map(id=>opportunity(st,st.agents[row.actor],id)),
      downstream:row.events.filter(e=>e.stage==='downstreamProof')});
  });
  try{
    for(const wanted of original.stateHashes){
      if(wanted.tick)E.tick();
      const actual={tick:st.tick,rngState:st.rngState,sha256:hash(st)};
      if(actual.tick!==wanted.tick||actual.rngState!==wanted.rngState||actual.sha256!==wanted.sha256){
        report.parity.firstMismatch={expected:wanted,actual};break;
      }
      report.parity.matched++;
    }
    report.finalValidator=V.validateState(st).issues;
    const seen=new Set(report.witnesses.map(w=>key(w.expected)));
    report.missingWitnesses=[...expected.values()].filter(w=>!seen.has(key(w)));
    report.historicalPass=report.parity.matched===report.parity.expected&&!report.missingWitnesses.length&&!report.finalValidator.length;
  } finally {E.setCandidateFeasibilityDiagnosticSink(null);}
}
function place(a,pos,facing){a.position={...pos};a.posture={kind:'standing',slotId:null,furnitureId:null};a.facing=facing;}
function proof(st,a){
  const raw=E.pantryCookingDecisionOption(st,a);
  if(!raw||!raw.needChainScore?.information||raw.potId!=='potA')return null;
  const before=hash(st);
  const options=E.applyNeedDrivenIntentChains(st,a,[{...raw,decisionProviderId:'food.cooking',needChainRankGroup:'food.cooking',needChainPositiveOnly:false}]);
  assert.equal(hash(st),before,'Proof query mutated State/RNG');
  const choice=options.find(x=>x.id==='cookMeal');
  return {raw,choice:choice??null,chain:choice?.decisionContributors?.find(c=>c.kind==='needChain')??null};
}
let origin;
function setup(){
  const st=reset('no-initial-food',20260911),a=st.agents.zhen;
  for(const other of Object.values(st.agents))if(other!==a)other.offMap=true;
  Object.assign(a.needs,{hunger:90,thirst:0,fatigue:0,sleepNeed:0,social:0});
  if(!origin){
    let fallback=null,preferred=null;
    for(const tile of Object.values(st.map.tiles)){
      const pos=SP.normalizeNode(st,{x:tile.x,y:tile.y,z:tile.z??0},'floor');
      if(!pos||!SP.nodeWalkable(st,pos,a))continue;
      for(const facing of SimLocomotion.FACING_DIRECTIONS){
        place(a,pos,facing);
        if(E.inspectContainedObjects(a,'potA'))continue;
        const admit=E.containerInspectionTarget(st,a,'potA');
        if(!admit||!(admit.cost>0))continue;
        const found={pos:copy(pos),facing,cost:admit.cost};
        fallback??=found;
        const p=proof(st,a);if(p&&!p.chain){preferred=found;break;}
      }
      if(preferred)break;
    }
    origin=preferred||fallback;
  }
  assert.ok(origin,'No controlled remote inspection origin');place(a,origin.pos,origin.facing);
  return {st,a};
}
const choice=st=>({id:'inspectContainer',sourceId:'potA',observedTick:st.tick});
function bind(st,a){const p=E.buildAction(a,choice(st));assert.ok(p,'Builder rejected fixture');a.action=p;}
function advance(st,a,limit=80){
  const path=[];
  for(let i=0;i<limit&&a.action?.kind==='inspectContainer';i++){
    E.tick();path.push({tick:st.tick,position:copy(a.position),facing:a.facing,wait:a.action?.wait??null,action:a.action?.kind??null});
  }
  const record=K.readContainer(st,a,'potA');
  return {elapsed:path.length,path,finalAction:copy(a.action??null),record,
    event:record?.sourceEventId?copy(st.causes[record.sourceEventId]??null):null,
    otherRecord:K.readContainer(st,st.agents.zhou,'potA'),
    events:st.events.filter(e=>e.data?.actor===a.id&&['inspectContainer','abort','intentPreempt'].includes(e.data?.action)).map(e=>({id:e.id,tick:e.tick,data:e.data})),
    validator:V.validateState(st).issues};
}
function fixture(name,run){try{report.fixtures.push({name,...run()});}catch(e){report.fixtures.push({name,error:String(e),stack:e.stack});}}
function fixtures(){
  fixture('remote-empty-pot inspection and remote proof',()=>{
    const {st,a}=setup(),initial=opportunity(st,a,'potA'),beforeProof=proof(st,a),inputValidator=V.validateState(st).issues;
    bind(st,a);const run=advance(st,a);let remoteAfter=null;
    if(run.record?.fresh&&!a.action){
      place(a,origin.pos,origin.facing); // controlled position input, not movement execution
      remoteAfter={contact:E.inspectContainedObjects(a,'potA'),proof:proof(st,a),consumers:consumers(st,a),validator:V.validateState(st).issues};
    }
    return {initial,inputValidator,beforeProof,run,remoteAfter,controlledReturn:!!remoteAfter};
  });
  fixture('hidden ingredient counterfactual: existing inspection admission only',()=>{
    const {st,a}=setup(),before=E.containerInspectionTarget(st,a,'potA');
    st.objects.probeLoaded=I.createIngredientObject({id:'probeLoaded',typeId:'A',containedBy:'potA'});
    const after=E.containerInspectionTarget(st,a,'potA');
    return {before,after,unchanged:JSON.stringify(before)===JSON.stringify(after),inputValidator:V.validateState(st).issues};
  });
  fixture('occupied pot knowledge and existing supply/unload/cooking consumers',()=>{
    const {st,a}=setup();st.objects.probeLoaded=I.createIngredientObject({id:'probeLoaded',typeId:'A',containedBy:'potA'});
    const state=()=>({consumers:consumers(st,a),loadedContext:SimFoodCooking.eligible(st,'probeLoaded','stoveA',{actorId:a.id,potId:'potA'})?.location??null,record:K.readContainer(st,a,'potA')});
    const inputValidator=V.validateState(st).issues,before=state();bind(st,a);const run=advance(st,a);let after=null;
    if(run.record?.fresh&&!a.action){place(a,origin.pos,origin.facing);after=state();}
    return {inputValidator,before,run,after,controlledReturn:!!after};
  });
  fixture('foreign reservation before and after builder',()=>{
    const {st,a}=setup();st.reservations['object:potA']='zhou';
    const before=E.buildAction(a,choice(st));delete st.reservations['object:potA'];
    bind(st,a);st.reservations['object:potA']='zhou';
    const inputValidator=V.validateState(st).issues,run=advance(st,a);
    return {beforeBuilderAccepted:!!before,inputValidator,run,reservationAfter:st.reservations['object:potA']??null};
  });
  fixture('supported pot moved after builder',()=>{
    const {st,a}=setup();bind(st,a);const pot=st.objects.potA,old={position:copy(pot.position),supportId:pot.supportId};
    pot.supportId='counterA';pot.position=copy(st.furniture.counterA.footprint[0]);
    return {old,new:{position:copy(pot.position),supportId:pot.supportId},inputValidator:V.validateState(st).issues,run:advance(st,a)};
  });
  fixture('target disappears, restore same target, builder retry only',()=>{
    const {st,a}=setup();bind(st,a);const pot=st.objects.potA;delete st.objects.potA;
    const run=advance(st,a,12);st.objects.potA=pot;
    return {run,retry:opportunity(st,a,'potA'),restoredValidator:V.validateState(st).issues};
  });
  fixture('feasible emergency drink',()=>{
    const {st,a}=setup();bind(st,a);a.needs.thirst=100;a.needs.hunger=90;
    const feasible=!!E.buildAction(a,{id:'drinkWater'}),run=advance(st,a,12);
    return {feasible,run,preempted:run.events.some(e=>e.data.action==='intentPreempt'&&e.data.priorActionKind==='inspectContainer')};
  });
}
try{replay();}catch(e){report.replayError=String(e);report.replayStack=e.stack;}
if(args.fixtures==='true')fixtures();
console.log(JSON.stringify(report,null,2));
// A negative lifecycle finding is evidence, not hidden; runtime errors or parity failure fail CI.
if(!report.historicalPass||report.fixtures.some(x=>x.error))process.exitCode=2;
