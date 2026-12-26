// R4-A2: live production Cooking provider, Engine ticks and one canonical Object lifecycle.
import assert from 'node:assert/strict';
import {loadProductionBefore} from './helpers/production-loader.mjs';
import {removeFurniture} from './helpers/remove-furniture.mjs';

globalThis.window=globalThis;
loadProductionBefore('src/ui/core.js');
const A=globalThis.SimWorldAuthoring,W=globalThis.SimWorld,E=globalThis.SimEngine;
const SP=globalThis.SimSpatial,C=globalThis.SimFoodCooking,O=globalThis.SimObjectHandling,V=globalThis.SimValidator,F=globalThis.SimFood;
const ID='ingredientA1',PANTRY='pantryA',STATION='stoveA';
const facings=['north','northEast','east','southEast','south','southWest','west','northWest'];
let doc;
function fixture({empty=false,singleStorage=false}={}){
  const authored=JSON.parse(JSON.stringify(A.DEFAULT_WORLD_AUTHORING));
  delete authored.entities.objects.readyMealF0;
  const item=authored.entities.objects[ID];assert.ok(item);
  delete item.position;delete item.supportId;item.containedBy=PANTRY;
  if(empty)delete authored.entities.objects[ID];
  if(singleStorage)removeFurniture(authored,'bookshelfA');
  const report=A.validateAuthoring(authored);
  assert.equal(report.ok,true,JSON.stringify(report.errors));
  return authored;
}
E.configureResetStateSource('r4a2-pantry-access',seed=>W.createInitialStateFromAuthoring(doc,seed));
function reset({seed=20261125,...options}={}){
  doc=fixture(options);E.reset(seed);
  const st=E.getState(),a=st.agents.zhen;
  for(const other of Object.values(st.agents))if(other.id!==a.id)other.offMap=true;
  Object.assign(a.needs,{hunger:72,thirst:0,fatigue:0,sleepNeed:0,social:0});
  a.action=null;a.activeIntent=null;
  return {st,a};
}
const choiceFor=(st,a)=>E.pantryCookingDecisionOption(st,a);
const events=(st,kind)=>st.events.filter(e=>e.data?.action===kind);
const cooked=(st,id=ID)=>events(st,'cookMeal').filter(e=>e.data.phase==='complete'&&e.data.ingredientId===id);
const valid=(st)=>assert.deepEqual(V.validateState(st).issues,[],'runtime validation');
function localChoice(st,a){
  for(const position of SP.interactionPositions(st,{kind:'furniture',id:PANTRY},a,'default')){
    a.position={...position};
    for(const facing of facings){
      a.facing=facing;
      const option=choiceFor(st,a);
      if(option?.storageSourceId===PANTRY&&option.observed.storageContact)return option;
    }
  }
  assert.fail('fixture lacks an actual pantry/observed cooking equipment witness');
}
// Real initial decision rather than a forced Action: local observed cooking
// inherits motive, without creating a persistent goal or pre-relieving Hunger.
{
  const {st,a}=reset();
  const option=localChoice(st,a),before=a.needs.hunger;
  assert.equal(E.canSatisfyHunger(a),false);
  E.tick();
  assert.equal(a.action?.kind,'cookMeal');
  assert.equal(a.action?.storageSourceId,option.storageSourceId);
  const evidence=E.currentDecisionEvidence(a),motive=evidence?.contributors.find(c=>c.kind==='needChain');
  assert.equal(motive?.key,'hunger:satisfyHunger');assert.equal(motive.depth,1);assert.equal(motive.quality,1);
  assert.ok(motive.scoreDelta>0);assert.ok(a.needs.hunger>=before);
  assert.ok(motive.evidenceRefs.some(c=>c.key==='cookwareVisualAvailability'));
  assert.equal(a.activeIntent?.id,a.action.intentId);
  valid(st);
}
function start(st,a,option){
  a.action=E.buildAction(a,option);assert.ok(a.action);E.ensureIntentForAction(st,a);
}
function until(predicate,label,limit=240){
  for(let t=0;t<limit;t++){if(predicate())return;E.tick();}
  assert.fail(label+' not reached in '+limit+' real Engine ticks');
}
// Real observed downstream proof. Use the existing inspection Action to
// acquire private empty-pot knowledge, not a fabricated record or live stock.
{
  const {st,a}=reset({singleStorage:true}),P=SimPerception,K=SimContainerKnowledge;
  const pot=st.objects.potA;
  let location=null;
  for(const position of SP.interactionPositions(st,{kind:'furniture',id:PANTRY},a,'default')){
    a.position={...position};
    if(E.inspectContainedObjects(a,pot.id))continue;
    for(const facing of facings){
      a.facing=facing;
      const plan=choiceFor(st,a);
      if(plan?.storageSourceId===PANTRY&&plan.observed.storageContact&&plan.potId===pot.id&&E.containerInspectionTarget(st,a,'basketA')){
        location={position:{...a.position},facing};break;
      }
    }
    if(location)break;
  }
  assert.ok(location,'local pantry contact with visible but not locally inspected cookware and known carrier');
  // Counterfactual initial fixture: same lawful kitchen geometry, no initial
  // food. Remove the fixture ingredient before any Engine tick/observation.
  delete st.objects[ID];
  const inspection=()=>{
    const raw=(E.physicalReplenishmentOption(st,a,null,{enumerate:true})||[]).find(x=>x.id==='inspectContainer'&&x.sourceId===PANTRY);
    assert.ok(raw,'actual supply provider offers a legal pantry information leaf');
    return {...raw,decisionProviderId:'food.physicalReplenishment'};
  };
  const scored=option=>E.applyNeedDrivenIntentChains(st,a,[option])[0];
  a.needs.hunger=100;
  const unknown=inspection();
  assert.ok(!scored(unknown).decisionContributors.some(x=>x.kind==='needChain'),'visible cookware without own occupancy evidence is not a supported prerequisite');
  const contact=SP.bestInteractionPositionResult(st,a,{kind:'object',id:pot.id},'pickup');
  assert.ok(contact?.position);
  a.position={...contact.position};
  assert.ok(E.inspectContainedObjects(a,pot.id),'real pot pickup/contact witness');
  start(st,a,{id:'inspectContainer',sourceId:pot.id,observedTick:st.tick});
  until(()=>!a.action,'actual empty cookware inspection',20);
  const memory=K.readContainer(st,a,pot.id);
  assert.ok(memory?.fresh);assert.deepEqual(memory.items,[]);
  assert.equal(st.causes[memory.sourceEventId]?.data.actor,a.id);
  a.position={...location.position};a.facing=location.facing;a.needs.hunger=100;
  assert.equal(E.inspectContainedObjects(a,pot.id),null);
  const raw=inspection(),before=JSON.stringify(st),out=scored(raw);
  assert.equal(JSON.stringify(st),before,'proof query changes neither State nor RNG');
  const motive=out.decisionContributors.find(x=>x.kind==='needChain');
  assert.equal(motive?.quality,.75);assert.equal(motive.depth,3);assert.ok(motive.scoreDelta>0);
  const proof=motive.proof.flatMap(x=>x.evidenceRefs);
  assert.ok(proof.some(x=>x.key==='downstreamContainerObservation'&&x.sourceId===pot.id&&x.sourceEventId===memory.sourceEventId));
  assert.ok(proof.some(x=>x.key==='downstreamPrepSupport'));
  assert.ok(E.buildAction(a,out),'actual selected information target remains legal');
  // Hidden remote pot cargo cannot rewrite own empty observation or proof.
  st.objects.hiddenRecipeInput=SimIngredient.createIngredientObject({id:'hiddenRecipeInput',typeId:'A',containedBy:pot.id});
  assert.deepEqual(scored(raw),out);
  delete st.objects.hiddenRecipeInput;
  const capacity=pot.objectStorage.capacityCubicMeters;
  pot.objectStorage.capacityCubicMeters=.0001;
  assert.ok(!scored(raw).decisionContributors.some(x=>x.kind==='needChain'),'observed incompatible cookware capacity cannot justify uplift');
  pot.objectStorage.capacityCubicMeters=capacity;
  // Actual inspection commits the shortage; then the existing physical supply
  // provider can produce a supported physical leaf using the very same proof.
  start(st,a,out);
  until(()=>!a.action,'real pantry shortage inspection',20);
  const shortage=K.readContainer(st,a,PANTRY);
  assert.ok(shortage?.fresh);assert.deepEqual(shortage.items,[]);
  a.position={...location.position};a.facing=location.facing;
  Object.assign(a.needs,{hunger:100,thirst:0,fatigue:0,sleepNeed:0,social:0});
  const supply=(E.physicalReplenishmentOption(st,a,null,{enumerate:true})||[]).find(x=>x.id==='externalSupply');
  assert.ok(supply,'actual supply leaf after committed shortage');
  const boosted=scored({...supply,decisionProviderId:'food.physicalReplenishment'}),inherited=boosted.decisionContributors.find(x=>x.kind==='needChain');
  assert.equal(inherited?.quality,1);assert.equal(inherited.depth,3);assert.ok(inherited.scoreDelta>0);
  const suppliedProof=inherited.proof.flatMap(x=>x.evidenceRefs);
  assert.ok(suppliedProof.some(x=>x.kind==='knownStorageAssignment'&&x.key===x.assignmentId&&a.knownObjectStorageAssignmentIds.includes(x.assignmentId)),
    'downstream proof must cite an actual actor-known assignment by its canonical identity');
  assert.ok(suppliedProof.some(x=>x.key==='downstreamContainerObservation'&&x.sourceEventId===memory.sourceEventId));
  assert.equal(E.buildAction(a,boosted)?.mode,'physicalIngredient');
  a.knownObjectStorageAssignmentIds=[];
  assert.ok(!scored({...supply,decisionProviderId:'food.physicalReplenishment'}).decisionContributors.some(x=>x.kind==='needChain'));
  a.knownObjectStorageAssignmentIds=[...st.objectStorageAssignments.filter(x=>x.objectClass==='ingredient').map(x=>x.id)];
  E.tick();
  assert.equal(a.action?.kind,'externalSupply','actual initial decision adopts supported supply');
  assert.equal(E.currentDecisionEvidence(a)?.contributors.find(x=>x.kind==='needChain')?.quality,1);
  valid(st);
}
function ancestors(st,id,seen=new Set()){
  if(!id||seen.has(id))return seen;
  seen.add(id);for(const cause of st.causes[id]?.causeIds||[])ancestors(st,cause,seen);
  return seen;
}
{
  const {st,a}=reset();
  assert.equal(C.eligible(st,ID,STATION),null);
  assert.equal(O.containedObjects(st,PANTRY).some(o=>o.id===ID),true);
  const option=localChoice(st,a);
  assert.equal(option.id,'cookMeal');assert.equal(option.ingredientId,undefined,'no pre-inspection item claim');
  assert.equal(E.buildAction(a,{...option,ingredientId:ID}),null,'forged hidden child ID');
  assert.equal(E.buildAction(a,{...option,observed:{...option.observed,observedTick:st.tick-1}}),null,'stale evidence');
  start(st,a,option);
  const intentId=a.activeIntent.id;
  let held=false,staged=false;
  until(()=>{
    const item=st.objects[ID];
    if(a.held===ID){held=true;assert.ok(item&&!item.containedBy&&!item.supportId);}
    if(item?.supportId&&item.supportId!==STATION){
      staged=true;assert.equal(item.containedBy,undefined);assert.equal(item.supportId,option.sourceId);
      assert.equal(st.furniture[item.supportId]?.supportsObjects,true);
    }
    if(a.action?.kind==='cookMeal')assert.equal(a.activeIntent?.id,intentId,'same Intent');
    return cooked(st).length>0;
  },'pantry to cooked meal');
  assert.equal(held,true);assert.equal(staged,true);assert.equal(cooked(st).length,1);assert.equal(st.objects[ID],undefined);
  assert.ok(F.validMeal(st.objects[cooked(st)[0].data.mealId]));
  assert.equal(st.objects[cooked(st)[0].data.mealId].containedBy,cooked(st)[0].data.potId);
  const pickup=events(st,'takeContainerCargo').find(e=>e.data.objectId===ID&&e.data.from===PANTRY);
  const placement=events(st,'objectSupportPlacement').find(e=>e.data.objectId===ID);
  assert.ok(pickup&&placement);assert.equal(placement.data.supportId,option.sourceId);
  const chain=ancestors(st,cooked(st)[0].id);assert.ok(chain.has(pickup.id)&&chain.has(placement.id));
  assert.equal(st.causes[cooked(st)[0].id],cooked(st)[0]);valid(st);
}
{
  const {st,a}=reset({empty:true});
  for(const position of SP.interactionPositions(st,{kind:'furniture',id:PANTRY},a,'default')){
    a.position={...position};
    for(const facing of facings){a.facing=facing;assert.notEqual(choiceFor(st,a)?.storageSourceId,PANTRY);}
  }
  assert.equal(events(st,'takeContainerCargo').length,0);
}
{
  const {st,a}=reset();const option=localChoice(st,a);
  st.objects[option.potId].objectStorage.capacityCubicMeters=.0001;
  assert.equal(E.buildAction(a,option),null,'known local ingredient cannot fit the pinned pot');
  assert.equal(st.objects[ID].containedBy,PANTRY);assert.equal(a.held,null);assert.equal(cooked(st).length,0);valid(st);
}
{
  const {st,a}=reset();const option=localChoice(st,a);
  st.reservations['object:'+ID]='zhou';
  assert.equal(E.buildAction(a,option),null,'reserved child cannot be extracted');
  assert.equal(st.objects[ID].containedBy,PANTRY);assert.equal(a.held,null);
  delete st.reservations['object:'+ID];valid(st);
}
{
  const {st,a}=reset();const option=localChoice(st,a);
  start(st,a,option);until(()=>a.held===ID,'real pantry pickup');
  const before=JSON.stringify(st.objects[ID]);
  assert.equal(SP.releaseHeldObjectOnSupport(st,a,'not-a-furniture'),null);
  assert.equal(a.held,ID);assert.equal(JSON.stringify(st.objects[ID]),before);
  st.reservations['furniture:'+option.sourceId]='zhou';
  assert.equal(SP.releaseHeldObjectOnSupport(st,a,option.sourceId),null,'competing support reservation');
  assert.equal(JSON.stringify(st.objects[ID]),before);
  until(()=>!a.action,'interrupted carry');
  assert.ok(st.objects[ID]);assert.equal(cooked(st).length,0);assert.equal(a.held,null);
  assert.equal(Object.keys(st.objects).filter(id=>id===ID).length,1);
  delete st.reservations['furniture:'+option.sourceId];valid(st);
}
{
  const {st,a}=reset();localChoice(st,a);
  until(()=>a.action?.kind==='cookMeal'&&a.action.storageSourceId===PANTRY,'autonomous Cooking preparation',40);
  until(()=>cooked(st).length===1,'autonomous completion');valid(st);
}
// Capacity can change after extraction. The designated placement must not become a false success.
{
  const {st,a}=reset();const option=localChoice(st,a);
  start(st,a,option);until(()=>a.held===ID,'real pickup before capacity change');
  const support=st.furniture[option.sourceId],L=globalThis.SimSurfacePlacement;
  for(const [index,cell] of support.spatial.surfaces[0].cells.entries()){
    const node=SP.normalizeNode(st,cell,support.spatial.surfaces[0].id);
    const region=L.placementCellRegion(support,node),id='surface-blocker-'+index;
    const used=Object.values(st.objects).filter(o=>o.supportId===support.id&&!o.containedBy&&SP.nodeSame(st,o.position,node))
      .reduce((sum,o)=>sum+o.placementFootprint.width*o.placementFootprint.depth,0);
    const remaining=region.area-used;
    if(remaining>1e-9)st.objects[id]={id,name:'capacity witness',portable:false,supportId:support.id,position:node,
      placementFootprint:{width:region.width,depth:remaining/region.width}};
  }
  assert.equal(SP.supportPlacementCells(st,st.objects[ID],support.id).length,0);
  assert.equal(SP.releaseHeldObjectOnSupport(st,a,support.id),null);
  assert.equal(a.held,ID);
  until(()=>events(st,'abort').some(e=>e.data.reason==='指定檯面沒有足夠的合法放置空間'),'capacity rejection',240);
  assert.equal(events(st,'objectSupportPlacement').some(e=>e.data.objectId===ID),false);
  assert.equal(cooked(st).length,0);
  assert.ok(st.objects[ID]);
}
// Select an actual remote pantry view using canonical geometry and Perception.
function remoteChoice(st,a){
  const P=globalThis.SimPerception,target={kind:'furniture',id:PANTRY};
  const pantry=st.furniture[PANTRY],pot=st.objects.potA;
  const anchor=pantry.displayAt;
  for(let radius=1;radius<=4;radius++){
    for(let y=anchor.y-radius;y<=anchor.y+radius;y++)for(let x=anchor.x-radius;x<=anchor.x+radius;x++){
      if(Math.max(Math.abs(x-anchor.x),Math.abs(y-anchor.y))!==radius)continue;
      const node=SP.normalizeNode(st,{x,y,z:anchor.z||0},'floor');
      if(!node||!SP.nodeWalkable(st,node,a)||!SP.floorNodeFitsMode(st,node,a,'walk'))continue;
      a.position={...node};
      if(SP.isAtInteraction(st,a,target,'default')||!E.inspectContainedObjects||E.inspectContainedObjects(a,PANTRY)!==null)continue;
      const potPos=SP.objectPosition(st,pot.id);
      if(!potPos||(potPos.x===x&&potPos.y===y))continue;
      const center=P.deriveFurnitureSightSamples(pantry).targetSamples[0].position;
      if(center.x===x&&center.y===y)continue;
      for(const facing of facings){
        a.facing=facing;
        if(!P.classifyFurnitureVisualSensoryAvailability(st,a,pantry)?.visualAvailable||
          !P.classifyObjectPointVisualAvailability(st,a,pot)?.visualAvailable)continue;
        const option=choiceFor(st,a);
        if(option?.storageSourceId===PANTRY&&option.observed.storageContact===false)return option;
      }
    }
  }
  assert.fail('B fixture must contain an actual remote visible pantry/cookware witness');
}
{
  const {st,a}=reset();const option=remoteChoice(st,a);
  const item=st.objects[ID],origin={...a.position};
  assert.equal(E.inspectContainedObjects(a,PANTRY),null);
  assert.equal(E.stagingIngredientEligible(st,a,item,PANTRY,option.stationId,option.potId,option.sourceId),false);
  delete st.objects[ID];
  assert.deepEqual(choiceFor(st,a),option,'unknown remote contents cannot change the decision or evidence');
  st.objects[ID]=item;
  start(st,a,option);
  until(()=>a.held===ID,'remote inspection then actual pickup');
  assert.ok(!SP.nodeSame(st,origin,SP.nodeForAgent(st,a)),'the actor really approached storage');
  assert.ok(SP.isAtInteraction(st,a,{kind:'furniture',id:PANTRY},'default'),'actual contact at extraction');
  until(()=>cooked(st).length===1,'remote pantry cooking completion');valid(st);
}
{
  const {st,a}=reset();const option=localChoice(st,a);
  const manipulation=a.physical.manipulation,old=manipulation.handCapacity;
  manipulation.handCapacity=0;
  assert.equal(choiceFor(st,a),null,'zero manipulation capacity cannot start a pantry plan');
  assert.equal(E.buildAction(a,option),null);
  manipulation.handCapacity=old;valid(st);
}
// Cost boundary: even with a previously viable known source/support, no
// eligible cookware means no speculative Spatial route search for this provider.
{
  const {st,a}=reset();const option=localChoice(st,a);
  const pot=st.objects[option.potId];pot.cookingEligible=false;
  const originals={planRoute:SP.planRoute,bestInteractionPositionResult:SP.bestInteractionPositionResult,bestCandidateNodeResult:SP.bestCandidateNodeResult};
  const calls={planRoute:0,bestInteractionPositionResult:0,bestCandidateNodeResult:0};
  try{
    for(const key of Object.keys(originals))SP[key]=function(...args){calls[key]++;return originals[key].apply(this,args);};
    assert.equal(choiceFor(st,a),null,'no eligible cookware, no pantry plan');
    assert.deepEqual(calls,{planRoute:0,bestInteractionPositionResult:0,bestCandidateNodeResult:0},'impossible Cooking must not search routes');
  }finally{
    Object.assign(SP,originals);pot.cookingEligible=true;
  }
  assert.deepEqual(choiceFor(st,a),option,'fresh decision must recover with cookware restored');valid(st);
}
// Actual R3 acquisition -> R4-A1 transfer -> R4-A2 Cooking. No fabricated ingredient or transfer event.
{
  const {st,a}=reset({empty:true});
  Object.assign(a.needs,{hunger:0,thirst:0,fatigue:0,sleepNeed:0});
  a.position={...st.objects.basketSmallA.position};
  start(st,a,{id:'externalSupply',mode:'physicalIngredient',sourceId:'externalIngredientSupplyA',carrierId:'basketSmallA',unitLimit:1});
  until(()=>!a.action,'actual R3 supply return',360);
  const child=O.containedObjects(st,'basketSmallA')[0];assert.ok(child?.id.startsWith('ingredient:offmap:'));
  start(st,a,{id:'transferContainedObjects',sourceId:'basketSmallA',destinationId:PANTRY});
  until(()=>!a.action,'actual R4-A1 unload',360);
  assert.equal(st.objects[child.id].containedBy,PANTRY);
  const acquired=events(st,'physicalIngredientAcquired').find(e=>e.data.ingredientId===child.id);
  const transfer=events(st,'objectContainerTransfer').find(e=>e.data.objectId===child.id&&e.data.to===PANTRY);
  assert.ok(acquired&&transfer);
  Object.assign(a.needs,{hunger:65,thirst:0,fatigue:0,sleepNeed:0,social:0});
  const option=localChoice(st,a);start(st,a,option);
  until(()=>cooked(st,child.id).length===1,'actual acquired Ingredient Cooking');
  const chain=ancestors(st,cooked(st,child.id)[0].id);
  assert.ok(chain.has(acquired.id)&&chain.has(transfer.id),'actual acquisition and transfer ancestry');
  assert.equal(st.objects[child.id],undefined);valid(st);
}
// C: fill the selected preparation support before extraction, then use the real provider and tick lifecycle.
// The blocker is carried to the nearby dish rack, so use a seed without a random drop on that walk.
{
  const {st,a}=reset({seed:1});const option=localChoice(st,a),support=st.furniture[option.sourceId],L=globalThis.SimSurfacePlacement;
  const blocker=st.objects.cupA;
  const node=SP.normalizeNode(st,support.spatial.surfaces[0].cells[0],support.spatial.surfaces[0].id);
  const region=L.placementCellRegion(support,node);
  // Use the actual portable cup with a fixture footprint occupying the entire cell.
  assert.equal(support.spatial.surfaces[0].cells.length,1,'selected kitchen counter fixture');
  blocker.position={...node};blocker.supportId=support.id;delete blocker.containedBy;
  blocker.placementFootprint={width:region.width,depth:region.depth};
  assert.equal(SP.supportPlacementCells(st,st.objects[ID],support.id).length,0);
  assert.deepEqual(choiceFor(st,a),option,'remote actual capacity must not eliminate a compatible plan');
  start(st,a,option);const intentId=a.activeIntent.id;
  until(()=>events(st,'workspaceRelocate').length===1,'real workspace relocation');
  assert.equal(st.objects[ID].containedBy,PANTRY,'clear with empty hands before extracting ingredient');
  assert.equal(a.activeIntent.id,intentId);
  assert.equal(a.held,null);
  assert.ok(blocker.supportId!==support.id||!SP.nodeSame(st,blocker.position,node),'must not put blocker back in work cell');
  until(()=>cooked(st).length===1,'Cooking after clearing');
  const relocate=events(st,'workspaceRelocate')[0],pickup=events(st,'workspacePickup')[0],obstruction=events(st,'workspaceObstruction')[0];
  const chain=ancestors(st,cooked(st)[0].id);
  assert.ok(chain.has(relocate.id)&&chain.has(pickup.id)&&chain.has(obstruction.id));
  assert.equal(events(st,'workspaceRelocate').length,1,'stop once enough space exists');valid(st);
}
// A full work cell with a non-portable or reserved occupant cannot be cleared.
for(const mode of ['fixed','reserved']){
  const {st,a}=reset();const option=localChoice(st,a),support=st.furniture[option.sourceId],L=globalThis.SimSurfacePlacement;
  const node=SP.normalizeNode(st,support.spatial.surfaces[0].cells[0],support.spatial.surfaces[0].id),region=L.placementCellRegion(support,node);
  assert.equal(support.spatial.surfaces[0].cells.length,1);
  const blocker=mode==='fixed'?{id:'fixed-workspace-blocker',name:'fixed blocker',portable:false}:st.objects.cupA;
  Object.assign(blocker,{position:{...node},supportId:support.id,placementFootprint:{width:region.width,depth:region.depth}});
  st.objects[blocker.id]=blocker;
  if(mode==='reserved')st.reservations['object:'+blocker.id]='zhou';
  start(st,a,option);
  until(()=>!a.action,'unavailable blocker abort');
  assert.equal(events(st,'workspacePickup').length,0);
  assert.equal(events(st,'takeContainerCargo').length,0);
  assert.equal(blocker.supportId,support.id);
  assert.equal(st.objects[ID].containedBy,PANTRY);
  assert.equal(a.held,null);
  if(mode==='reserved'){assert.equal(st.reservations['object:'+blocker.id],'zhou');delete st.reservations['object:'+blocker.id];}
  valid(st);
}
// Multiple blockers must be moved one by one, not as a bulk position rewrite.
{
  const {st,a}=reset();st.objects[ID].placementFootprint={width:.6,depth:.6};
  const option=localChoice(st,a),support=st.furniture[option.sourceId],L=globalThis.SimSurfacePlacement;
  const node=SP.normalizeNode(st,support.spatial.surfaces[0].cells[0],support.spatial.surfaces[0].id),region=L.placementCellRegion(support,node);
  assert.equal(support.spatial.surfaces[0].cells.length,1);
  for(const id of ['cupA','cupB'])Object.assign(st.objects[id],{position:{...node},supportId:support.id,placementFootprint:{width:region.width,depth:region.depth/2}});
  assert.equal(SP.supportPlacementCells(st,st.objects[ID],support.id).length,0);
  start(st,a,option);
  until(()=>events(st,'workspaceRelocate').length===1,'first actual relocation');
  assert.equal(SP.supportPlacementCells(st,st.objects[ID],support.id).length,0,'one move is insufficient');
  assert.equal(st.objects[ID].containedBy,PANTRY);
  until(()=>events(st,'workspaceRelocate').length===2,'second actual relocation');
  assert.ok(SP.supportPlacementCells(st,st.objects[ID],support.id).length);
  assert.equal(st.objects[ID].containedBy,PANTRY);
  assert.equal(new Set(events(st,'workspaceRelocate').map(e=>e.data.objectId)).size,2);
  until(()=>cooked(st).length===1,'Cooking after two relocations');valid(st);
}
// If another world action frees the cell after selection but before pickup,
// the current Action must not move an unnecessary additional Object.
{
  const {st,a}=reset();const option=localChoice(st,a),support=st.furniture[option.sourceId],L=globalThis.SimSurfacePlacement;
  const node=SP.normalizeNode(st,support.spatial.surfaces[0].cells[0],support.spatial.surfaces[0].id),region=L.placementCellRegion(support,node),blocker=st.objects.cupA;
  const initialPosition={...blocker.position},initialSupport=blocker.supportId,initialFootprint={...blocker.placementFootprint};
  Object.assign(blocker,{position:{...node},supportId:support.id,placementFootprint:{width:region.width,depth:region.depth}});
  start(st,a,option);
  until(()=>a.action?.workspace?.blockerId===blocker.id,'blocker selection before pickup');
  // Fixture simulates a concurrent legal relocation, not the consumer implementation.
  blocker.position=initialPosition;blocker.placementFootprint=initialFootprint;
  if(initialSupport)blocker.supportId=initialSupport;else delete blocker.supportId;
  until(()=>cooked(st).length===1,'space freed before pickup');
  assert.equal(events(st,'workspacePickup').length,0);
  assert.equal(events(st,'workspaceRelocate').length,0);valid(st);
}
// Actual C emergency preemption after a realized relocation, while the second blocker is held.
{
  const {st,a}=reset();st.objects[ID].placementFootprint={width:.6,depth:.6};
  const option=localChoice(st,a),support=st.furniture[option.sourceId],L=globalThis.SimSurfacePlacement;
  const node=SP.normalizeNode(st,support.spatial.surfaces[0].cells[0],support.spatial.surfaces[0].id),region=L.placementCellRegion(support,node);
  for(const id of ['cupA','cupB'])Object.assign(st.objects[id],{position:{...node},supportId:support.id,placementFootprint:{width:region.width,depth:region.depth/2}});
  start(st,a,option);
  until(()=>events(st,'workspaceRelocate').length===1&&a.action?.workspace?.pickupEventId&&a.held===a.action.workspace.blockerId,'second blocker held after first actual relocation');
  const oldAction=a.action,first=events(st,'workspaceRelocate')[0],firstId=first.data.objectId,secondId=a.held;
  const firstNode=SP.objectNode(st,firstId),expected=SP.bestNearbySupportPlacement(st,a);
  const expectedNode=expected?.node||SP.normalizeNode(st,a.position,'floor');
  a.needs.thirst=99;E.tick();
  assert.ok(events(st,'intentPreempt').some(e=>e.data.priorActionKind==='cookMeal'&&e.data.emergencyNeed==='thirst'),'real emergency hook interrupts C');
  assert.notEqual(a.action,oldAction);
  assert.equal(a.held,null,'emergency releases the held blocker immediately');
  assert.ok(SP.nodeSame(st,SP.objectNode(st,secondId),expectedNode),'interruption uses ordinary release, not intentional movement');
  assert.ok(SP.nodeSame(st,SP.objectNode(st,firstId),firstNode),'no rollback of first relocation');
  assert.equal(events(st,'workspaceRelocate').length,1,'cleanup is not an intentional relocation');
  assert.equal(events(st,'takeContainerCargo').length,0);
  assert.equal(st.objects[ID].containedBy,PANTRY);
  assert.notEqual(st.reservations['object:'+secondId],a.id);
  assert.notEqual(st.reservations['object:'+ID],a.id);
  assert.notEqual(st.reservations['furniture:'+support.id],a.id);valid(st);
}
// Route loss after actual inspection, before workspace contact: fail closed with
// bounded wait, no remote obstruction event or food extraction.
{
  const {st,a}=reset();const option=localChoice(st,a);
  start(st,a,option);
  until(()=>a.action?.phase==='prepareWorkspace','actual inspected ingredient and remote workspace');
  const contacts=SP.supportContactNodes(st,option.sourceId,a);
  assert.ok(contacts.length&&!contacts.some(n=>SP.nodeSame(st,n,SP.nodeForAgent(st,a))),'remote prep witness');
  const keys=new Set(contacts.map(n=>SP.nodeKey(st,n))),original=SP.planRoute;
  let rejected=0;
  SP.planRoute=(state,agent,goal,options)=>{
    if(state===st&&(agent===a||agent===a.id)&&keys.has(SP.nodeKey(state,goal))){
      rejected++;return {traversalCost:Infinity,pathDistance:Infinity,path:[],steps:[]};
    }
    return original(state,agent,goal,options);
  };
  try{until(()=>!a.action,'unreachable workspace abort',16);}finally{SP.planRoute=original;}
  assert.ok(rejected>0,'real route loss exercised');
  assert.equal(events(st,'workspaceObstruction').length,0);
  assert.equal(events(st,'workspacePickup').length,0);
  assert.equal(events(st,'takeContainerCargo').length,0);
  assert.equal(st.objects[ID].containedBy,PANTRY);
  assert.equal(a.held,null);assert.notEqual(st.reservations['object:'+ID],a.id);valid(st);
}
console.log('R4-A2 real pantry pickup, targeted staging, Cooking and R3/R4-A1 provenance, workspace clearing: ok');

// A real initial decision with a legal pantry inspection opportunity and
// visible cookware, but no own empty-pot observation. No extra runtime
// query is made by the diagnostic to establish the missing prerequisite.
{
  const {st,a}=reset({singleStorage:true});
  const pot=st.objects.potA;
  let location=null;
  for(const position of SP.interactionPositions(st,{kind:'furniture',id:PANTRY},a,'default')){
    a.position={...position};
    if(E.inspectContainedObjects(a,pot.id))continue;
    for(const facing of facings){
      a.facing=facing;
      const plan=choiceFor(st,a);
      if(plan?.storageSourceId===PANTRY&&plan.observed.storageContact&&plan.potId===pot.id&&E.containerInspectionTarget(st,a,'basketA')){
        location={position:{...a.position},facing};break;
      }
    }
    if(location)break;
  }
  assert.ok(location);
  delete st.objects[ID];
  a.needs.hunger=100;
  const rows=[];
  E.setCandidateFeasibilityDiagnosticSink(row=>rows.push(row));
  try{E.tick();}finally{E.setCandidateFeasibilityDiagnosticSink(null);}
  const trace=rows.find(r=>r.actor===a.id);assert.ok(trace);
  const candidate=trace.events.find(e=>e.stage==='rawCandidates').candidates.find(c=>c.id==='inspectContainer'&&c.sourceId===PANTRY);
  assert.ok(candidate,'actual admitted pantry information leaf');
  assert.ok(trace.events.some(e=>e.stage==='foodEvidence'&&e.reason==='downstream.potOccupancyUnknown'&&e.potId===pot.id));
  assert.ok(trace.events.some(e=>e.stage==='downstreamProof'&&e.candidateRef===candidate.candidateRef&&e.availability==='unknown'));
  assert.ok(trace.events.some(e=>e.stage==='candidateDisposition'&&e.candidateRef===candidate.candidateRef&&e.uplift==='noUplift'));
  assert.equal(SimContainerKnowledge.readContainer(st,a,pot.id),null,'diagnostic cannot create private observation');
  valid(st);
}
console.log('Food candidate feasibility trace: actual missing cookware evidence distinguished from legal information candidate');

// Real preparation operation and private history; controlled next-meal fixture.
{
  const {st,a}=reset({singleStorage:true}),P=SimPerception,K=SimContainerKnowledge;
  st.objects.zzHistoryNext=SimIngredient.createIngredientObject({id:'zzHistoryNext',typeId:'A',containedBy:PANTRY});
  const first=localChoice(st,a);start(st,a,first);
  until(()=>cooked(st).length===1,'actual historical preparation');
  const placement=events(st,'objectSupportPlacement').find(e=>e.data.objectId===ID);
  assert.ok(placement);const prep=st.furniture[placement.data.supportId],pot=st.objects[first.potId];
  const memory=a.episodicMemories.find(m=>m.sourceEventId===placement.id);
  assert.equal(memory?.observed.actorId,a.id);assert.equal(memory.observedTick,placement.tick);
  const mealId=cooked(st)[0].data.mealId;
  assert.equal(F.consumeMeal(st,mealId,F.remainingGrams(st.objects[mealId])).retired,true);
  const contact=SP.bestInteractionPositionResult(st,a,{kind:'object',id:pot.id},'pickup');
  assert.ok(contact?.position);a.position={...contact.position};
  start(st,a,{id:'inspectContainer',sourceId:pot.id,observedTick:st.tick});
  until(()=>!a.action,'actual empty pot inspection',20);
  assert.ok(K.readContainer(st,a,pot.id)?.fresh);
  Object.assign(a.needs,{hunger:100,thirst:0,fatigue:0,sleepNeed:0,social:0});
  const choices=()=>E.pantryCookingDecisionOption(st,a,{enumerate:true})||[];
  const historical=()=>choices().find(c=>c.sourceId===prep.id&&c.observed.prepHistoryEventId===placement.id);
  const center=P.deriveFurnitureSightSamples(prep).targetSamples[0].position;
  let plan=null,remotePlan=null,localView=null,remoteView=null;
  const nodes=[...SP.interactionPositions(st,{kind:'furniture',id:PANTRY},a,'default'),...Object.values(st.map.tiles).filter(t=>Math.max(Math.abs(t.x-center.x),Math.abs(t.y-center.y))<=4)];
  for(const position of nodes){
    const node=SP.normalizeNode(st,position,'floor');
    if(!node||!SP.nodeWalkable(st,node,a)||!SP.floorNodeFitsMode(st,node,a,'walk')||(node.x===center.x&&node.y===center.y))continue;
    a.position={...node};
    if(SP.isAtInteraction(st,a,{kind:'furniture',id:prep.id},'default'))continue;
    const potPos=SP.objectPosition(st,pot.id);if(node.x===potPos.x&&node.y===potPos.y)continue;
    for(const facing of facings){
      a.facing=facing;
      if(P.classifyFurnitureVisualSensoryAvailability(st,a,prep)?.visualAvailable||!P.classifyObjectPointVisualAvailability(st,a,pot)?.visualAvailable)continue;
      const candidate=historical();if(!candidate)continue;
      if(candidate.observed.storageContact&&!plan){plan=candidate;localView={position:{...a.position},facing};}
      if(!candidate.observed.storageContact&&!remotePlan){remotePlan=candidate;remoteView={position:{...a.position},facing};}
      if(plan&&remotePlan)break;
    }
    if(plan&&remotePlan)break;
  }
  assert.ok(plan,'reachable unseen preparation support with visible cookware and real history');
  assert.ok(remotePlan,'actual remote pantry plan with historical preparation support');
  a.position=localView.position;a.facing=localView.facing;
  const before=JSON.stringify(st);assert.deepEqual(historical(),plan);assert.equal(JSON.stringify(st),before);
  assert.equal(plan.decisionContributors.find(c=>c.key==='fixedPreparationOperationHistory')?.sourceEventId,placement.id);
  assert.ok(E.buildAction(a,plan));
  assert.equal(E.buildAction(a,{...plan,observed:{...plan.observed,prepHistoryEventId:'forged'}}),null);
  const memories=a.episodicMemories;a.episodicMemories=memories.filter(m=>m!==memory);
  assert.equal(historical(),undefined);assert.equal(E.buildAction(a,plan),null);
  a.episodicMemories=memories;
  delete st.causes[placement.id];assert.equal(historical(),undefined);assert.equal(E.buildAction(a,plan),null);st.causes[placement.id]=placement;
  const actor=placement.data.actor;placement.data.actor='zhou';assert.equal(historical(),undefined);placement.data.actor=actor;
  prep.passageYielding={};assert.equal(historical(),undefined);delete prep.passageYielding;
  st.reservations['furniture:'+prep.id]='zhou';assert.equal(historical(),undefined);delete st.reservations['furniture:'+prep.id];
  a.position=remoteView.position;a.facing=remoteView.facing;
  const remote={...remotePlan,decisionProviderId:'food.cooking'};
  assert.equal(remote.needChainScore.information,true);
  const boosted=E.applyNeedDrivenIntentChains(st,a,[remote])[0];
  assert.ok(boosted.decisionContributors.some(c=>c.kind==='needChain'&&c.proof.some(n=>n.evidenceRefs.some(r=>r.key==='fixedPreparationOperationHistory'&&r.sourceEventId===placement.id))),'downstream proof cites history, not a current observation');
  a.position=localView.position;a.facing=localView.facing;
  while(Number(st.events[0].id.slice(1))<399)E.addEvent('prune boundary fixture','system');
  assert.ok(st.causes[placement.id]);assert.ok(!st.events.some(e=>e.id===placement.id));
  E.tick();
  const selected=E.currentDecisionEvidence(a);
  assert.equal(a.action?.kind,'cookMeal');assert.equal(a.action.sourceId,prep.id);
  assert.ok(selected?.contributors.some(c=>c.key==='fixedPreparationOperationHistory'&&c.sourceEventId===placement.id));
  assert.ok(st.causes[placement.id],'selected history survives provisional event prune');
  assert.ok(st.events.some(e=>e.id==='e400'&&e.data.planLifecycle==='initialProvisional'));
  valid(st);
}
console.log('Known fixed preparation history: real placement, private evidence, builder, downstream proof and provisional adoption: ok');
