// Production Engine regression: actual observation and normal unloading choices.
import assert from 'node:assert/strict';
import {loadProductionBefore} from './helpers/production-loader.mjs';
globalThis.window=globalThis;
loadProductionBefore('src/ui/core.js');
const A=SimWorldAuthoring,W=SimWorld,E=SimEngine,SP=SimSpatial,K=SimContainerKnowledge,I=SimIngredient,S=SimObjectStorageVolume,V=SimValidator,P=SimPerception;
const base=A.DEFAULT_WORLD_AUTHORING;
const ingredientAssignment=doc=>doc.objectStorageAssignments.find(x=>x.objectClass==='ingredient');
const assignment=ingredientAssignment(base);
assert.ok(assignment&&assignment.target.kind==='furniture');
assert.deepEqual(A.parseAuthoringJSON(A.serializeAuthoring(base)).objectStorageAssignments,base.objectStorageAssignments);
for(const mutate of [
  x=>{ingredientAssignment(x).objectId='bookA';},
  x=>{ingredientAssignment(x).objectClass='unknown';},
  x=>{x.objectStorageAssignments.push({...ingredientAssignment(x),id:'duplicate-class'});}
]){
  const bad=A.cloneAuthoring(base);mutate(bad);
  assert.ok(A.validateAuthoring(bad).errors.some(e=>e.code==='object_storage_class_invalid'));
}
let doc;
E.configureResetStateSource('r4b3-unload',seed=>W.createInitialStateFromAuthoring(doc,seed));
const events=(st,kind)=>st.events.filter(e=>e.data?.action===kind);
function until(predicate,label,limit=240){
  for(let i=0;i<limit;i++){if(predicate())return;E.tick();}
  assert.fail(label+' not reached after '+limit+' real ticks');
}
function quiet(a){
  Object.assign(a.needs,{hunger:25,thirst:0,fatigue:0,sleepNeed:0,social:0});
  a.action=null;a.activeIntent=null;
}
function reset(carrierId,destId,{partial=false,keepCookware=false}={}){
  doc=A.cloneAuthoring(base);
  for(const id of ['readyMealF0','ingredientA1',...(keepCookware?[]:['potA']),carrierId==='basketA'?'basketSmallA':'basketA'])delete doc.entities.objects[id];
  const carrier=doc.entities.objects[carrierId];carrier.position={x:13,y:3,z:0};
  doc.objectStorageAssignments=[{...assignment,target:{kind:'furniture',id:destId}}];
  for(const id of ['zhen','zhou'])doc.residents[id].initial.knownObjectStorageAssignmentIds=[assignment.id];
  for(const id of ['cargo1','cargo2'])doc.entities.objects[id]=I.createIngredientObject({id,typeId:'A',containedBy:carrierId});
  const book=doc.entities.objects.bookA;delete book.position;delete book.supportId;book.containedBy=carrierId;
  if(partial){
    const filler={...book,id:'filler',containedBy:destId,physicalVolumeCubicMeters:.12-S.physicalVolumeCubicMeters(doc.entities.objects.cargo1)};
    doc.entities.objects.filler=filler;
  }
  const report=A.validateAuthoring(doc);assert.equal(report.ok,true,JSON.stringify(report.errors));
  E.reset(20261204);const st=E.getState(),a=st.agents.zhen;
  for(const other of Object.values(st.agents))if(other!==a)other.offMap=true;
  quiet(a);return {st,a};
}
// Observation executes at the actual pickup witness. A later decision is a
// separate controlled fixture: put the actor at a lawful standing approach
// with an independently available source and destination route. Do not
// fabricate memory or require ground-pickup posture to have visual access.
function witness(st,a,carrierId){
  const carrierPos=SP.objectPosition(st,carrierId);
  const destination=st.objectStorageAssignments.find(x=>x.objectClass==='ingredient').target;
  a.posture={kind:'standing'};
  for(const pos of SP.interactionPositions(st,{kind:'furniture',id:'pantryA'},a,'default')){
    if(pos.x===carrierPos.x&&pos.y===carrierPos.y)continue;
    const node=SP.normalizeNode(st,pos,'floor');
    if(!node||!SP.floorNodeFitsMode(st,node,a,'walk'))continue;
    a.position={...node};a.facing=P.directionToward(a.position,carrierPos);
    if(E.containerInspectionTarget(st,a,carrierId)&&
      Number.isFinite(SP.bestInteractionPositionResult(st,a,destination,'default')?.traversalCost))return;
  }
  assert.fail('no legal source observation and destination route witness: '+carrierId+' → '+destination.id);
}
function observe(st,a,carrierId){
  witness(st,a,carrierId);
  const option={id:'inspectContainer',sourceId:carrierId,observedTick:st.tick};
  a.action=E.buildAction(a,option);assert.ok(a.action);E.ensureIntentForAction(st,a);
  until(()=>!a.action,'actual cargo inspection');
  const memory=K.readContainer(st,a,carrierId);
  assert.ok(memory?.recentItems.some(x=>x.ingredientTypeId));
  assert.equal(st.causes[memory.sourceEventId]?.data?.action,'inspectContainer');
  assert.equal(st.causes[memory.sourceEventId]?.data?.actor,a.id);
  // Independently establish the later decision's lawful geometry while
  // preserving the actual inspection evidence and the original cargo.
  witness(st,a,carrierId);
  assert.deepEqual(K.readContainer(st,a,carrierId),memory);
}
function assertUnloadChoice(st,a,carrierId,destId){
  const pick=E.physicalUnloadingOption(st,a);
  assert.equal(pick?.id,'transferContainedObjects',JSON.stringify({
    carrierId,destId,position:a.position,posture:a.posture,held:a.held,needs:a.needs,
    knownAssignments:a.knownObjectStorageAssignmentIds,
    cargo:K.readContainer(st,a,carrierId),target:K.readContainer(st,a,destId),
    sourceOpportunity:E.containerInspectionTarget(st,a,carrierId),
    destinationRoute:SP.bestInteractionPositionResult(st,a,{kind:'furniture',id:destId},'default'),
    carrier:st.objects[carrierId],destinationStorage:st.furniture[destId]?.objectStorage
  }));
  assert.equal(pick.destinationId,destId);
  return pick;
}
for(const [carrierId,destId,method] of [['basketSmallA','bookshelfA','oneHandHeldSource'],['basketA','pantryA','placedSourcePickup']]){
  const {st,a}=reset(carrierId,destId);
  observe(st,a,carrierId);
  const before=JSON.stringify(st),pick=assertUnloadChoice(st,a,carrierId,destId);
  assert.equal(JSON.stringify(st),before,'decision must not mutate knowledge or World');
  // Remote unobserved contents cannot affect the destination selection.
  const book=st.objects.bookA;
  st.objects.hiddenFiller={...book,id:'hiddenFiller',containedBy:destId,physicalVolumeCubicMeters:.12};
  assert.deepEqual(E.physicalUnloadingOption(st,a),pick);
  delete st.objects.hiddenFiller;
  a.knownObjectStorageAssignmentIds=[];
  assert.equal(E.physicalUnloadingOption(st,a),null);
  assert.equal(E.buildAction(a,pick),null);
  a.knownObjectStorageAssignmentIds=[assignment.id];
  until(()=>a.action?.kind==='transferContainedObjects'&&a.action.autonomous,'normal adopted unload');
  assert.equal(E.currentDecisionEvidence(a)?.action.destinationId,destId);
  assert.ok(!st.objects.potA);
  assert.ok(!E.currentDecisionEvidence(a)?.contributors.some(c=>c.kind==='needChain'),
    'unloading remains a legal local action without observed downstream Cooking capability');
  until(()=>st.objects.cargo1.containedBy===destId&&st.objects.cargo2.containedBy===destId,'two real transfers');
  const transfers=events(st,'objectContainerTransfer');
  assert.equal(transfers.length,2);assert.ok(transfers.every(e=>e.data.method===method));
  assert.equal(st.objects.bookA.containedBy,carrierId,'nonmatching cargo stays in original container');
  assert.deepEqual(st.agents.zhou.containerObservations,[]);
  assert.ok(K.readContainer(st,a,destId).items.some(x=>x.objectId==='cargo1'));
  assert.deepEqual(V.validateState(st).issues,[]);
}
{
  const carrierId='basketSmallA',destId='pantryA';
  const {st,a}=reset(carrierId,destId,{partial:true});observe(st,a,carrierId);
  until(()=>a.action?.kind==='transferContainedObjects'&&a.action.autonomous,'partial unload adopted');
  until(()=>!a.action,'partial unload stopped');
  assert.equal(events(st,'objectContainerTransfer').length,1);
  assert.equal(st.objects.cargo1.containedBy,destId);
  assert.equal(st.objects.cargo2.containedBy,carrierId);
  assert.ok(K.readContainer(st,a,destId).fresh);
  assert.equal(E.physicalUnloadingOption(st,a),null,'fresh observed full target suppresses repeated unload');
  assert.ok(!Object.values(st.reservations).includes(a.id));
  assert.deepEqual(V.validateState(st).issues,[]);
}
{
  const carrierId='basketSmallA',destId='pantryA';
  const {st,a}=reset(carrierId,destId);observe(st,a,carrierId);
  until(()=>a.action?.kind==='transferContainedObjects'&&a.held===carrierId,'real carrier pickup');
  const prior=a.action;a.needs.thirst=100;
  until(()=>a.action!==prior,'urgent safe interruption');
  assert.equal(st.objects.cargo1.containedBy,carrierId);
  assert.equal(st.objects.cargo2.containedBy,carrierId);
  assert.notEqual(a.held,carrierId);
  assert.ok(!Object.values(st.reservations).includes(a.id));
  assert.deepEqual(V.validateState(st).issues,[]);
}
{
  // R4-C2 independently observed cargo, normal two-hand unload adoption
  // at extreme Hunger, and actual placed-source transfers.
  const carrierId='basketA',destId='pantryA';
  const {st,a}=reset(carrierId,destId);observe(st,a,carrierId);
  const needs={...a.needs};
  for(const hunger of [94,95,100]){
    a.needs.hunger=hunger;
    const before=JSON.stringify(st),pick=assertUnloadChoice(st,a,carrierId,destId);
    assert.equal(E.buildAction(a,pick)?.autonomous,true);
    assert.equal(JSON.stringify(st),before);
  }
  for(const [key,threshold] of [['fatigue',88],['sleepNeed',96],['thirst',94]]){
    a.needs[key]=threshold+1;
    assert.equal(E.physicalUnloadingOption(st,a),null);
    a.needs[key]=needs[key];
  }
  until(()=>a.action?.kind==='transferContainedObjects'&&a.action.autonomous,'high Hunger normal placed-source unload');
  assert.ok(a.needs.hunger>94);
  until(()=>st.objects.cargo1.containedBy===destId&&st.objects.cargo2.containedBy===destId,'high Hunger actual placed-source transfers');
  const transfers=events(st,'objectContainerTransfer');
  assert.equal(transfers.length,2);
  assert.ok(transfers.every(e=>e.data.method==='placedSourcePickup'));
  assert.equal(st.objects.bookA.containedBy,carrierId);
  assert.deepEqual(st.agents.zhou.containerObservations,[]);
  assert.deepEqual(V.validateState(st).issues,[]);
}
{
  // Two distinct private inspections of the same carrier; both choices are
  // autonomous. Selection may differ by utility, but ownership cannot.
  const carrierId='basketSmallA',destId='pantryA';
  const {st,a}=reset(carrierId,destId);observe(st,a,carrierId);
  const b=st.agents.zhou;quiet(b);a.offMap=true;b.offMap=false;
  observe(st,b,carrierId);a.offMap=false;
  assert.ok(K.readContainer(st,a,carrierId)?.recentItems.some(x=>x.ingredientTypeId));
  assert.ok(K.readContainer(st,b,carrierId)?.recentItems.some(x=>x.ingredientTypeId));
  witness(st,a,carrierId);witness(st,b,carrierId);
  assert.equal(E.physicalUnloadingOption(st,a)?.sourceId,carrierId);
  assert.equal(E.physicalUnloadingOption(st,b)?.sourceId,carrierId);
  for(let tick=0;tick<240&&events(st,'objectContainerTransfer').length<2;tick++){
    E.tick();
    assert.ok(Object.values(st.agents).filter(x=>x.held===carrierId).length<=1);
  }
  assert.equal(events(st,'objectContainerTransfer').length,2,'competing candidates cannot replay cargo');
  assert.equal(new Set(events(st,'objectContainerTransfer').map(e=>e.data.objectId)).size,2);
  assert.equal(st.objects.cargo1.containedBy,destId);assert.equal(st.objects.cargo2.containedBy,destId);
  assert.deepEqual(V.validateState(st).issues,[]);
}
{
  // After real unloading, the original Cooking consumer can select the
  // actually stored Ingredient; setup the legal local cookware witness only.
  const {st,a}=reset('basketSmallA','pantryA',{keepCookware:true});
  observe(st,a,'basketSmallA');
  until(()=>st.objects.cargo1.containedBy==='pantryA'&&st.objects.cargo2.containedBy==='pantryA','unloading before cooking');
  until(()=>!a.action,'unload finish');
  Object.assign(a.needs,{hunger:72,thirst:0,fatigue:0,sleepNeed:0});
  let option;
  for(const pos of SP.interactionPositions(st,{kind:'furniture',id:'pantryA'},a,'default')){
    a.position={...pos};
    for(const facing of ['north','northEast','east','southEast','south','southWest','west','northWest']){
      a.facing=facing;const candidate=E.pantryCookingDecisionOption(st,a);
      if(candidate?.storageSourceId==='pantryA'&&candidate.observed.storageContact){option=candidate;break;}
    }
    if(option)break;
  }
  assert.ok(option,'existing pantry Cooking consumer must see actual stored food');
  a.action=E.buildAction(a,option);assert.ok(a.action);E.ensureIntentForAction(st,a);
  until(()=>events(st,'cookMeal').some(e=>e.data.phase==='complete'&&['cargo1','cargo2'].includes(e.data.ingredientId)),'existing Cooking consumes unloaded original identity');
  assert.deepEqual(V.validateState(st).issues,[]);
}
console.log('R4-B3 autonomous unloading and storage assignment: ok');
