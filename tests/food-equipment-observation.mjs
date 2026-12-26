import assert from 'node:assert/strict';
import {loadProductionBefore} from './helpers/production-loader.mjs';
import {removeFurniture} from './helpers/remove-furniture.mjs';
globalThis.window=globalThis;
loadProductionBefore('src/ui/core.js');
const E=SimEngine,A=SimWorldAuthoring,W=SimWorld,SP=SimSpatial,P=SimPerception,V=SimValidator,K=SimContainerKnowledge;
let doc;
E.configureResetStateSource('equipment-observation-regression',seed=>W.createInitialStateFromAuthoring(doc,seed));
const copy=x=>JSON.parse(JSON.stringify(x));
function reset({food=false,supplyOnly=false,cargo=false}={}){
  doc=A.cloneAuthoring(A.DEFAULT_WORLD_AUTHORING);delete doc.entities.objects.readyMealF0;
  if(!food)delete doc.entities.objects.ingredientA1;
  if(supplyOnly){delete doc.entities.objects.potA;removeFurniture(doc,'bookshelfA');}
  if(cargo)doc.entities.objects.unloadWitness=SimIngredient.createIngredientObject({id:'unloadWitness',typeId:'A',containedBy:'basketA'});
  E.reset(20260911);const st=E.getState(),a=st.agents.zhen;
  for(const other of Object.values(st.agents))if(other!==a)other.offMap=true;
  Object.assign(a.needs,{hunger:100,thirst:0,fatigue:0,sleepNeed:0,social:0});
  return {st,a};
}
function place(st,a,x,y,facing){a.position={...SP.normalizeNode(st,{x,y},'floor')};a.posture={kind:'standing',slotId:null,furnitureId:null};a.facing=facing;assert.ok(SP.nodeWalkable(st,a.position,a));}
const options=(st,a)=>E.equipmentObservationOptions(st,a,[]);
const visible=(st,a)=>P.classifyObjectPointVisualAvailability(st,a,st.objects.potA).visualAvailable;
const valid=st=>assert.deepEqual(V.validateState(st).issues,[]);
const outcome=(st,a)=>st.events.find(e=>e.data?.actor===a.id&&e.data.action==='observeArea'&&e.data.phase==='complete');
function until(predicate,limit=80){for(let i=0;i<limit&&!predicate();i++)E.tick();assert.ok(predicate(),'bounded execution did not finish');}
// W1: actual initial decision, canonical turn, unchanged position, positive visual evidence.
{
  const {st,a}=reset();place(st,a,13,2,'northEast');const pos=copy(a.position);
  assert.equal(visible(st,a),false);
  const snapshot=JSON.stringify(st),choices=options(st,a);assert.equal(JSON.stringify(st),snapshot);
  assert.ok(choices.some(x=>x.mode==='local'));
  E.tick();assert.equal(a.action?.kind,'observeArea');assert.equal(a.action.mode,'local');
  const evidence=E.currentDecisionEvidence(a);assert.equal(evidence?.contributors.find(x=>x.kind==='needChain')?.quality,.75);
  assert.equal(evidence.action.observationPurpose,'food.currentEquipment');assert.deepEqual(evidence.action.targetTile,pos);
  const hunger=a.needs.hunger;
  E.tick();assert.equal(a.action,null);assert.equal(a.facing,'southWest');assert.deepEqual(a.position,pos);assert.ok(a.needs.hunger>=hunger);
  assert.equal(visible(st,a),true);assert.equal(outcome(st,a)?.data.outcome,'observed');
  assert.equal(st.events.filter(e=>e.data?.action==='observeArea'&&e.data.phase==='turn').length,1);
  assert.equal(options(st,a).length,0);assert.equal(K.readContainer(st,a,'potA')?.fresh??false,false);
  E.tick();assert.equal(a.action?.kind,'inspectContainer');
  assert.ok(E.currentDecisionEvidence(a)?.contributors.some(c=>c.kind==='needChain'&&c.scoreDelta>0&&c.proof.some(n=>n.evidenceRefs.some(r=>r.key==='downstreamContainerContact'))));valid(st);
}
// W2: retained real prep operation, actual local failure and automatic approach.
{
  const {st,a}=reset({food:true});
  // Obtain a genuine history event via the real pantry Cooking action.
  const ingredient=st.objects.ingredientA1;delete ingredient.position;delete ingredient.supportId;ingredient.containedBy='pantryA';
  let plan;
  for(const position of SP.interactionPositions(st,{kind:'furniture',id:'pantryA'},a,'default')){
    a.position={...position};for(const facing of SimLocomotion.FACING_DIRECTIONS){a.facing=facing;plan=E.pantryCookingDecisionOption(st,a);if(plan?.observed.storageContact)break;plan=null;}if(plan)break;
  }
  assert.ok(plan);a.action=E.buildAction(a,plan);assert.ok(a.action);E.ensureIntentForAction(st,a);
  until(()=>st.events.some(e=>e.data?.action==='cookMeal'&&e.data.phase==='complete'));
  const placement=st.events.find(e=>e.data?.action==='objectSupportPlacement'&&e.data.actor===a.id&&e.data.supportId==='counterA');assert.ok(placement);
  assert.ok(a.episodicMemories.some(m=>m.sourceEventId===placement.id));
  const meal=st.events.find(e=>e.data?.action==='cookMeal'&&e.data.phase==='complete').data.mealId;
  SimFood.consumeMeal(st,meal,SimFood.remainingGrams(st.objects[meal]));
  place(st,a,1,1,'south');Object.assign(a.needs,{hunger:100,thirst:0,fatigue:0,sleepNeed:0,social:0});
  a.action=null;a.activeIntent=null;
  const initial=options(st,a),approach=initial.find(x=>x.mode==='anchor');
  assert.equal(approach?.sourceId,'counterA');assert.equal(visible(st,a),false);
  assert.ok(approach.decisionContributors.some(c=>c.sourceEventId===placement.id));
  // Hidden cookware changes cannot steer the same actor-known opportunity.
  const pot=st.objects.potA,original=copy(pot);
  delete st.objects.potA;assert.deepEqual(options(st,a),initial);st.objects.potA=pot;
  pot.supportId='counterA';pot.position={x:11,y:2,z:0};assert.equal(visible(st,a),false);assert.deepEqual(options(st,a),initial);Object.assign(pot,original);
  const memories=a.episodicMemories;a.episodicMemories=memories.filter(m=>m.sourceEventId!==placement.id);
  assert.ok(!options(st,a).some(x=>x.sourceId==='counterA'));a.episodicMemories=memories;
  const event=st.causes[placement.id];delete st.causes[placement.id];assert.ok(!options(st,a).some(x=>x.sourceId==='counterA'));st.causes[placement.id]=event;
  const sample=SimIngredient.createIngredientObject({id:'hiddenInput',typeId:'A',containedBy:pot.id});st.objects[sample.id]=sample;
  assert.deepEqual(options(st,a),initial);delete st.objects[sample.id];assert.deepEqual(pot,original);
  while(Number(st.events[0].id.slice(1))<399)E.addEvent('prune boundary fixture','system');
  E.tick();assert.equal(a.action?.kind,'observeArea');assert.equal(a.action.mode,'local');
  assert.ok(st.causes[placement.id]);assert.ok(E.currentDecisionEvidence(a)?.contributors.some(c=>c.sourceEventId===placement.id));
  E.tick();assert.equal(outcome(st,a)?.data.outcome,'notObserved');assert.equal(a.observationFailures.length,1);
  assert.equal(options(st,a).some(x=>x.mode==='local'),false);
  const retry=a.observationFailures[0],local=initial.find(x=>x.mode==='local');
  assert.equal(E.observationRetryAllowed({tick:retry.endedTick+31},a,local),false);
  assert.equal(E.observationRetryAllowed({tick:retry.endedTick+32},a,local),true);
  assert.equal(E.observationRetryAllowed({tick:retry.endedTick+1},a,{...local,targetTile:{x:2,y:1}}),false);
  assert.ok(options(st,a).some(x=>x.mode==='anchor'));
  E.tick();assert.equal(a.action?.kind,'observeArea');assert.equal(a.action.mode,'anchor');
  assert.equal(a.action.sourceId,'counterA');
  const target=copy(a.action.targetTile),start=st.tick;
  until(()=>!a.action,80);assert.ok(st.tick>start);assert.ok(SP.nodeSame(st,a.position,target));
  assert.equal(st.events.filter(e=>e.data?.action==='observeArea'&&e.data.phase==='turn'&&e.tick>start).length<=1,true);
  assert.equal(outcome(st,a)?.data.outcome,'observed');assert.equal(visible(st,a),true);valid(st);
}
// Lifecycle: route fault injection after real Action adoption; no fabricated route success.
{
  const {st,a}=reset();delete st.objects.potA;place(st,a,13,2,'northEast');
  const candidate=options(st,a).find(x=>x.mode==='anchor');assert.ok(candidate);
  a.action=E.buildAction(a,candidate);assert.ok(a.action);E.ensureIntentForAction(st,a);
  const route=SP.planRoute;
  SP.planRoute=(world,actor,goal,...rest)=>actor===a&&SP.nodeSame(world,goal,candidate.targetTile)?{path:[],steps:[]}:route(world,actor,goal,...rest);
  try{
    for(let i=1;i<=5;i++){E.tick();assert.equal(a.action?.kind,'observeArea');assert.equal(a.action.wait,i);}
    E.tick();assert.equal(a.action,null);assert.equal(outcome(st,a)?.data.outcome,'routeUnavailable');
  }finally{SP.planRoute=route;}
  assert.equal(a.observationFailures.length,1);assert.equal(a.observationFailures[0].sourceId,candidate.sourceId);
  assert.ok(options(st,a).some(x=>x.mode==='local'));valid(st);
}
// Existing emergency preemption terminates an attempt without recording failure.
{
  const {st,a}=reset();place(st,a,13,2,'northEast');E.tick();assert.equal(a.action?.kind,'observeArea');
  a.needs.thirst=100;assert.ok(E.canDrinkResource(a,'water'));E.tick();
  assert.equal(a.action?.kind,'drinkWater');assert.deepEqual(a.observationFailures,[]);assert.equal(outcome(st,a),undefined);valid(st);
}
// A missing cookware view cannot displace an independent, currently actionable
// logistics opportunity. Both normal and high-Hunger production decisions must
// preserve the observed carrier through the real storage inspection and supply.
for(const hunger of [65,100]){
  const {st,a}=reset({supplyOnly:true});place(st,a,13,2,'south');a.needs.hunger=hunger;
  assert.equal(E.physicalReplenishmentOption(st,a)?.id,'inspectContainer');
  assert.ok(E.containerInspectionTarget(st,a,'basketA'));
  const before=JSON.stringify(st);
  assert.deepEqual(E.equipmentObservationOptions(st,a),[]);
  assert.equal(JSON.stringify(st),before);
  E.tick();assert.equal(a.action?.kind,'inspectContainer');
  assert.ok(!st.thoughts[a.id].options.some(x=>x.id==='observeArea'));
  until(()=>!a.action);assert.equal(a.facing,'south');
  assert.ok(K.readContainer(st,a,'pantryA')?.fresh);
  assert.equal(E.physicalReplenishmentOption(st,a)?.id,'externalSupply');
  assert.deepEqual(E.equipmentObservationOptions(st,a),[]);
  E.tick();assert.equal(a.action?.kind,'externalSupply');
  assert.ok(!st.thoughts[a.id].options.some(x=>x.id==='observeArea'));
  assert.ok(E.currentDecisionEvidence(a)?.contributors.some(c=>c.key==='containerFoodShortage'));
  assert.deepEqual(a.observationFailures,[]);valid(st);
}
// U1: real private cargo inspection, independently legal unload, real initial
// adoption and transfer. The explicit prior=[] query isolates observation's
// own opportunity before the new admission guard; it is not a decision override.
function unloadingWitness(){
  const {st,a}=reset({supplyOnly:true,cargo:true});
  place(st,a,13,2,'south');
  assert.ok(E.containerInspectionTarget(st,a,'basketA'));
  const inspect={id:'inspectContainer',sourceId:'basketA',observedTick:st.tick};
  a.action=E.buildAction(a,inspect);assert.ok(a.action);E.ensureIntentForAction(st,a);
  until(()=>!a.action);
  const knowledge=K.readContainer(st,a,'basketA');
  assert.ok(knowledge?.recentItems.some(x=>x.objectId==='unloadWitness'));
  assert.equal(st.causes[knowledge.sourceEventId]?.data?.actor,a.id);
  // Controlled later standing opportunity, preserving the real own inspection.
  let observation,unload;
  for(const pos of SP.interactionPositions(st,{kind:'furniture',id:'pantryA'},a,'default')){
    for(const facing of SimLocomotion.FACING_DIRECTIONS){
      place(st,a,pos.x,pos.y,facing);
      unload=(E.physicalUnloadingOption(st,a,{enumerate:true})||[]).find(x=>x.id==='transferContainedObjects'&&x.score>0);
      observation=options(st,a).find(x=>x.mode==='local');
      if(unload&&observation)break;
    }
    if(unload&&observation)break;
  }
  assert.ok(unload&&observation,'actual unload and equipment information opportunities must coexist');
  assert.deepEqual(K.readContainer(st,a,'basketA'),knowledge);
  return {st,a,unload,observation};
}
{
  const {st,a,unload,observation}=unloadingWitness();
  const tagged={...unload,decisionProviderId:'food.physicalUnloading'};
  const before=JSON.stringify(st);
  assert.deepEqual(E.equipmentObservationOptions(st,a,[tagged]),[]);
  assert.deepEqual(E.equipmentObservationOptions(st,a),[]);
  assert.equal(E.buildAction(a,observation),null,'builder must revalidate independent unload');
  assert.equal(JSON.stringify(st),before);
  // U2/U3: cargo inspection alone and nonpositive unload are not protection.
  // Fixture-only prior enumeration probes do not execute or mutate the world.
  // Real stale cargo admission from the existing authority, in a controlled
  // query-only time-boundary fixture (restore the tick before actual execution).
  const tick=st.tick;
  try{
    st.tick+=K.FRESH_TICKS;
    const stale=(E.physicalUnloadingOption(st,a,{enumerate:true})||[]).map(x=>({...x,decisionProviderId:'food.physicalUnloading'}));
    assert.ok(stale.some(x=>x.id==='inspectContainer'&&x.needChainScore.effect==='cargoInformation'));
    assert.ok(!stale.some(x=>x.id==='transferContainedObjects'));
    assert.ok(E.equipmentObservationOptions(st,a,stale).some(x=>x.mode==='local'));
    assert.ok(E.equipmentObservationOptions(st,a).some(x=>x.mode==='local'));
    assert.deepEqual(E.equipmentObservationOptions(st,a,[...stale,tagged]),[]);
  }finally{st.tick=tick;}
  assert.ok(E.equipmentObservationOptions(st,a,[{...tagged,score:0}]).some(x=>x.mode==='local'));
  st.reservations['object:basketA']='zhou';
  try{
    const current=(E.physicalUnloadingOption(st,a,{enumerate:true})||[]);
    assert.ok(!current.some(x=>x.id==='transferContainedObjects'&&x.score>0));
    assert.ok(E.equipmentObservationOptions(st,a,current.map(x=>({...x,decisionProviderId:'food.physicalUnloading'}))).some(x=>x.mode==='local'));
  }finally{delete st.reservations['object:basketA'];}
  assert.equal(JSON.stringify(st),before);
  Object.assign(a.needs,{hunger:100,thirst:0,fatigue:0,sleepNeed:0,social:0});
  E.tick();
  assert.equal(a.action?.kind,'transferContainedObjects');
  assert.equal(a.action.autonomous,true);
  assert.ok(!st.thoughts[a.id].options.some(x=>x.id==='observeArea'));
  assert.equal(E.currentDecisionEvidence(a)?.action.sourceId,'basketA');
  until(()=>st.objects.unloadWitness.containedBy==='pantryA',240);
  assert.ok(st.events.some(e=>e.data?.action==='objectContainerTransfer'&&e.data.actor===a.id));
  valid(st);
}
// U5: with the same legal unload and missing equipment, other needs still
// compete normally; a legitimate sleep opportunity may win.
{
  const {st,a}=unloadingWitness();
  Object.assign(a.needs,{hunger:25,thirst:0,fatigue:20,sleepNeed:90,social:0});
  assert.ok((E.physicalUnloadingOption(st,a,{enumerate:true})||[]).some(x=>x.id==='transferContainedObjects'&&x.score>0));
  E.tick();
  assert.ok(st.thoughts[a.id].options.some(x=>x.id==='transferContainedObjects'&&x.score>0));
  assert.ok(!st.thoughts[a.id].options.some(x=>x.id==='observeArea'));
  assert.equal(a.action?.kind,'sleep');
  valid(st);
}
console.log('Current equipment observation: production W1/W2/W3, hidden evidence, retry, interruption and independent supply/unloading: ok');
