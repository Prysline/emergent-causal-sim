// R4-B1/B2: actual normal production decisions, no forced Action in autonomous cases.
import assert from 'node:assert/strict';
import {loadProductionBefore} from './helpers/production-loader.mjs';
import {removeFurniture} from './helpers/remove-furniture.mjs';

globalThis.window=globalThis;
loadProductionBefore('src/ui/core.js');
const A=SimWorldAuthoring,W=SimWorld,E=SimEngine,SP=SimSpatial,K=SimContainerKnowledge,I=SimIngredient,V=SimValidator;
const SOURCE='externalIngredientSupplyA',PANTRY='pantryA';
const defaultDoc=A.DEFAULT_WORLD_AUTHORING;
assert.deepEqual(defaultDoc.residents.zhen.initial.knownOffMapIngredientSourceIds,[SOURCE]);
assert.deepEqual(defaultDoc.residents.zhou.initial.knownOffMapIngredientSourceIds,[SOURCE]);
assert.equal(defaultDoc.residents.orange.initial.knownOffMapIngredientSourceIds,undefined);
assert.deepEqual(A.parseAuthoringJSON(A.serializeAuthoring(defaultDoc)).residents.zhen.initial.knownOffMapIngredientSourceIds,[SOURCE]);
for(const ids of [[SOURCE,SOURCE],['missing'],'wrong']){
  const doc=A.cloneAuthoring(defaultDoc);
  doc.residents.zhen.initial.knownOffMapIngredientSourceIds=ids;
  assert.ok(A.validateAuthoring(doc).errors.some(e=>e.code==='authoring_known_offmap_source_invalid'));
}
let authored;
E.configureResetStateSource('r4b-autonomous',seed=>W.createInitialStateFromAuthoring(authored,seed));
function quiet(a,hunger=65){
  Object.assign(a.needs,{hunger,thirst:0,fatigue:0,sleepNeed:0,social:0});
  a.action=null;a.activeIntent=null;
}
function reset(units=2,known=true,{multipleStorage=false}={}){
  authored=A.cloneAuthoring(defaultDoc);
  for(const id of ['readyMealF0','ingredientA1','potA'])delete authored.entities.objects[id];
  // A deliberately isolated one-storage scene for the supply lifecycle. The
  // separate multi-storage case retains the canonical B bookshelf and pantry.
  // Do not remove capabilities from a definition or falsify observations.
  if(!multipleStorage)removeFurniture(authored,'bookshelfA');
  authored.offMapIngredientSources[SOURCE].availableUnits=units;
  if(!known)authored.residents.zhen.initial.knownOffMapIngredientSourceIds=[];
  assert.equal(A.validateAuthoring(authored).ok,true);
  E.reset(20261203);
  const st=E.getState(),a=st.agents.zhen;
  for(const other of Object.values(st.agents))if(other!==a)other.offMap=true;
  quiet(a);
  const carrier=st.objects.basketA;
  const P=SimPerception,carrierPosition=SP.objectPosition(st,carrier.id);
  // Real coincident standing position is not necessarily a legal ground-pickup
  // contact. Query must be pure and must not ask Perception for undefined bearing.
  a.position={...carrierPosition};
  assert.equal(a.posture.kind,'standing');
  assert.equal(SP.isAtInteraction(st,a,{kind:'object',id:carrier.id},'pickup'),false);
  const coincidentBefore=JSON.stringify(st);
  assert.equal(E.containerInspectionTarget(st,a,carrier.id),null);
  assert.equal(JSON.stringify(st),coincidentBefore);
  // Keep the authored basket at its real location. Find an actual pantry contact
  // with distinct visible basket position and legal pickup route, not two
  // objects artificially sharing a representative point.
  let witness=false;
  for(const position of SP.interactionPositions(st,{kind:'furniture',id:PANTRY},a,'default')){
    if(position.x===carrierPosition.x&&position.y===carrierPosition.y)continue;
    a.position={...position};
    a.facing=P.directionToward(a.position,carrierPosition);
    if(E.inspectContainedObjects(a,PANTRY)&&E.containerInspectionTarget(st,a,carrier.id)){witness=true;break;}
  }
  assert.ok(witness,'fixture requires real pantry contact and distinct observed carrier with legal pickup route');
  return {st,a,carrier,source:st.offMapIngredientSources[SOURCE]};
}
function until(predicate,label,limit=180){
  for(let i=0;i<limit;i++){if(predicate())return;E.tick();}
  assert.fail(label+' not reached in '+limit+' real ticks');
}
const events=(st,kind)=>st.events.filter(e=>e.data?.action===kind);
function ancestors(st,id,seen=new Set()){
  if(!id||seen.has(id))return seen;
  seen.add(id);for(const cause of st.causes[id]?.causeIds||[])ancestors(st,cause,seen);return seen;
}
function inspectNormally(st,a){
  assert.deepEqual(a.containerObservations,[]);
  const before=JSON.stringify(st);
  assert.equal(E.physicalReplenishmentOption(st,a)?.id,'inspectContainer');
  assert.equal(JSON.stringify(st),before,'provider / inspection queries are pure');
  until(()=>!!K.readContainer(st,a,PANTRY),'normal actual container inspection',80);
  const observed=K.readContainer(st,a,PANTRY);
  assert.equal(observed.fresh,true);
  assert.deepEqual(observed.items,[]);
  assert.equal(st.causes[observed.sourceEventId].data.actor,a.id);
  assert.equal(st.causes[observed.sourceEventId].data.action,'inspectContainer');
  assert.deepEqual(st.agents.zhou.containerObservations,[],'no cross-agent observation write');
  assert.equal(K.readContainer({...st,tick:observed.observedTick+K.FRESH_TICKS},a,PANTRY).fresh,false);
  return observed;
}
// 3B: a fixed target is known independently of current content freshness.
function unseenPantry(st,a){
  const target={kind:'furniture',id:PANTRY},f=st.furniture[PANTRY],anchor=f.displayAt;
  for(let radius=1;radius<=5;radius++){
    for(let y=anchor.y-radius;y<=anchor.y+radius;y++)for(let x=anchor.x-radius;x<=anchor.x+radius;x++){
      if(Math.max(Math.abs(x-anchor.x),Math.abs(y-anchor.y))!==radius)continue;
      const node=SP.normalizeNode(st,{x,y,z:anchor.z||0},'floor');
      if(!node||!SP.nodeWalkable(st,node,a)||!SP.floorNodeFitsMode(st,node,a,'walk'))continue;
      a.position={...node};
      if(SP.isAtInteraction(st,a,target,'default')||!Number.isFinite(SP.bestInteractionPositionResult(st,a,target,'default')?.traversalCost))continue;
      const center=SimPerception.deriveFurnitureSightSamples(f).targetSamples[0].position;
      if(center.x===x&&center.y===y)continue;
      for(const facing of ['north','northEast','east','southEast','south','southWest','west','northWest']){
        a.facing=facing;
        if(SimPerception.classifyFurnitureVisualSensoryAvailability(st,a,f)?.visualAvailable)continue;
        return;
      }
    }
  }
  assert.fail('requires a genuinely unseen, reachable, non-contact fixed storage witness');
}
{
  const {st,a}=reset(2);
  unseenPantry(st,a);
  const origin={...a.position},assigned=[...a.knownObjectStorageAssignmentIds];
  assert.equal(E.inspectContainedObjects(a,PANTRY),null);
  assert.equal(K.readContainer(st,a,PANTRY),null);
  const before=JSON.stringify(st),choice=E.physicalReplenishmentOption(st,a);
  assert.equal(choice?.id,'inspectContainer');assert.equal(choice.sourceId,PANTRY);
  assert.ok(choice.decisionContributors.some(c=>c.kind==='knownStorageAssignment'&&c.assignmentId==='storage:ingredients'&&c.observedTick===undefined));
  assert.equal(JSON.stringify(st),before,'known location query is pure');
  st.objects.hidden3b=I.createIngredientObject({id:'hidden3b',typeId:'A',containedBy:PANTRY});
  assert.deepEqual(E.physicalReplenishmentOption(st,a),choice,'hidden content cannot affect inspection');
  delete st.objects.hidden3b;
  a.knownObjectStorageAssignmentIds=[];
  assert.equal(E.containerInspectionTarget(st,a,PANTRY),null);
  assert.equal(E.buildAction(a,choice),null,'builder cannot use a now-unknown unseen target');
  a.knownObjectStorageAssignmentIds=assigned;
  st.reservations['furniture:'+PANTRY]='zhou';
  assert.equal(E.containerInspectionTarget(st,a,PANTRY),null);
  delete st.reservations['furniture:'+PANTRY];
  until(()=>!!K.readContainer(st,a,PANTRY),'autonomous known fixed storage inspection',80);
  const record=K.readContainer(st,a,PANTRY);
  assert.ok(!SP.nodeSame(st,origin,SP.nodeForAgent(st,a)));
  assert.equal(st.causes[record.sourceEventId].data.actor,a.id);
  assert.equal(st.causes[record.sourceEventId].data.sourceId,PANTRY);
  assert.ok(record.fresh);assert.deepEqual(st.agents.zhou.containerObservations,[]);
  // Controlled time boundary after an actual inspection, not fabricated evidence.
  st.tick=record.observedTick+K.FRESH_TICKS-1;
  assert.equal(K.readContainer(st,a,PANTRY).fresh,true);
  st.tick++;
  assert.equal(K.readContainer(st,a,PANTRY).fresh,false);
  a.knownObjectStorageAssignmentIds=[];
  unseenPantry(st,a);
  const history=E.containerInspectionTarget(st,a,PANTRY);
  assert.equal(history?.evidence.key,'fixedStorageInspectionHistory');
  assert.equal(history.evidence.observedTick,record.observedTick);
  assert.equal(history.evidence.sourceEventId,record.sourceEventId);
  assert.equal(E.physicalReplenishmentOption(st,a)?.sourceId,PANTRY);
  const own=a.containerObservations;
  a.containerObservations=[];
  assert.equal(E.containerInspectionTarget(st,a,PANTRY),null,'World identity does not imply private knowledge');
  a.containerObservations=[{containerId:PANTRY,containerKind:'furniture',observedTick:null,sourceEventId:null,items:[]}];
  assert.equal(E.containerInspectionTarget(st,a,PANTRY),null,'partial transfer-only record is not location proof');
  a.containerObservations=own;
}
{
  const {st,a}=reset(2,false);
  assert.deepEqual(a.knownOffMapIngredientSourceIds,[]);
  assert.equal(E.physicalReplenishmentOption(st,a),null);
}
{
  // The real B layout has a second legitimate Object-containment furniture.
  // A first empty pantry observation is not evidence that every visible
  // reachable storage target has been inspected. Preserve normal exploration.
  const {st,a}=reset(2,true,{multipleStorage:true});
  inspectNormally(st,a);
  const unknown=Object.values(st.furniture).filter(f=>f.objectContainment===true&&!K.readContainer(st,a,f.id)?.fresh)
    .map(f=>E.containerInspectionTarget(st,a,f.id)).filter(Boolean);
  assert.ok(unknown.some(f=>f.id==='bookshelfA'),'multi-storage fixture must witness the other reachable storage');
  const choice=E.physicalReplenishmentOption(st,a);
  assert.equal(choice?.id,'inspectContainer');
  assert.ok(unknown.some(f=>f.id===choice.sourceId),'the next inspection must target another actually available unknown storage');
  assert.equal(K.readContainer(st,a,choice.sourceId),null,'candidate does not pre-observe contents');
  until(()=>events(st,'objectContainerTransfer').some(e=>e.data.actor===a.id&&e.data.destinationId===PANTRY),'intact B multiple-storage autonomous supply and unloading',320);
  assert.ok(events(st,'physicalIngredientSupplyReturn').some(e=>e.data.actor===a.id));
}
{
  const {st,a,source}=reset(2);
  assert.deepEqual(a.knownOffMapIngredientSourceIds,[SOURCE]);
  assert.deepEqual(st.agents.orange.knownOffMapIngredientSourceIds,[]);
  const observed=inspectNormally(st,a);
  const choice=E.physicalReplenishmentOption(st,a);
  assert.equal(choice?.id,'externalSupply','actual private shortage supports normal replenishment');
  assert.equal(choice.unitLimit,6);
  // Actual provider enumeration, not fabricated score inputs: at low positive
  // Hunger the same lawful source/carrier may be below the local score cutoff.
  const savedHunger=a.needs.hunger;
  a.needs.hunger=1;
  const low=(E.physicalReplenishmentOption(st,a,null,{enumerate:true})||[]).find(x=>x.id==='externalSupply'&&x.score===0);
  assert.ok(low,'legal supply enumeration includes a zero local-score leaf');
  assert.equal(E.physicalReplenishmentOption(st,a),null,'direct local query keeps its original cutoff');
  assert.equal(E.buildAction(a,low)?.mode,'physicalIngredient','builder revalidates selected legal identity, not local utility');
  const ranked=E.applyNeedDrivenIntentChains(st,a,[{...low,decisionProviderId:'food.physicalReplenishment',needChainRankGroup:'food.physicalReplenishment',needChainPositiveOnly:true}]);
  assert.deepEqual(ranked,[],'no downstream proof: original positive cutoff still applies');
  a.needs.hunger=savedHunger;
  const before=JSON.stringify(st);
  const built=E.buildAction(a,choice);assert.equal(built?.mode,'physicalIngredient');
  assert.equal(JSON.stringify(st),before,'builder revalidation cannot write observation or RNG');
  // A remote live source may have been consumed without this actor knowing.
  source.availableUnits=0;
  assert.deepEqual(E.physicalReplenishmentOption(st,a),choice);
  assert.equal(E.buildAction(a,choice)?.mode,'physicalIngredient');
  source.availableUnits=2;
  // Insert an unobserved hidden Ingredient; no private snapshot may be rewritten.
  st.objects.hiddenCounterfactual=I.createIngredientObject({id:'hiddenCounterfactual',typeId:'A',containedBy:PANTRY});
  assert.deepEqual(K.readContainer(st,a,PANTRY),observed);
  delete st.objects.hiddenCounterfactual;
  // Unknown remote cargo must not alter selection or builder admission. The
  // existing actual contact/pickup stage, not a planner oracle, rechecks it.
  assert.equal(SP.isAtInteraction(st,a,{kind:'object',id:choice.carrierId},'pickup'),false);
  st.objects.hiddenCarrierCounterfactual=I.createIngredientObject({id:'hiddenCarrierCounterfactual',typeId:'A',containedBy:choice.carrierId});
  assert.deepEqual(E.physicalReplenishmentOption(st,a),choice);
  assert.equal(E.buildAction(a,choice)?.mode,'physicalIngredient');
  assert.equal(K.readContainer(st,a,choice.carrierId),null);
  delete st.objects.hiddenCarrierCounterfactual;
  until(()=>a.action?.kind==='externalSupply','normal autonomous physical decision',40);
  const evidence=E.currentDecisionEvidence(a);
  assert.equal(evidence?.action.mode,'physicalIngredient');
  assert.equal(evidence.action.carrierId,a.action.carrierId);
  assert.equal(evidence.action.unitLimit,6);
  assert.ok(evidence.contributors.some(c=>c.key==='containerFoodShortage'&&c.sourceEventId===observed.sourceEventId));
  assert.ok(!evidence.contributors.some(c=>c.key==='supplyLow'));
  assert.ok(!st.objects.potA,'isolated logistics fixture has no cookware');
  assert.ok(!evidence.contributors.some(c=>c.kind==='needChain'),
    'known shortage and storage assignment alone cannot prove a path to a Meal; independent supply remains legal');
  const supplyIntent=a.activeIntent.id;
  until(()=>events(st,'physicalIngredientSupplyReturn').some(e=>e.data.actor===a.id),'autonomous acquisition and return');
  const result=events(st,'physicalIngredientSupplyReturn').find(e=>e.data.actor===a.id);
  assert.equal(result.data.ingredientIds.length,2);
  const item=st.objects[result.data.ingredientIds[0]];
  assert.equal(item.containedBy,result.data.carrier);
  assert.equal(source.availableUnits,0);
  assert.ok(ancestors(st,result.id).has(observed.sourceEventId),'causal inspection → exit → acquisition → return');
  assert.equal(a.offMap,false);assert.equal(a.held,result.data.carrier);
  assert.equal(a.action?.kind,'transferContainedObjects');
  assert.equal(a.activeIntent?.id,supplyIntent);
  assert.equal(E.currentDecisionEvidence(a)?.intentId,supplyIntent);
  assert.equal(E.currentDecisionEvidence(a)?.action.kind,'transferContainedObjects');
  assert.equal(E.currentDecisionEvidence(a)?.priorDecisionId,evidence.id);
  assert.ok(!E.currentDecisionEvidence(a).contributors.some(c=>c.kind==='needChain'),'return continuation is not a new need-chain evaluation');
  assert.equal(E.physicalReplenishmentOption(st,a),null,'returned own known cargo prevents immediate repeated supply');
  until(()=>item.containedBy===PANTRY,'autonomous unloading',180);
  const transfer=events(st,'objectContainerTransfer').find(e=>e.data.objectId===item.id);
  assert.ok(transfer&&ancestors(st,transfer.id).has(result.id));
  assert.ok(K.readContainer(st,a,PANTRY).items.some(x=>x.objectId===item.id));
  assert.deepEqual(st.agents.zhou.containerObservations,[]);
  assert.equal(st.supply.totalProduced,0);
  assert.deepEqual(V.validateState(st).issues,[]);
}
// R4-C2: high-Hunger admission and a controlled crossing during an
// actually adopted trip. Need stimuli are fixture inputs, never forced Actions.
for(const initialHunger of [65,100]){
  const {st,a,source}=reset(2);
  a.needs.hunger=initialHunger;
  if(initialHunger===100)assert.equal(E.physicalReplenishmentOption(st,a)?.id,'inspectContainer');
  const observed=inspectNormally(st,a),originalNeeds={...a.needs};
  for(const hunger of [94,95,100]){
    a.needs.hunger=hunger;
    const before=JSON.stringify(st),choice=E.physicalReplenishmentOption(st,a);
    assert.equal(choice?.id,'externalSupply','known shortage remains eligible at Hunger '+hunger);
    assert.equal(choice.unitLimit,6);
    assert.equal(E.buildAction(a,choice)?.autonomous,true);
    assert.equal(JSON.stringify(st),before,'high-Hunger provider/builder are pure');
  }
  for(const [key,threshold] of [['fatigue',88],['sleepNeed',96],['thirst',94]]){
    a.needs[key]=threshold;
    assert.equal(E.physicalSupplyNeedsTooHigh(a,{autonomousFoodRecovery:true}),false);
    a.needs[key]=threshold+1;
    assert.equal(E.physicalReplenishmentOption(st,a),null);
    a.needs[key]=originalNeeds[key];
  }
  Object.assign(a.needs,originalNeeds);
  until(()=>a.action?.kind==='externalSupply'&&a.action.autonomous&&a.held===a.action.carrierId&&!a.offMap,'R4-C2 normal autonomous pickup');
  const intentId=a.activeIntent.id,carrierId=a.held;
  if(initialHunger===100)assert.ok(a.needs.hunger>94);
  else {assert.ok(a.needs.hunger<=94);a.needs.hunger=95;}
  until(()=>a.offMap&&a.action?.phase==='work','Hunger crossing must not veto departure');
  a.needs.hunger=100;
  until(()=>events(st,'physicalIngredientAcquired').length===1,'high Hunger must not veto physical work');
  const acquired=events(st,'physicalIngredientAcquired')[0];
  assert.ok(ancestors(st,acquired.id).has(observed.sourceEventId));
  until(()=>events(st,'physicalIngredientSupplyReturn').length===1,'high Hunger return');
  assert.equal(a.offMap,false);
  assert.equal(a.held,carrierId);
  assert.equal(a.action?.kind,'transferContainedObjects');
  assert.equal(a.activeIntent.id,intentId);
  assert.equal(E.currentDecisionEvidence(a)?.action.kind,'transferContainedObjects');
  const item=st.objects[acquired.data.ingredientId],returned=events(st,'physicalIngredientSupplyReturn')[0];
  until(()=>item.containedBy===PANTRY,'high Hunger must not veto real unload');
  const transfer=events(st,'objectContainerTransfer').find(e=>e.data.objectId===item.id);
  assert.ok(transfer&&ancestors(st,transfer.id).has(returned.id));
  assert.equal(source.availableUnits,0);
  assert.equal(events(st,'physicalIngredientAcquired').length,2);
  assert.deepEqual(st.agents.zhou.containerObservations,[]);
  assert.equal(st.supply.totalProduced,0);
  assert.deepEqual(V.validateState(st).issues,[]);
}
{
  // A real autonomous decision may become unsuitable while the actor is still
  // indoors. Do not send a thirsty resident outside merely to return empty.
  const {st,a,source}=reset(2);
  inspectNormally(st,a);
  until(()=>a.action?.kind==='externalSupply'&&a.action.autonomous&&a.held===a.action.carrierId&&!a.offMap,'autonomous carrier pickup');
  const action=a.action,carrierId=a.held;
  const serial=source.nextSerial;
  a.needs.thirst=100; // controlled interruption stimulus, not a forced Action
  until(()=>a.action!==action,'safe indoor interruption',30);
  assert.equal(a.offMap,false);
  assert.equal(a.held,null);
  assert.ok(st.objects[carrierId],'original carrier remains canonical');
  assert.equal(source.availableUnits,2);
  assert.equal(source.nextSerial,serial);
  assert.equal(events(st,'physicalIngredientSupplyExit').length,0);
  assert.equal(events(st,'physicalIngredientAcquired').length,0);
  assert.equal(events(st,'physicalIngredientSourceExhausted').length,0);
  assert.ok(!Object.values(st.reservations).includes(a.id));
  assert.deepEqual(a.offMapIngredientExperiences,[]);
  assert.equal(E.physicalReplenishmentOption(st,a),null);
  assert.deepEqual(V.validateState(st).issues,[]);
}
{
  // Once outside, the same need pressure must use the canonical return path,
  // not replace an off-map Action with an indoor Action or invent exhaustion.
  const {st,a,source}=reset(2);
  inspectNormally(st,a);
  until(()=>a.offMap&&a.action?.autonomous&&a.action.phase==='work','autonomous departure');
  const carrierId=a.held;
  a.needs.thirst=100;
  until(()=>events(st,'physicalIngredientSupplyReturn').some(e=>e.data.actor===a.id),'need-driven physical return',40);
  assert.equal(a.offMap,false);
  assert.equal(a.held,null);
  assert.equal(source.availableUnits,2);
  assert.equal(events(st,'physicalIngredientAcquired').length,0);
  assert.equal(events(st,'physicalIngredientSourceExhausted').length,0);
  assert.deepEqual(a.offMapIngredientExperiences,[]);
  assert.equal(events(st,'physicalIngredientSupplyReturn')[0].data.carrier,carrierId);
  assert.deepEqual(V.validateState(st).issues,[]);
}
{
  const {st,a}=reset(0);
  inspectNormally(st,a);
  until(()=>events(st,'physicalIngredientSupplyReturn').some(e=>e.data.actor===a.id),'known source can actually be empty');
  assert.equal(events(st,'physicalIngredientAcquired').length,0);
  assert.equal(a.offMapIngredientExperiences.find(e=>e.sourceId===SOURCE)?.status,'exhausted');
  assert.deepEqual(st.agents.zhou.offMapIngredientExperiences,[]);
  assert.notEqual(E.physicalReplenishmentOption(st,a)?.id,'externalSupply');
  assert.deepEqual(V.validateState(st).issues,[]);
}
{
  // Focused execution contention: explicit R3 builds are allowed for this
  // separate fixture, not evidence of the autonomous decision above.
  authored=A.cloneAuthoring(defaultDoc);authored.offMapIngredientSources[SOURCE].availableUnits=1;
  E.reset(20261204);
  const st=E.getState();st.agents.orange.offMap=true;
  for(const [id,carrierId] of [['zhen','basketA'],['zhou','basketSmallA']]){
    const a=st.agents[id];quiet(a,0);a.position={...st.objects[carrierId].position};
    a.action=E.buildAction(a,{id:'externalSupply',mode:'physicalIngredient',sourceId:SOURCE,carrierId,unitLimit:1});
    assert.ok(a.action);E.ensureIntentForAction(st,a);
  }
  assert.ok(!V.validateState(st).issues.some(x=>x.code==='multiple_supply_workers'));
  until(()=>events(st,'physicalIngredientSupplyReturn').length===2,'two physical workers sharing finite source',220);
  assert.equal(st.offMapIngredientSources[SOURCE].availableUnits,0);
  assert.equal(events(st,'physicalIngredientAcquired').length,1);
  assert.equal(st.supply.totalProduced,0);
  assert.ok(!V.validateState(st).issues.some(x=>x.code==='multiple_supply_workers'||x.code==='object_double_held'||x.code==='physical_supply_cargo_invalid'));
}
console.log('Food R4-B1/B2 observed knowledge and autonomous physical supply: ok');
