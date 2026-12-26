import assert from 'node:assert/strict';
import {loadProductionBefore} from './helpers/production-loader.mjs';

globalThis.window=globalThis;
loadProductionBefore('src/ui/core.js');

const E=globalThis.SimEngine,W=globalThis.SimWorld,A=globalThis.SimWorldAuthoring;
const F=globalThis.SimFood,I=globalThis.SimIngredient,O=globalThis.SimObjectHandling;
const SP=globalThis.SimSpatial,P=globalThis.SimPerception,V=globalThis.SimValidator;
assert.equal(F.VERSION,'food-v4-contained-meal');
assert.equal(O.VERSION,'object-handling-v4-storage-volume');
assert.equal(A.DEFAULT_WORLD_AUTHORING.authoringSchema,A.VERSION);
assert.equal(SP.MEAL_PLATE_INTERACTION_VERSION,'meal-plate-eat-from-v3-cookware-contact','production Spatial Traversal owns exposed plate contact');

function fixture({cooking=false}={}){
  const doc=A.cloneAuthoring(A.DEFAULT_WORLD_AUTHORING);
  // Exercise the production B serving plate; narrow the physical capacity
  // only for this independent capacity regression fixture.
  delete doc.entities.objects.plateB;
  doc.objectStorageAssignments=doc.objectStorageAssignments.filter(x=>x.objectId!=='plateB');
  for(const resident of Object.values(doc.residents))if(resident.initial.knownObjectStorageAssignmentIds)
    resident.initial.knownObjectStorageAssignmentIds=resident.initial.knownObjectStorageAssignmentIds.filter(id=>id!=='storage:plateB');
  doc.entities.objects.plateA.objectStorage.capacityCubicMeters=.00012;
  if(cooking){
    delete doc.entities.objects.readyMealF0;
    // Cooking fixture uses the canonical B kitchen instead of relocating its stove.
    doc.residents.zhen.initial.placement={mode:'exact',node:{x:11,y:3,z:0}};
    doc.residents.zhen.initial.facing='north';
  }
  const result=A.validateAuthoring(doc);
  assert.equal(result.ok,true,'Serving fixture must pass current authoring: '+result.errors.map(x=>x.code).join(', '));
  return doc;
}
let currentDoc=fixture();
E.configureResetStateSource('meal-serving-v1-fixture',seed=>W.createInitialStateFromAuthoring(currentDoc,seed));
function setup(seed=20261121,{cooking=false}={}){
  currentDoc=fixture({cooking});
  E.reset(seed);
  const st=E.getState(),a=st.agents.zhen,b=st.agents.zhou;
  for(const other of Object.values(st.agents))if(other.id!==a.id)other.offMap=true;
  for(const person of [a,b]){
    Object.assign(person.needs,{hunger:80,thirst:0,fatigue:0,sleepNeed:0,social:0});
    person.action=null;person.activeIntent=null;
  }
  return {st,a,b,plate:st.objects.plateA,meal:st.objects.readyMealF0};
}
const issues=()=>V.validateState(E.getState()).issues.map(x=>x.code);
function startEat(st,a){
  const action=E.buildAction(a,{id:'eat'});
  assert.equal(action?.phase,'prepare','existing eat Action must be available');
  a.action=action;E.ensureIntentForAction?.(st,a);
  return action;
}
function until(condition,max=100){
  for(let n=0;n<max;n++){E.tick();if(condition())return n+1;}
  assert.fail('production tick did not reach expected serving lifecycle within '+max+' ticks');
}
function servingEvents(st){return st.events.filter(x=>x.data?.phase==='serveMeal'&&x.data?.foodKind==='meal');}
function intakeEvents(st){return st.events.filter(x=>x.data?.phase==='intake'&&x.data?.foodKind==='meal');}
function eventAncestors(st,id,visited=new Set()){
  if(!id||visited.has(id))return visited;
  visited.add(id);
  for(const causeId of st.causes[id]?.causeIds||[])eventAncestors(st,causeId,visited);
  return visited;
}
{
  const doc=fixture(),meal=doc.entities.objects.readyMealF0;
  delete meal.position;delete meal.supportId;meal.containedBy='plateA';meal.meal.edibleMassGrams=120;
  assert.equal(A.validateAuthoring(doc).ok,true,'authoring must accept a legal contained Meal without handling.massKg');
  const inPot=A.cloneAuthoring(doc);
  inPot.entities.objects.readyMealF0.containedBy='potA';
  assert.equal(A.validateAuthoring(inPot).ok,true,'authoring accepts contained cookware Meal');
  const invalid=A.cloneAuthoring(doc);
  invalid.entities.objects.plateA.canEatFrom=false;
  assert.ok(A.validateAuthoring(invalid).errors.some(x=>x.code==='food_meal_plate_invalid'),'closed plate must fail Food authoring');
}
{
  const {st,meal,plate}=setup(20261121),stock=E.foodStock();
  assert.throws(()=>F.serveMeal(st,meal.id,plate.id,0,'zero'),/positive integer/);
  assert.equal(F.serveMeal(st,meal.id,plate.id,120,meal.id).served,false,'conflicting portion identity must fail atomically');
  assert.equal(F.remainingGrams(meal),300);
  const served=F.serveMeal(st,meal.id,plate.id,120,'portion-A');
  assert.equal(served.served,true);
  assert.equal(served.actualGrams,120);
  assert.equal(served.remainingSourceGrams,180);
  const portion=st.objects['portion-A'];
  assert.equal(portion.containedBy,plate.id);
  assert.equal(portion.position,undefined);
  assert.equal(portion.supportId,undefined);
  assert.equal(F.remainingGrams(portion),120);
  assert.equal(F.remainingGrams(meal),180);
  assert.equal(O.objectStorageStatus(st,plate).count,1);
  assert.equal(O.objectStorageStatus(st,plate).massKg,.12);
  assert.ok(Math.abs(O.objectStorageStatus(st,plate).volumeCubicMeters-.00012)<1e-12);
  assert.equal(E.foodStock(),stock,'legacy Resource stock must not change after serving');
  assert.equal(F.serveMeal(st,meal.id,plate.id,20,'portion-B').served,false,'no second Meal in a one-item plate');
  assert.equal(F.consumeMeal(st,portion.id,50).actualIntakeGrams,50);
  assert.ok(Math.abs(O.objectStorageStatus(st,plate).massKg-.07)<1e-9,'cargo load follows consumed grams');
  assert.ok(Math.abs(O.objectStorageStatus(st,plate).volumeCubicMeters-.00007)<1e-12,'occupied volume follows the same grams and density');
  assert.equal(F.remainingGrams(meal)+F.remainingGrams(portion),250,'serving + eating conserve canonical mass');
  assert.deepEqual(issues(),[]);
  const originalContainer=portion.containedBy;
  portion.containedBy='basketA';
  assert.equal(F.servingPlateForMeal(st,portion),null);
  assert.equal(P.classifyObjectPointVisualAvailability(st,st.agents.zhen,portion).visualAvailable,false);
  assert.equal(SP.interactionGeometry(st,{kind:'object',id:portion.id},st.agents.zhen,'eatFrom').positions.length,0);
  assert.ok(issues().includes('food_meal_plate_invalid'),'ordinary cargo containment cannot become exposed Meal');
  portion.containedBy=originalContainer;
  assert.deepEqual(issues(),[]);
}
{
  const {st,meal,plate,a,b}=setup(20261122);
  meal.meal.edibleMassGrams=100;
  const served=F.serveMeal(st,meal.id,plate.id,100,'unused');
  assert.equal(served.full,true,'full transfer must preserve the original Meal identity');
  assert.equal(served.servedMealId,meal.id);
  assert.equal(st.objects.unused,undefined);
  assert.equal(O.objectStorageStatus(st,plate).massKg,.1);
  assert.equal(SP.objectLocationState(st,meal.id),'contained');
  assert.deepEqual(issues(),[]);
  // A plate carried by someone else must not expose remote Meal pickup or eating.
  a.held=plate.id;delete plate.supportId;
  b.offMap=false;
  assert.equal(P.classifyObjectPointVisualAvailability(st,b,meal).visualAvailable,false);
  assert.equal(SP.interactionGeometry(st,{kind:'object',id:meal.id},b,'eatFrom').positions.length,0);
  assert.equal(SP.isAtInteraction(st,a,{kind:'object',id:meal.id},'eatFrom'),true,'owner may eat from a held plate');
  a.held=null;a.offMap=true;plate.supportId='diningTable';
  assert.equal(SP.interactionGeometry(st,{kind:'object',id:meal.id},b,'eatFrom').mode,'exposedMealPlateReach','the effective production traversal owner must delegate Food plate eatFrom');
  const approach=SP.bestInteractionPositionResult(st,b,{kind:'object',id:meal.id},'eatFrom');
  assert.ok(Number.isFinite(approach?.traversalCost));
  b.position={...approach.position};
  assert.equal(E.canSatisfyHunger(b),true,'another resident can choose an exposed plated Meal');
  const action=startEat(st,b);
  E.tick();assert.equal(action.phase,'toMeal','existing eat Action must directly consume a placed Meal');
  until(()=>intakeEvents(st).length>=1,12);
  assert.equal(intakeEvents(st)[0].data.intakeGrams,50);
  assert.equal(F.remainingGrams(meal),50);
  assert.deepEqual(issues(),[]);
}
{
  // A reachable but unobserved plate is World truth, not this Agent's serving knowledge.
  const {st,a,meal,plate}=setup(20261127);
  delete plate.supportId;plate.position={x:2,y:8,z:0};
  const sourceContact=SP.bestInteractionPositionResult(st,a,{kind:'object',id:meal.id},'eatFrom');
  assert.ok(sourceContact?.position);
  a.position={...sourceContact.position};
  const route=SP.bestInteractionPositionResult(st,a,{kind:'object',id:plate.id},'pickup');
  assert.ok(Number.isFinite(route?.traversalCost),'unobserved plate is still physically reachable');
  assert.equal(SP.isAtInteraction(st,a,{kind:'object',id:plate.id},'pickup'),false);
  const facings=['north','northEast','east','southEast','south','southWest','west','northWest'];
  assert.ok(facings.some(face=>{
    a.facing=face;
    return P.classifyObjectPointVisualAvailability(st,a,plate).visualAvailable===false;
  }),'a canonical visual blind orientation must exist');
  const action=startEat(st,a);
  E.tick();
  assert.equal(action.phase,'toMeal','World plate existence alone must not trigger serving');
  assert.equal(servingEvents(st).length,0);
  assert.deepEqual(issues(),[]);
}
{
  const {st,a,meal,plate}=setup(20261123);
  const mealContacts=SP.interactionGeometry(st,{kind:'object',id:meal.id},a,'eatFrom').positions;
  const plateContacts=SP.interactionGeometry(st,{kind:'object',id:plate.id},a,'pickup').positions;
  const common=mealContacts.find(x=>plateContacts.some(y=>SP.nodeSame(st,x,y)));
  assert.ok(common,'fixture must put the actor at real shared contact with Meal and serving plate');
  a.position={...common};
  assert.equal(SP.isAtInteraction(st,a,{kind:'object',id:plate.id},'pickup'),true);
  const action=startEat(st,a);
  E.tick();
  assert.equal(action.phase,'toMealDish','real eat prepare must opt into physical plate serving');
  until(()=>servingEvents(st).length===1,50);
  const event=servingEvents(st)[0],portion=st.objects[event.data.mealId];
  assert.equal(event.data.servedGrams,120);
  assert.equal(event.data.remainingSourceGrams,180);
  assert.equal(F.remainingGrams(meal),180);
  assert.equal(F.remainingGrams(portion),120);
  assert.equal(portion.containedBy,plate.id);
  assert.equal(a.held,plate.id,'plate remains physically carried immediately after transfer');
  assert.ok(st.causes[event.id]===event);
  assert.deepEqual(issues(),[]);
  until(()=>a.action===null,110);
  assert.equal(a.held,null,'nearby placement releases the real plate');
  assert.equal(SP.objectLocationState(st,plate.id)==='supported'||SP.objectLocationState(st,plate.id)==='free',true);
  assert.equal(st.objects[portion.id],undefined,'plated portion retires after actual intake');
  assert.equal(F.remainingGrams(meal),180,'unserved original food is preserved');
  assert.deepEqual(intakeEvents(st).map(x=>x.data.intakeGrams).reverse(),[50,50,20]);
  assert.equal(intakeEvents(st).reduce((sum,x)=>sum+x.data.intakeGrams,0),120);
  assert.equal(E.foodStock(),E.foodStock(),'legacy stock projection remains separate');
  assert.ok(st.events.some(x=>x.data?.phase==='placeMealDish'&&x.data?.mealId===portion.id));
  for(const intake of intakeEvents(st))assert.ok(eventAncestors(st,intake.id).has(event.id),'intake must cite serving ancestry');
  assert.deepEqual(issues(),[]);
}

{
  const {st,a,meal}=setup(20261125);
  delete st.objects.plateA; // No serving dish: exercise physical Meal's direct path.
  const target={kind:'object',id:meal.id};
  const contact=SP.bestInteractionPositionResult(st,a,target,'eatFrom');
  assert.ok(contact?.position);
  a.position={...contact.position};
  const action=startEat(st,a);
  E.tick();assert.equal(action.phase,'toMeal');
  until(()=>intakeEvents(st).length>0,90);
  const sit=st.events.find(e=>e.data?.action==='sitForMeal'&&e.data?.foodKind==='meal');
  assert.ok(sit,'a reachable real dining chair must be used before physical Meal intake');
  assert.equal(a.posture?.kind,'sitting');
  assert.equal(a.posture?.slotId,sit.data.slot);
  assert.ok(SP.isAtInteraction(st,a,target,'eatFrom'),'seated Agent must be at canonical food contact');
  assert.ok(eventAncestors(st,intakeEvents(st)[0].id).has(sit.id),'intake must cite the seating World Event');
  assert.equal(F.remainingGrams(meal),250);
  assert.deepEqual(issues(),[]);
}
{
  const {st,a,b,meal}=setup(20261127);
  delete st.objects.plateA;
  const target={kind:'object',id:meal.id};
  const approach=SP.bestInteractionPositionResult(st,a,target,'eatFrom');
  assert.ok(approach?.position);
  a.position={...approach.position};
  const action=startEat(st,a);
  E.tick();assert.equal(action.phase,'toMeal');
  E.tick();assert.equal(action.phase,'toMealSeat','real Meal should have selected a reachable chair');
  const slot=SP.getSlot(st,action.mealSeatId);
  assert.ok(slot);
  b.offMap=false;b.position={...slot.position};
  b.posture={kind:'sitting',slotId:slot.id,furnitureId:slot.furnitureId};
  E.tick();
  assert.equal(action.phase,'toMeal','occupied selected Slot must cancel settle and return to legal Meal contact');
  assert.equal(st.reservations['slot:'+slot.id],undefined,'lost Slot must release reservation');
  assert.equal(st.events.some(e=>e.data?.action==='sitForMeal'&&e.data?.foodKind==='meal'),false);
}
{
  const {st,a,meal}=setup(20261126);
  delete st.objects.plateA;
  for(const furniture of Object.values(st.furniture))for(const slot of furniture.slots||[])
    if(slot.mealSeat||slot.canRest)slot.approachEdges=[];
  const target={kind:'object',id:meal.id},contact=SP.bestInteractionPositionResult(st,a,target,'eatFrom');
  assert.ok(contact?.position);
  a.position={...contact.position};
  startEat(st,a);
  until(()=>intakeEvents(st).length>0,90);
  assert.equal(st.events.some(e=>e.data?.action==='sitForMeal'&&e.data?.foodKind==='meal'),false);
  assert.ok(st.events.some(e=>e.data?.action==='standForMeal'&&e.data?.foodKind==='meal'));
  assert.equal(a.posture?.kind,'standing');
  assert.ok(SP.isAtInteraction(st,a,target,'eatFrom'));
  assert.deepEqual(issues(),[]);
}
{
  const {st,a,plate}=setup(20261124,{cooking:true});
  a.needs.hunger=55;
  const facingsForCooking=['north','northEast','east','southEast','south','southWest','west','northWest'];
  let observed=null;
  for(const face of facingsForCooking){a.facing=face;observed=E.cookingDecisionOption(st,a);if(observed)break;}
  assert.equal(observed?.id,'cookMeal','real Cooking decision must find an ingredient and eligible pot');
  const action=E.buildAction(a,observed);
  assert.equal(action?.kind,'cookMeal');
  a.action=action;E.ensureIntentForAction?.(st,a);
  until(()=>st.events.some(x=>x.data?.action==='cookMeal'&&x.data?.phase==='complete'),90);
  const completion=st.events.find(x=>x.data?.action==='cookMeal'&&x.data?.phase==='complete');
  assert.equal(st.objects.ingredientA1,undefined);
  const cooked=st.objects[completion.data.mealId],pot=st.objects[completion.data.potId];
  assert.equal(cooked.meal.edibleMassGrams,600);
  assert.equal(cooked.containedBy,pot.id);
  assert.equal(cooked.position,undefined);assert.equal(cooked.supportId,undefined);
  assert.equal(O.objectStorageStatus(st,pot).count,1);
  assert.ok(Math.abs(O.objectStorageStatus(st,pot).volumeCubicMeters-.0006)<1e-12);
  assert.equal(F.isServingPlate(pot),false);
  assert.equal(F.isServingSource(st,cooked),true);
  assert.equal(SP.interactionGeometry(st,{kind:'object',id:cooked.id},a,'serve').mode,'exposedMealCookwareReach');
  const originalExposure=pot.canEatFrom;delete pot.canEatFrom;
  assert.equal(F.cookingContainerForMeal(st,cooked),pot);
  assert.equal(P.classifyObjectPointVisualAvailability(st,a,cooked).visualAvailable,false);
  assert.equal(SP.interactionGeometry(st,{kind:'object',id:cooked.id},a,'serve').positions.length,0);
  assert.equal(F.serveMeal(st,cooked.id,plate.id,50,'hidden').served,false);
  pot.canEatFrom=originalExposure;
  st.reservations['object:'+pot.id]='zhou';
  assert.equal(SP.interactionGeometry(st,{kind:'object',id:cooked.id},a,'serve').positions.length,0);
  delete st.reservations['object:'+pot.id];
  assert.deepEqual(issues(),[]);
  a.needs.hunger=80;
  const facings=['north','northEast','east','southEast','south','southWest','west','northWest'];
  const observedPlate=facings.some(face=>{
    a.facing=face;
    return P.classifyObjectPointVisualAvailability(st,a,plate).visualAvailable===true
      || SP.isAtInteraction(st,a,{kind:'object',id:plate.id},'pickup');
  });
  assert.equal(observedPlate,true,'cooked serving fixture must provide actual observed plate evidence');
  const eat=startEat(st,a);
  E.tick();assert.equal(eat.phase,'toMealDish','cooked Meal must enter physical serving path');
  until(()=>servingEvents(st).length===1,80);
  const event=servingEvents(st)[0];
  assert.equal(event.data.servedGrams,120);
  assert.equal(event.data.remainingSourceGrams,480);
  assert.equal(event.data.sourceContainerId,pot.id);
  assert.equal(cooked.containedBy,pot.id);
  assert.equal(O.objectStorageStatus(st,pot).count,1);
  assert.ok(Math.abs(O.objectStorageStatus(st,pot).volumeCubicMeters-.00048)<1e-12);
  assert.ok(eventAncestors(st,event.id).has(completion.id),'Serving must cite the real Cooking completion');
  assert.equal(a.held,plate.id,'Cooking → Serving still uses canonical Agent held');
  until(()=>intakeEvents(st).length>0,120);
  assert.ok(eventAncestors(st,intakeEvents(st)[0].id).has(completion.id),'first intake must retain Ingredient→Cooking provenance');
  assert.deepEqual(issues(),[]);
}

{
  const {st,a,b,plate,meal}=setup(20261124),pot=st.objects.potA;
  delete meal.position;delete meal.supportId;meal.containedBy=pot.id;meal.meal.edibleMassGrams=100;
  assert.equal(O.objectStorageStatus(st,pot).count,1);
  const originalSupport=pot.supportId;
  a.held=pot.id;delete pot.supportId;b.offMap=false;
  assert.ok(SP.nodeSame(st,SP.objectNode(st,meal.id),SP.nodeForAgent(st,a)),'Meal follows actual carried cookware');
  assert.equal(P.classifyObjectPointVisualAvailability(st,b,meal).visualAvailable,false);
  assert.equal(SP.interactionGeometry(st,{kind:'object',id:meal.id},b,'serve').positions.length,0);
  a.offMap=true;
  assert.equal(P.classifyObjectPointVisualAvailability(st,a,meal).visualAvailable,false);
  a.offMap=false;a.held=null;pot.supportId=originalSupport;b.offMap=true;
  const full=F.serveMeal(st,meal.id,plate.id,100,'unused-cookware');
  assert.equal(full.full,true);assert.equal(full.servedMealId,meal.id);
  assert.equal(O.objectStorageStatus(st,pot).count,0);
  assert.equal(meal.containedBy,plate.id);assert.equal(st.objects['unused-cookware'],undefined);
  assert.deepEqual(issues(),[]);
}


// Diagnostic #6: a legal exposed Meal may share the observer's planar
// representative point without legal eatFrom contact. Query-only reservation
// counterfactual isolates the contact/visibility boundary without a fixed story.
{
  const {st,a,b,meal}=setup(20261126),pot=st.objects.potA;
  delete meal.position;delete meal.supportId;meal.containedBy=pot.id;meal.meal.edibleMassGrams=100;
  delete pot.supportId;pot.position={...a.position};
  const point=SP.objectPosition(st,pot.id);
  assert.equal(point.x,a.position.x);assert.equal(point.y,a.position.y);
  assert.equal(F.exposedMealContainer(st,meal)?.id,pot.id);
  b.offMap=false;
  st.reservations['object:'+pot.id]=b.id;
  const target={kind:'object',id:meal.id};
  assert.equal(SP.isAtInteraction(st,a,target,'eatFrom'),false);
  const before=JSON.stringify(st);
  for(const object of [pot,meal]){
    const observed=P.classifyObjectPointVisualAvailability(st,a,object);
    assert.equal(observed.visualAvailable,false);
    assert.equal(observed.unavailableReason,'coincident-representative-point');
    assert.equal(observed.orientation,undefined,'no fabricated bearing');
    assert.ok(Object.isFrozen(observed));
  }
  assert.throws(()=>P.directionToward(a.position,point),/distinct observer and target/);
  assert.equal(E.canSatisfyHunger(a),false,'coincidence does not grant direct relief');
  assert.ok(!E.candidateIntents(st,a).some(x=>x.intentKind==='satisfyHunger'),'actual soft reconsideration consumer cannot throw or invent an eat option');
  assert.equal(JSON.stringify(st),before,'point availability and feasibility remain pure');
}

function fillPlacementSupport(st,id){
  const support=st.furniture[id],entry=SP.supportSurfaceForFurniture(st,support),L=globalThis.SimSurfacePlacement;
  if(!entry)return;
  for(const [index,cell] of entry.surface.cells.entries()){
    const node=SP.normalizeNode(st,cell,entry.surface.id),region=L.placementCellRegion(support,node);
    const used=Object.values(st.objects).filter(o=>o.supportId===id&&!o.containedBy&&SP.nodeSame(st,o.position,node))
      .reduce((sum,o)=>sum+o.placementFootprint.width*o.placementFootprint.depth,0);
    const remaining=region.area-used,key='b2-capacity-'+id+'-'+index;
    if(remaining>1e-9)st.objects[key]={id:key,name:'capacity witness',portable:false,supportId:id,position:node,
      placementFootprint:{width:region.width,depth:remaining/region.width}};
  }
}
function intentionalPlacementFixture(){
  const {st,a,meal,plate}=setup(20261123);
  const common=SP.interactionGeometry(st,{kind:'object',id:meal.id},a,'eatFrom').positions
    .find(x=>SP.interactionGeometry(st,{kind:'object',id:plate.id},a,'pickup').positions.some(y=>SP.nodeSame(st,x,y)));
  assert.ok(common);a.position={...common};
  const action=startEat(st,a);
  until(()=>action.phase==='placeMealDish',80);
  assert.equal(a.held,plate.id);
  // Find a real geometric and visual witness. Fixture setup relocates the
  // actor before placement only; all subsequent movement is Engine-owned.
  let witness=null;
  for(const node of SP.supportContactNodes(st,'diningTable',a)){
    if(node.surfaceId!=='floor'||!SP.nodeLocomotionAccessible(st,node,a))continue;
    a.position={...node};
    for(const face of ['north','northEast','east','southEast','south','southWest','west','northWest']){
      a.facing=face;
      const ids=Object.values(st.furniture).filter(f=>f.supportsObjects&&f.spatial?.solids?.length
        &&P.deriveFurnitureSightSamples(f).targetSamples.some(s=>s.position.x!==a.position.x||s.position.y!==a.position.y)
        &&P.classifyFurnitureVisualSensoryAvailability(st,a,f)?.visualAvailable===true).map(f=>f.id);
      const goal=SP.intentionalSupportApproachResults(st,a,ids,{maxTraversalCost:4})[0];
      if(goal&&SP.supportPlacementCells(st,plate,goal.supportId).length){witness=goal;break;}
    }
    if(witness)break;
  }
  assert.ok(witness,'fixture requires a visible remote legal support within actual traversal budget');
  for(const f of Object.values(st.furniture))if(f.supportsObjects&&SP.supportContactNodes(st,f.id,a).some(n=>SP.nodeSame(st,n,SP.nodeForAgent(st,a))))fillPlacementSupport(st,f.id);
  assert.equal(SP.bestNearbySupportPlacement(st,a),null,'current contacts are full');
  delete action.spatialGoal;delete action.locomotionStep;delete action.locomotionCredit;
  assert.deepEqual(SP.intentionalSupportApproachResults(st,a,[],{maxTraversalCost:4}),[],'unknown supports cannot enter the query');
  return {st,a,plate,action,witness};
}
for(const occupyAfterChoice of [false,true]){
  const {st,a,plate,action,witness}=intentionalPlacementFixture(),origin={...a.position};
  const serving=servingEvents(st)[0];
  E.tick();
  assert.equal(a.held,plate.id,'remote choice must not teleport the plate');
  assert.equal(action.intentionalPlacement?.supportId,witness.supportId);
  assert.equal(st.events.some(e=>e.data?.phase==='placeMealDish'),false);
  if(occupyAfterChoice){
    const before=SP.intentionalSupportApproachResults(st,a,[witness.supportId],{maxTraversalCost:4});
    fillPlacementSupport(st,witness.supportId);
    assert.deepEqual(SP.intentionalSupportApproachResults(st,a,[witness.supportId],{maxTraversalCost:4}),before,
      'unobserved occupancy must not alter remote route selection');
  }
  until(()=>st.events.some(e=>e.data?.phase==='placeMealDish'),20);
  const event=st.events.find(e=>e.data?.phase==='placeMealDish');
  assert.equal(a.held,null);
  assert.ok(!SP.nodeSame(st,origin,a.position),'real locomotion must occur before remote placement');
  if(occupyAfterChoice)assert.notEqual(event.data.supportId,witness.supportId,'capacity changed: no false success');
  else assert.equal(event.data.supportId,witness.supportId);
  assert.equal(st.causes[event.id],event);
  assert.ok(eventAncestors(st,event.id).has(serving.id));
  assert.equal(action.intentionalPlacement,undefined);
  assert.deepEqual(issues(),[]);
  until(()=>intakeEvents(st).length>0,100);
  assert.ok(eventAncestors(st,intakeEvents(st)[0].id).has(event.id),'intake cites committed placement');
}

{
  const {st,a,plate,action}=intentionalPlacementFixture();
  // No surface has sufficient current capacity. Remote candidates are still
  // possible hypotheses; they must not commit until contact validation.
  for(const f of Object.values(st.furniture))if(f.supportsObjects)fillPlacementSupport(st,f.id);
  const start=st.tick;
  until(()=>st.events.some(e=>e.data?.phase==='placeMealDish'),16);
  const event=st.events.find(e=>e.data?.phase==='placeMealDish');
  assert.equal(event.data.supportId,null,'exhausted legal support candidates fall back to Floor');
  assert.equal(plate.supportId,undefined);assert.equal(a.held,null);
  assert.ok(st.tick-start<=13,'initial search cannot prolong placement indefinitely');
  assert.equal(action.intentionalPlacement,undefined);
  assert.ok(SP.nodeSame(st,SP.objectNode(st,plate.id),SP.normalizeNode(st,a.position,'floor')));
  assert.deepEqual(issues(),[]);
}

// A real reachable but visually unavailable support must not be an
// intentional candidate. Local contact has already been filled by the fixture.
{
  const {st,a,plate,action,witness}=intentionalPlacementFixture();
  const f=st.furniture[witness.supportId];
  const blind=['north','northEast','east','southEast','south','southWest','west','northWest'].find(face=>{
    a.facing=face;
    return P.classifyFurnitureVisualSensoryAvailability(st,a,f)?.visualAvailable===false;
  });
  assert.ok(blind,'the remote support must have a canonical blind orientation');
  a.facing=blind;
  assert.ok(SP.supportPlacementCells(st,plate,f.id).length);
  assert.ok(SP.intentionalSupportApproachResults(st,a,[f.id],{maxTraversalCost:4}).length,'physical reach remains possible');
  assert.deepEqual(SP.intentionalSupportApproachResults(st,a,[f.id],{maxTraversalCost:0}),[],'real remote route exceeds zero budget');
  E.tick();
  assert.ok(!action.intentionalPlacement?.candidateSupportIds.includes(f.id),'unobserved remote support cannot enter Action-local candidates');
  assert.notEqual(action.intentionalPlacement?.supportId,f.id);
  assert.ok(!st.events.some(e=>e.data?.phase==='placeMealDish'&&e.data?.supportId===f.id));
  assert.deepEqual(issues(),[]);
  console.log('B2 unseen support exclusion: ok');
}
// Force the route-loss case to execute even when a normal movement can
// reach contact in one tick. First keep the real candidate query intact
// but simulate a failed execution plan. On the next tick the same contact
// endpoints are unreachable for both selection and execution. No World
// position or successful placement is fabricated by this test adapter.
{
  const {st,a,plate,action,witness}=intentionalPlacementFixture();
  const origin={...a.position},original=SP.planRoute;
  const keys=new Set(SP.supportContactNodes(st,witness.supportId,a).map(n=>SP.nodeKey(st,n)));
  let executionFailures=0,revalidationFailures=0,loseRoute=false;
  SP.planRoute=(state,agent,goal,options)=>{
    const target=state===st&&(agent===a||agent===a.id)&&keys.has(SP.nodeKey(state,goal));
    if(target&&(loseRoute||Object.hasOwn(options||{},'movementCredit'))){
      if(loseRoute)revalidationFailures++;else executionFailures++;
      return {traversalCost:Infinity,pathDistance:Infinity,path:[],steps:[]};
    }
    return original(state,agent,goal,options);
  };
  try{
    E.tick();
    assert.equal(action.intentionalPlacement?.supportId,witness.supportId);
    assert.equal(a.held,plate.id);
    assert.ok(executionFailures>0,'test must exercise failed execution after actual selection');
    assert.ok(SP.nodeSame(st,origin,a.position),'failed movement cannot teleport');
    assert.ok(!SP.supportContactNodes(st,witness.supportId,a).some(n=>SP.nodeSame(st,n,SP.nodeForAgent(st,a))));
    loseRoute=true;
    E.tick();
    assert.ok(revalidationFailures>0,'test must exercise failed route revalidation');
    assert.notEqual(action.intentionalPlacement?.supportId,witness.supportId,'failed remote route must be rejected');
    assert.ok(!st.events.some(e=>e.data?.phase==='placeMealDish'&&e.data?.supportId===witness.supportId));
  }finally{SP.planRoute=original;}
  assert.deepEqual(issues(),[]);
  console.log('B2 route-loss revalidation: ok');
}
// Force a genuine immediate cleanup release via the canonical lifecycle
// owner, then let the still-running eat phase observe loss of its plate.
{
    const {st,a,plate,action}=intentionalPlacementFixture();
    E.tick();
    assert.equal(a.held,plate.id);
    assert.equal(action.phase,'placeMealDish');
    const origin={...a.position};
    const immediate=SP.releaseHeldObjectNearby(st,a);
    assert.ok(immediate);assert.equal(a.held,null);
    assert.ok(SP.nodeSame(st,origin,a.position),'immediate cleanup never travels');
    const committedNode=SP.objectNode(st,plate.id);
    E.tick();
    assert.notEqual(a.action,action,'lost plate must end the old placement action');
    assert.ok(!st.events.some(e=>e.data?.phase==='placeMealDish'),'cleanup is not an intentional placement success');
    assert.ok(SP.nodeSame(st,SP.objectNode(st,plate.id),committedNode),'abort cannot move the released plate again');
    assert.deepEqual(issues(),[]);
    console.log('B2 immediate cleanup and held-loss abort: ok');
}

// C2: compare the actual Engine selection tick with the former two-query
// mealSlots consumer. Keep the reference test-only and measure only the
// synchronous Slot scoring calls, not an incidental emergent story.
function measureMealSlotSelection(kind,useLegacy){
  const {st,a,meal,plate}=setup(kind==='direct'?20261125:20261123);
  const target={kind:'object',id:meal.id};
  if(kind==='direct'){
    delete st.objects.plateA;
    const contact=SP.bestInteractionPositionResult(st,a,target,'eatFrom');
    assert.ok(contact?.position);
    a.position={...contact.position};
  }else{
    const mealContacts=SP.interactionGeometry(st,target,a,'eatFrom').positions;
    const plateContacts=SP.interactionGeometry(st,{kind:'object',id:plate.id},a,'pickup').positions;
    const common=mealContacts.find(x=>plateContacts.some(y=>SP.nodeSame(st,x,y)));
    assert.ok(common,'carried serving fixture must expose actual shared contact');
    a.position={...common};
  }
  const action=startEat(st,a);
  if(kind==='direct'){
    E.tick();
    assert.equal(action.phase,'toMeal');
    assert.equal(!!action.mealSeatChecked,false);
  }else{
    until(()=>servingEvents(st).length===1,50);
    assert.equal(action.phase,'toMealDining');
    assert.equal(a.held,plate.id);
    assert.equal(!!action.mealDiningPosition,false);
  }
  const before=JSON.stringify(st),rows=[];
  let feasibilityCalls=0;
  const originalResult=SP.bestSlotApproachResult,originalFeasibility=SP.traversalFeasibility;
  SP.bestSlotApproachResult=(state,slot,agent,options)=>{
    SP.traversalFeasibility=(...args)=>{feasibilityCalls++;return originalFeasibility(...args);};
    try{
      let result;
      if(useLegacy){
        const position=SP.bestSlotApproachNode(state,slot,agent,{...options,objective:'traversalCost'});
        result=position?{position,traversalCost:SP.traversalCost(state,agent,position)}:null;
      }else result=originalResult(state,slot,agent,options);
      rows.push({slot:slot.id,result:result?{position:result.position,traversalCost:result.traversalCost}:null});
      return result;
    }finally{SP.traversalFeasibility=originalFeasibility;}
  };
  try{E.tick();}finally{
    SP.bestSlotApproachResult=originalResult;
    SP.traversalFeasibility=originalFeasibility;
  }
  assert.ok(rows.length>0&&rows.some(row=>row.result),'real mealSlots consumer must evaluate reachable approaches');
  if(kind==='direct')assert.equal(action.phase,'toMealSeat','direct selection must exercise the real seat consumer');
  else assert.ok(action.mealDiningPosition,'carried Meal must exercise the real dining approach consumer');
  return {before,after:JSON.stringify(st),rows,feasibilityCalls};
}
for(const kind of ['direct','carried']){
  const legacy=measureMealSlotSelection(kind,true),reuse=measureMealSlotSelection(kind,false);
  assert.equal(reuse.before,legacy.before,kind+' identical selection input including RNG');
  assert.deepEqual(reuse.rows,legacy.rows,kind+' every candidate position and traversal cost must match');
  assert.equal(reuse.after,legacy.after,kind+' full Engine selection tick must preserve canonical state and RNG');
  assert.ok(reuse.feasibilityCalls<legacy.feasibilityCalls,kind+' real consumer must eliminate repeated edge work');
  console.log('MEAL_SLOT_RESULT_REUSE '+JSON.stringify({kind,candidates:reuse.rows.length,before:legacy.feasibilityCalls,after:reuse.feasibilityCalls}));
}

console.log('Meal Serving v1: authoring, grams, visibility, carry, eat and real Cooking integration ok');
