// Container inspection lifecycle: production Engine, Builder and normal decisions.
import assert from 'node:assert/strict';
import {loadProductionBefore} from './helpers/production-loader.mjs';
globalThis.window=globalThis;
loadProductionBefore('src/ui/core.js');
const A=SimWorldAuthoring,W=SimWorld,E=SimEngine,SP=SimSpatial,K=SimContainerKnowledge,I=SimIngredient,V=SimValidator;
const POT='potA',BASKET='basketA',PANTRY='pantryA';
let doc;
E.configureResetStateSource('container-inspection-lifecycle',seed=>W.createInitialStateFromAuthoring(doc,seed));
const copy=x=>JSON.parse(JSON.stringify(x));
const ref=id=>({kind:SP.objectContainerTarget(E.getState(),id).kind,id});
const affordance=id=>ref(id).kind==='object'?'pickup':'default';
function quiet(a){Object.assign(a.needs,{hunger:0,thirst:0,fatigue:0,sleepNeed:0,social:0});a.action=null;a.activeIntent=null;}
function reset(objects={}){
  doc=A.cloneAuthoring(A.DEFAULT_WORLD_AUTHORING);
  delete doc.entities.objects.readyMealF0;delete doc.entities.objects.ingredientA1;
  Object.assign(doc.entities.objects,objects);
  E.reset(20261219);
  const st=E.getState();
  for(const other of Object.values(st.agents))if(other.id!=='zhen')other.offMap=true; // idle residents only cost decision time
  for(const id of ['zhen','zhou'])quiet(st.agents[id]);
  return {st,a:st.agents.zhen,b:st.agents.zhou};
}
const valid=st=>assert.deepEqual(V.validateState(st).issues,[]);
const of=(st,a,action)=>Object.values(st.causes).filter(e=>e.data?.actor===a.id&&e.data.action===action);
const inspections=(st,a)=>of(st,a,'inspectContainer').length;
const aborts=(st,a)=>of(st,a,'abort').filter(e=>e.data.actionKind==='inspectContainer');
const failures=a=>a.observationFailures.filter(x=>x.mode==='container');
const target=(st,a,id)=>E.containerInspectionTarget(st,a,id);
const build=(st,a,id)=>E.buildAction(a,{id:'inspectContainer',sourceId:id,observedTick:st.tick});
// A real walkable position that currently sees or knows the target without touching it.
// The scan is costly and every case starts from the same world, so reuse its result.
const remotes=new Map();
function remote(st,a,id,minCost=2){
  a.posture={kind:'standing',slotId:null,furnitureId:null};
  const key=id+'|'+minCost,known=remotes.get(key);
  if(known){a.position={...known.position};a.facing=known.facing;if(target(st,a,id)?.cost>minCost)return;}
  for(const tile of Object.values(st.map.tiles)){
    const pos=SP.normalizeNode(st,{x:tile.x,y:tile.y,z:tile.z??0},'floor');
    if(!pos||!SP.nodeWalkable(st,pos,a)||!SP.floorNodeFitsMode(st,pos,a,'walk'))continue;
    for(const facing of SimLocomotion.FACING_DIRECTIONS){
      a.position={...pos};a.facing=facing;
      if(!SP.isAtInteraction(st,a,ref(id),affordance(id))&&target(st,a,id)?.cost>minCost){remotes.set(key,{position:{...pos},facing});return;}
    }
  }
  assert.fail('no remote position for '+id);
}
function contact(st,a,id){
  const g=SP.interactionGeometry(st,ref(id),a,affordance(id));assert.ok(g.positions.length);
  a.position={...g.positions[0]};a.posture={kind:g.witnesses?.[0]?.requiredPosture||'standing',slotId:null,furnitureId:null};
  assert.ok(SP.isAtInteraction(st,a,ref(id),affordance(id)));
}
function start(st,a,id){
  a.action=build(st,a,id);assert.ok(a.action,'inspection admitted: '+id);E.ensureIntentForAction(st,a);return a.action;
}
function finish(a,p,limit=120){let n=0;while(a.action===p&&n<limit){E.tick();n++;}assert.notEqual(a.action,p,'inspection must end');return n;}
function patched(patches,run){
  const old=Object.keys(patches).map(k=>[k,SP[k]]);
  try{for(const [k,f] of Object.entries(patches))SP[k]=f(SP[k]);return run();}finally{for(const [k,f] of old)SP[k]=f;}
}
const noSteps=a=>({planRoute:original=>(st,actor,...rest)=>actor===a?{path:[],steps:[]}:original(st,actor,...rest)});
const noGoal=a=>Object.fromEntries(['bestInteractionPositionResult','bestInteractionPosition'].map(k=>[k,original=>(st,actor,...rest)=>actor===a?null:original(st,actor,...rest)]));
function fail(st,a,id){const p=start(st,a,id);patched(noSteps(a),()=>finish(a,p));a.action=null;a.activeIntent=null;return failures(a).find(x=>x.sourceId===id);}

// Admission records a bound and, for movable targets only, the placement seen.
{
  const {st,a}=reset();
  remote(st,a,POT);const cost=target(st,a,POT).cost,p=start(st,a,POT);
  assert.equal(p.deadline,st.tick+Math.max(12,Math.ceil(cost*3)+6));
  assert.equal(p.supportId,st.objects[POT].supportId);assert.equal(p.targetPosition.x,SP.objectPosition(st,POT).x);valid(st);
  finish(a,p);assert.equal(inspections(st,a),1);assert.ok(K.readContainer(st,a,POT).fresh);assert.deepEqual(a.observationFailures,[]);valid(st);
  a.action=null;remote(st,a,PANTRY);const q=start(st,a,PANTRY);
  assert.equal(q.supportId,null);assert.equal(q.targetPosition,null);valid(st);
  // The validator rejects malformed action and retry records.
  const codes=()=>V.validateState(st).issues.map(x=>x.code);
  q.wait=6;assert.ok(codes().includes('container_inspection_action_invalid'));q.wait=0;
  const deadline=q.deadline;delete q.deadline;assert.ok(codes().includes('container_inspection_action_invalid'));q.deadline=deadline;
  a.observationFailures.push({purpose:'containerInspection',mode:'container',sourceId:PANTRY,supportId:null,targetPosition:null,endedTick:st.tick});
  assert.ok(codes().includes('observation_retry_invalid'));a.observationFailures[0].atContact=false;valid(st);
}
// I-R1: reservation, pickup, support or position change, and removal all stop the attempt.
for(const id of [POT,BASKET]){
  const changes={
    reserved:(st,b)=>{st.reservations['object:'+id]=b.id;},
    held:(st,b)=>{delete st.objects[id].supportId;b.held=id;},
    moved:st=>{const o=st.objects[id];o.position={...o.position,x:o.position.x+.2};},
    support:st=>{st.objects[id].supportId='counterA';},
    removed:st=>{delete st.objects[id];}
  };
  for(const [name,change] of Object.entries(changes)){
    const {st,a,b}=reset();remote(st,a,id);const p=start(st,a,id);E.tick();assert.equal(a.action,p,name);
    change(st,b);E.tick();
    assert.notEqual(a.action,p,id+' '+name);assert.equal(aborts(st,a).length,1);
    assert.equal(inspections(st,a),0);assert.equal(K.readContainer(st,a,id),null);assert.deepEqual(a.observationFailures,[],'invalidation is not a failure');
    if(name==='reserved')assert.equal(st.reservations['object:'+id],b.id);
    if(name==='held')assert.equal(b.held,id);
  }
}
// The same change on the contact tick must not be read as contents either.
{
  const {st,a,b}=reset();contact(st,a,POT);const p=start(st,a,POT);st.reservations['object:'+POT]=b.id;E.tick();
  assert.notEqual(a.action,p);assert.equal(inspections(st,a),0);
}
// Storage furniture keeps its existing behaviour under another resident's reservation.
{
  const {st,a,b}=reset();remote(st,a,PANTRY);const p=start(st,a,PANTRY);
  st.reservations['furniture:'+PANTRY]=b.id;finish(a,p);
  assert.equal(inspections(st,a),1);assert.equal(st.reservations['furniture:'+PANTRY],b.id);
}
// I-R2: simultaneous inspection succeeds without any reservation.
{
  const {st,a,b}=reset();b.offMap=false;remote(st,a,POT);remote(st,b,POT,3);const p=start(st,a,POT),q=start(st,b,POT);
  for(let i=0;i<60&&(a.action===p||b.action===q);i++){
    E.tick();
    for(const [x,y] of [[a,p],[b,q]])if(x.action===y)assert.ok(!Object.values(st.reservations).includes(x.id),'inspector never reserves');
  }
  assert.equal(inspections(st,a),1);assert.equal(inspections(st,b),1);
}
// I-R3: no progress stops on exactly the sixth tick, with or without a goal.
for(const [name,patch] of [['no step',noSteps],['no goal',noGoal]])for(const id of [POT,PANTRY]){
  const {st,a}=reset();remote(st,a,id);const p=start(st,a,id);
  patched(patch(a),()=>{
    for(let i=1;i<=5;i++){E.tick();assert.equal(a.action,p,name);assert.equal(p.wait,i);valid(st);}
    E.tick();assert.notEqual(a.action,p,name);
  });
  assert.equal(aborts(st,a).length,1);assert.equal(failures(a).length,1);
  assert.equal(failures(a)[0].atContact,false);assert.equal(failures(a)[0].endedTick,st.tick);assert.equal(inspections(st,a),0);valid(st);
}
// Progress resets the count; only consecutive ticks add up.
{
  const {st,a}=reset();remote(st,a,POT,3);const p=start(st,a,POT);
  patched(noSteps(a),()=>{for(let i=0;i<5;i++)E.tick();});assert.equal(p.wait,5);
  E.tick();assert.equal(a.action,p);assert.equal(p.wait,0);finish(a,p);assert.equal(inspections(st,a),1);
}
// A single long step, slot egress and posture change are progress.
{
  const {st,a}=reset();remote(st,a,POT,3);const p=start(st,a,POT);p.deadline+=40;
  const slow=original=>(world,actor,...rest)=>{const r=original(world,actor,...rest);return actor===a&&r?.steps?.length?{...r,steps:r.steps.map((s,i)=>i?s:{...s,moveTicks:9})}:r;};
  const from=copy(a.position);let still=0;
  patched({planRoute:slow},()=>{while(SP.nodeSame(st,a.position,from)&&still<12){E.tick();assert.equal(a.action,p);assert.equal(p.wait,0);still++;}});
  assert.ok(still>6,'the step really outlasted the no-progress limit');finish(a,p);assert.equal(inspections(st,a),1);
}
{
  const {st,a}=reset();let found=false;
  for(const furniture of Object.values(st.furniture)){
    for(const slot of furniture.slots||[]){
      const id=slot.id,node=SP.slotPosition?.(st,id)||slot.position;if(!node||found)continue;
      a.position={...SP.normalizeNode(st,node,furniture.id)};a.posture={kind:'sitting',slotId:id,furnitureId:furniture.id};
      if(!target(st,a,PANTRY))continue;found=true;
    }
  }
  if(found){const p=start(st,a,PANTRY);E.tick();assert.equal(a.action,p);assert.equal(p.wait,0);finish(a,p);assert.equal(inspections(st,a),1);}
  else assert.fail('no seated inspection fixture');
}
{
  const {st,a}=reset();remote(st,a,PANTRY);a.posture={kind:'kneeling',slotId:null,furnitureId:null};
  if(!target(st,a,PANTRY)){a.posture.kind='standing';}
  const p=start(st,a,PANTRY);a.posture.kind='kneeling';E.tick();
  assert.equal(a.action,p);assert.equal(p.wait,0);assert.equal(a.posture.kind,'standing');finish(a,p);assert.equal(inspections(st,a),1);
}
// The deadline is inclusive, also on the arrival tick.
for(const late of [false,true]){
  const {st,a}=reset();contact(st,a,POT);const p=start(st,a,POT);p.started-=20;p.deadline=st.tick+(late?0:1);
  E.tick();assert.equal(inspections(st,a),late?0:1);assert.equal(failures(a).length,late?1:0);
}
// I-R4: the same opportunity stays closed for 32 ticks in Builder and candidates.
const storage=(st,a)=>(E.physicalReplenishmentOption(st,a,[],{enumerate:true})||[]).filter(x=>x.id==='inspectContainer').map(x=>x.sourceId);
{
  const {st,a,b}=reset();a.needs.hunger=80;remote(st,a,PANTRY);assert.ok(storage(st,a).includes(PANTRY));
  const failed=fail(st,a,PANTRY);assert.ok(failed);a.needs.hunger=80;
  const snapshot=JSON.stringify(st);assert.ok(!storage(st,a).includes(PANTRY));assert.equal(build(st,a,PANTRY),null);assert.equal(JSON.stringify(st),snapshot,'query only');
  assert.ok(target(st,a,PANTRY),'the shared target query is unaffected');
  b.offMap=false;b.position={...a.position};b.facing=a.facing;b.posture=copy(a.posture);b.needs.hunger=80;
  assert.ok(build(st,b,PANTRY),'another resident is unaffected');assert.ok(storage(st,b).includes(PANTRY));
  // Contents nobody showed this resident cannot reopen the opportunity.
  st.objects.hidden=I.createIngredientObject({id:'hidden',typeId:'A',containedBy:PANTRY});assert.equal(build(st,a,PANTRY),null);
  const tick=st.tick;
  st.tick=failed.endedTick+31;assert.equal(build(st,a,PANTRY),null);assert.ok(!storage(st,a).includes(PANTRY));
  st.tick=failed.endedTick+32;assert.ok(build(st,a,PANTRY));assert.ok(storage(st,a).includes(PANTRY));st.tick=tick;
  // Reaching contact legally reopens it.
  contact(st,a,PANTRY);assert.ok(build(st,a,PANTRY));
  // But a failure at contact does not reopen itself.
  failed.atContact=true;assert.equal(build(st,a,PANTRY),null);
  // New own evidence about this container does; about another container does not.
  a.containerObservations.push({containerId:BASKET,containerKind:'object',observedTick:failed.endedTick+1,sourceEventId:null,items:[]});
  assert.equal(build(st,a,PANTRY),null);a.containerObservations.length=0;
  a.containerObservations.push({containerId:PANTRY,containerKind:'furniture',observedTick:failed.endedTick,sourceEventId:null,items:[]});assert.equal(build(st,a,PANTRY),null);
  a.containerObservations[0].lastChangedTick=failed.endedTick+1;assert.ok(build(st,a,PANTRY));
}
// A movable target reopens only when the resident currently sees it elsewhere.
{
  const {st,a}=reset();remote(st,a,POT,3);const failed=fail(st,a,POT);assert.equal(failed.supportId,st.objects[POT].supportId);
  assert.ok(target(st,a,POT));assert.equal(build(st,a,POT),null);
  const pot=st.objects[POT],original=copy(pot),facing=a.facing,FACINGS=SimLocomotion.FACING_DIRECTIONS;
  const counter=A.DEFAULT_WORLD_AUTHORING.furniture.counterA.origin;
  const look=wanted=>FACINGS.some(f=>{a.facing=f;return !!target(st,a,POT)===wanted;});
  const moved=[0,1,2].map(d=>({...counter,x:counter.x+d})).find(position=>{Object.assign(pot,{position,supportId:'counterA'});return look(true);});
  assert.ok(moved,'the pot is seen on the counter');assert.ok(build(st,a,POT),'seen elsewhere is a new opportunity');
  assert.ok(look(false));assert.equal(build(st,a,POT),null,'an unseen move offers nothing');
  Object.assign(pot,original);a.facing=facing;assert.ok(target(st,a,POT));assert.equal(build(st,a,POT),null);
}
// A repeated failure replaces the old record, and an inspection at contact that fails is recorded.
{
  const {st,a}=reset();remote(st,a,PANTRY);fail(st,a,PANTRY);st.tick+=32;fail(st,a,PANTRY);assert.equal(failures(a).length,1);valid(st);
}
// I-R5: emergency interruption is not a failure.
{
  const {st,a}=reset();remote(st,a,PANTRY);const p=start(st,a,PANTRY);E.tick();assert.equal(a.action,p);
  a.needs.thirst=100;assert.ok(E.canDrinkResource(a,'water'));E.tick();
  assert.equal(a.action?.kind,'drinkWater');assert.deepEqual(a.observationFailures,[]);valid(st);
}
// Suspended basket inspection leaves unloading and supply with that basket available.
{
  const {st,a}=reset({cargo:I.createIngredientObject({id:'cargo',typeId:'A',containedBy:BASKET})});
  remote(st,a,BASKET);finish(a,start(st,a,BASKET));quiet(a);
  remote(st,a,BASKET);fail(st,a,BASKET);a.needs.hunger=60;
  assert.equal(build(st,a,BASKET),null);
  const unload=E.physicalUnloadingOption(st,a,{enumerate:true})||[];
  assert.ok(unload.some(x=>x.id==='transferContainedObjects'&&x.sourceId===BASKET),'recent cargo can still be unloaded');
  // Once the cargo record is stale, only its re-inspection candidate is suspended.
  const record=a.containerObservations.find(x=>x.containerId===BASKET),failed=failures(a)[0];
  st.tick+=K.FRESH_TICKS;failed.endedTick=st.tick;
  assert.ok(!(E.physicalUnloadingOption(st,a,{enumerate:true})||[]).some(x=>x.id==='inspectContainer'));
  a.observationFailures=[];assert.ok(E.physicalUnloadingOption(st,a,{enumerate:true}).some(x=>x.id==='inspectContainer'));assert.ok(record);
}
{
  const {st,a}=reset();contact(st,a,PANTRY);finish(a,start(st,a,PANTRY));quiet(a);
  remote(st,a,BASKET);a.needs.hunger=80;
  const supply=()=>(E.physicalReplenishmentOption(st,a,[],{enumerate:true})||[]).find(x=>x.id==='externalSupply');
  const before=supply();assert.equal(before?.carrierId,BASKET);
  fail(st,a,BASKET);a.needs.hunger=80;assert.equal(supply()?.carrierId,BASKET,'carrier pickup stays available');
}
console.log('PASS container inspection lifecycle');
