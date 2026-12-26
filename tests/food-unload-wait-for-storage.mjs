// A resident coming home with Ingredients keeps carrying them and waits while the storage place is busy.
import assert from 'node:assert/strict';
import {loadProductionBefore} from './helpers/production-loader.mjs';
import {removeFurniture} from './helpers/remove-furniture.mjs';
globalThis.window=globalThis;
loadProductionBefore('src/ui/core.js');
const A=SimWorldAuthoring,W=SimWorld,E=SimEngine,SP=SimSpatial,K=SimContainerKnowledge,I=SimIngredient,V=SimValidator,P=SimPerception;
const PANTRY='pantryA',KEY='furniture:'+PANTRY,WAIT=20;
const UNIT=SimObjectStorageVolume.physicalVolumeCubicMeters(I.createIngredientObject({id:'sample',typeId:'A',containedBy:'x'}));
let doc;
E.configureResetStateSource('unload-wait',seed=>W.createInitialStateFromAuthoring(doc,seed));
const events=(st,kind)=>Object.values(st.causes).filter(e=>e.data?.action===kind);
const valid=st=>assert.deepEqual(V.validateState(st).issues,[]);

// One resident makes a normal supply trip for two units. While `busy()` holds,
// another resident owns the pantry reservation; nobody stands in the way.
function comeHome(){
  doc=A.cloneAuthoring(A.DEFAULT_WORLD_AUTHORING);
  for(const id of ['readyMealF0','ingredientA1','potA'])delete doc.entities.objects[id];
  removeFurniture(doc,'bookshelfA');
  for(const id of ['basketA','basketSmallA'])doc.entities.objects[id].objectStorage.capacityCubicMeters=UNIT*2.5;
  E.reset(20261220);
  const st=E.getState(),a=st.agents.zhen;
  for(const other of Object.values(st.agents))if(other!==a)other.offMap=true;
  Object.assign(a.needs,{hunger:65,thirst:0,fatigue:0,sleepNeed:0,social:0});a.action=null;a.activeIntent=null;
  const basket=SP.objectPosition(st,'basketA');
  assert.ok(SP.interactionPositions(st,{kind:'furniture',id:PANTRY},a,'default').some(position=>{
    if(position.x===basket.x&&position.y===basket.y)return false;
    a.position={...position};a.facing=P.directionToward(a.position,basket);
    return E.inspectContainedObjects(a,PANTRY)&&E.containerInspectionTarget(st,a,'basketA');
  }),'pantry contact with a visible reachable basket');
  const run={st,a,busy:()=>false};
  run.tick=()=>{
    if(run.busy())st.reservations[KEY]='zhou';else if(st.reservations[KEY]==='zhou')delete st.reservations[KEY];
    E.tick();
  };
  run.until=(predicate,label,limit=240)=>{
    for(let i=0;i<limit;i++){if(predicate())return;run.tick();}
    assert.fail(label+' not reached in '+limit+' ticks');
  };
  run.until(()=>a.offMap,'supply trip');
  run.busy=()=>true;
  run.until(()=>events(st,'physicalIngredientSupplyReturn').length,'return home');
  const home=events(st,'physicalIngredientSupplyReturn')[0].data;
  run.carrier=home.carrier;run.cargo=home.ingredientIds;
  assert.equal(run.cargo.length,2);
  run.carrying=()=>a.action?.kind==='transferContainedObjects'&&a.held===run.carrier;
  run.atPantry=()=>SP.isAtInteraction(st,a,{kind:'furniture',id:PANTRY},'default');
  run.stored=()=>run.cargo.every(id=>st.objects[id].containedBy===PANTRY);
  assert.ok(run.carrying(),'a busy pantry does not end the way home');
  assert.equal(st.reservations[KEY],'zhou');
  return run;
}

{ // Briefly busy: carry the basket there, wait, then unload within the same Action.
  const run=comeHome(),{st,a}=run,action=a.action,intent=a.activeIntent.id;
  run.until(run.atPantry,'arrival at the busy pantry',60);
  for(let i=0;i<WAIT-5;i++){run.tick();assert.equal(a.action,action);assert.equal(a.held,run.carrier);assert.equal(st.reservations[KEY],'zhou');}
  assert.equal(events(st,'objectContainerTransfer').length,0,'nothing is stored while someone else uses the pantry');
  valid(st);
  run.busy=()=>false;
  run.until(run.stored,'unloading after the wait',60);
  assert.equal(events(st,'objectContainerTransfer').length,2);
  assert.equal(a.activeIntent?.id??intent,intent);
  valid(st);
}
{ // Busy for too long: give up after the limit, leave the basket nearby, and finish it later.
  const run=comeHome(),{st,a}=run,action=a.action;
  run.until(run.atPantry,'arrival at the busy pantry',60);
  const arrived=st.tick;
  run.until(()=>a.action!==action,'the wait ends',WAIT+5);
  assert.ok(Math.abs(st.tick-arrived-WAIT)<=1,'waited '+(st.tick-arrived)+' ticks');
  assert.notEqual(a.held,run.carrier);
  assert.ok(run.cargo.every(id=>st.objects[id].containedBy===run.carrier),'the cargo stays in the basket');
  assert.ok(!Object.values(st.reservations).includes(a.id)||a.action,'the ended Action keeps no reservation');
  assert.equal(st.reservations[KEY],'zhou');
  valid(st);
  run.busy=()=>false;
  Object.assign(a.needs,{thirst:0,fatigue:0,sleepNeed:0});
  run.until(run.stored,'a later normal decision unloads the basket',300);
  valid(st);
}
{ // The other resident stands on every access cell: that also counts as waiting, not as a dead end.
  const run=comeHome(),{st,a}=run,action=a.action,saved={};
  for(const name of ['bestInteractionPositionResult','bestInteractionPosition']){
    saved[name]=SP[name];
    SP[name]=(state,actor,target,...rest)=>actor===a&&target?.id===PANTRY?null:saved[name](state,actor,target,...rest);
  }
  for(let i=0;i<WAIT-5;i++){run.tick();assert.equal(a.action,action);assert.equal(a.held,run.carrier);}
  Object.assign(SP,saved);run.busy=()=>false;
  run.until(run.stored,'unloading after the access cell is free',60);
  assert.equal(events(st,'objectContainerTransfer').length,2);
  valid(st);
}
for(const [need,value] of [['thirst',95],['fatigue',89],['sleepNeed',97]]){ // An urgent need ends both the walk and the wait.
  for(const waiting of [false,true]){
    const run=comeHome(),{st,a}=run,action=a.action;
    if(waiting)run.until(run.atPantry,'arrival at the busy pantry',60);
    else assert.ok(!run.atPantry());
    a.needs[need]=value;
    run.until(()=>a.action!==action,need+' ends the unloading',3);
    assert.notEqual(a.held,run.carrier);
    assert.ok(run.cargo.every(id=>st.objects[id].containedBy===run.carrier));
    assert.notEqual(st.reservations['object:'+run.carrier],a.id);
    valid(st);
  }
}
{ // Only a carried basket may head for a busy pantry; a placed one is not picked up for it.
  const run=comeHome(),{st,a}=run;
  a.needs.thirst=100;run.until(()=>a.held!==run.carrier,'basket put down',3);
  a.needs.thirst=0;a.action=null;a.activeIntent=null;a.posture={kind:'standing'};
  const basket=SP.objectPosition(st,run.carrier);delete st.reservations[KEY];
  assert.ok(SP.interactionPositions(st,{kind:'furniture',id:PANTRY},a,'default').some(position=>{
    if(position.x===basket.x&&position.y===basket.y)return false;
    a.position={...position};a.facing=P.directionToward(a.position,basket);
    return E.physicalUnloadingOption(st,a)?.id==='transferContainedObjects';
  }),'the placed basket is a normal unloading choice');
  st.reservations[KEY]='zhou';assert.equal(E.physicalUnloadingOption(st,a),null);
}
console.log('Unloading waits for a busy storage place: ok');
