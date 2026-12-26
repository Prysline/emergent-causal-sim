// Supply quantity: one normal autonomous trip restocks towards six whole Ingredients.
import assert from 'node:assert/strict';
import {loadProductionBefore} from './helpers/production-loader.mjs';
import {removeFurniture} from './helpers/remove-furniture.mjs';
globalThis.window=globalThis;
loadProductionBefore('src/ui/core.js');
const A=SimWorldAuthoring,W=SimWorld,E=SimEngine,SP=SimSpatial,K=SimContainerKnowledge,I=SimIngredient,V=SimValidator,P=SimPerception;
const SOURCE='externalIngredientSupplyA',PANTRY='pantryA',BASKETS=['basketA','basketSmallA'];
const UNIT=SimObjectStorageVolume.physicalVolumeCubicMeters(I.createIngredientObject({id:'sample',typeId:'A',containedBy:'x'}));
let doc;
E.configureResetStateSource('food-supply-quantity',seed=>W.createInitialStateFromAuthoring(doc,seed));
const events=(st,kind)=>Object.values(st.causes).filter(e=>e.data?.action===kind);
const ingredients=st=>Object.values(st.objects).filter(o=>I.hasIngredient(o));
const valid=st=>assert.deepEqual(V.validateState(st).issues,[]);
function until(predicate,label,limit=200){
  for(let i=0;i<limit;i++){if(predicate())return;E.tick();}
  assert.fail(label+' not reached in '+limit+' ticks');
}
// One resident, one storage, no initial food; every decision below is the normal one.
// `fits` sets how many whole Ingredients each carrier can hold.
function reset({units=10,fits=null}={}){
  doc=A.cloneAuthoring(A.DEFAULT_WORLD_AUTHORING);
  for(const id of ['readyMealF0','ingredientA1','potA'])delete doc.entities.objects[id];
  removeFurniture(doc,'bookshelfA');
  doc.offMapIngredientSources[SOURCE].availableUnits=units;
  if(fits!=null)for(const id of BASKETS)doc.entities.objects[id].objectStorage.capacityCubicMeters=UNIT*(fits+.5);
  assert.deepEqual(A.validateAuthoring(doc).errors,[]);
  E.reset(20261220);
  const st=E.getState(),a=st.agents.zhen;
  for(const other of Object.values(st.agents))if(other!==a)other.offMap=true;
  Object.assign(a.needs,{hunger:65,thirst:0,fatigue:0,sleepNeed:0,social:0});a.action=null;a.activeIntent=null;
  const basket=SP.objectPosition(st,'basketA');
  const ready=SP.interactionPositions(st,{kind:'furniture',id:PANTRY},a,'default').some(position=>{
    if(position.x===basket.x&&position.y===basket.y)return false;
    a.position={...position};a.facing=P.directionToward(a.position,basket);
    return E.inspectContainedObjects(a,PANTRY)&&E.containerInspectionTarget(st,a,'basketA');
  });
  assert.ok(ready,'pantry contact with a visible reachable basket');
  until(()=>!!K.readContainer(st,a,PANTRY)?.fresh,'own pantry inspection',60);
  return {st,a,source:st.offMapIngredientSources[SOURCE]};
}
const trips=(st,a)=>(E.physicalReplenishmentOption(st,a,null,{enumerate:true})||[]).filter(x=>x.id==='externalSupply');
const returned=st=>events(st,'physicalIngredientSupplyReturn')[0]?.data;
const goHome=st=>until(()=>!!returned(st),'return');

{ // Full trip: six units, one Event each, conserved, all stored by the same Intent.
  const {st,a,source}=reset(),choice=trips(st,a)[0];
  assert.equal(choice.unitLimit,6);
  assert.equal(choice.decisionContributors.find(c=>c.key==='ingredientStockShortfall')?.value,6);
  // Hidden live stock and live source stock never change the choice or its quantity.
  const clean=JSON.stringify(trips(st,a));
  source.availableUnits=1;
  st.objects.hidden=I.createIngredientObject({id:'hidden',typeId:'A',containedBy:PANTRY});
  assert.equal(JSON.stringify(trips(st,a)),clean);
  assert.equal(E.buildAction(a,choice)?.unitLimit,6);
  source.availableUnits=10;delete st.objects.hidden;
  assert.equal(E.buildAction(a,{...choice,unitLimit:7}),null,'the Builder admits only the evidenced quantity');
  until(()=>a.action?.kind==='externalSupply','normal supply decision',40);
  const intent=a.activeIntent.id;
  goHome(st);
  const ids=returned(st).ingredientIds;
  assert.equal(ids.length,6);assert.equal(new Set(ids).size,6);
  assert.equal(source.availableUnits,4);
  assert.equal(events(st,'physicalIngredientAcquired').length,6);
  assert.ok(ids.every(id=>st.objects[id].containedBy===returned(st).carrier));
  assert.equal(a.activeIntent.id,intent);
  assert.deepEqual(trips(st,a),[],'remembered cargo prevents another trip');
  until(()=>events(st,'objectContainerTransfer').length===2,'first two units stored');
  valid(st);
  // Interrupt unloading: the rest stays real cargo and is stored by a later normal decision.
  a.needs.thirst=100;
  const unloading=a.action;
  until(()=>a.action!==unloading,'unloading interrupted',30);
  const stored=events(st,'objectContainerTransfer').length;
  assert.ok(stored<6,'interrupted before finishing');
  assert.equal(ids.filter(id=>st.objects[id]?.containedBy===PANTRY).length,stored);
  assert.equal(ingredients(st).length,6,'nothing is lost by the interruption');
  a.needs.thirst=0;
  until(()=>ids.every(id=>st.objects[id]?.containedBy===PANTRY),'remaining units stored later',300);
  assert.equal(source.availableUnits,4);
  assert.equal(events(st,'physicalIngredientSupplyReturn').length,1,'remembered stock keeps the resident home');
  assert.deepEqual(trips(st,a),[]);
  valid(st);
}
{ // Smaller carriers reduce the quantity; not even one fitting unit means no trip.
  const {st,a,source}=reset({fits:3});
  const choices=trips(st,a);
  assert.ok(choices.length&&choices.every(x=>x.unitLimit===3));
  goHome(st);
  assert.equal(returned(st).ingredientIds.length,3);assert.equal(source.availableUnits,7);
  valid(st);
  const none=reset({fits:0});
  assert.deepEqual(trips(none.st,none.a),[]);
}
{ // Own fresh knowledge of other cargo in the carrier leaves less room.
  const {st,a}=reset({fits:8});
  const record=a.containerObservations.find(x=>x.containerId===PANTRY);
  const seen=volume=>{
    a.containerObservations=a.containerObservations.filter(x=>x.containerId!=='basketA');
    a.containerObservations.push({...structuredClone(record),containerId:'basketA',containerKind:'object',
      items:[{objectId:'cloth',ingredientTypeId:null,meal:false,volumeCubicMeters:volume,observedTick:st.tick}]});
    return trips(st,a).find(x=>x.carrierId==='basketA')?.unitLimit;
  };
  assert.equal(seen(UNIT*4),4);
  assert.equal(seen(UNIT*8),undefined,'a remembered full carrier is rejected');
}
{ // The source runs out midway: come home with what was obtained and remember it.
  const {st,a,source}=reset({units:3});
  assert.equal(trips(st,a)[0].unitLimit,6);
  goHome(st);
  assert.equal(returned(st).ingredientIds.length,3);assert.equal(source.availableUnits,0);
  assert.equal(a.offMapIngredientExperiences.find(x=>x.sourceId===SOURCE)?.status,'exhausted');
  valid(st);
}
for(const [need,value] of [['fatigue',89],['thirst',95]]){ // A needs limit midway also ends with partial cargo.
  const {st,a,source}=reset();
  until(()=>events(st,'physicalIngredientAcquired').length===2,'two units acquired');
  a.needs[need]=value;
  goHome(st);
  assert.equal(returned(st).ingredientIds.length,2,need);
  assert.equal(source.availableUnits,8);assert.equal(ingredients(st).length,2);
  assert.equal(a.offMap,false);assert.deepEqual(a.offMapIngredientExperiences.filter(x=>x.status==='exhausted'),[]);
  valid(st);
}
console.log('Food supply quantity: ok');
