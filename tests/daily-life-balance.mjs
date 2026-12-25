import assert from 'node:assert/strict';
import {loadProductionBefore} from './helpers/production-loader.mjs';
globalThis.window=globalThis;
loadProductionBefore('src/ui/core.js');
const E=SimEngine,W=SimWorld,F=SimFood,I=SimIngredient,A=SimWorldAuthoring,V=SimValidator,SOURCE='externalIngredientSupplyA';
const reset=(seed=20261224)=>{E.reset(seed);const st=E.getState();return {st,a:st.agents.zhen,cat:Object.values(st.agents).find(x=>x.kind==='cat'),source:st.offMapIngredientSources[SOURCE]};};

{ // Clock and Meal calibration.
  assert.equal(W.TIME.MINUTES_PER_TICK,1);assert.equal(W.TIME.TICKS_PER_DAY,1440);
  assert.equal(F.hungerReliefForGrams(F.STANDARD_SERVING_MASS_GRAMS),60);
  assert.equal(I.TYPES.A.defaultMassGrams,2*F.STANDARD_SERVING_MASS_GRAMS);
}
{ // Physiological start thresholds; social contact has none.
  const {a,cat}=reset(),{hunger,thirst}=E.NEED_START_THRESHOLDS;
  a.needs.hunger=hunger-.01;assert.equal(E.baseUtilityForAction(a,'eat'),0);
  a.needs.hunger=hunger;assert.ok(E.baseUtilityForAction(a,'eat')>0);
  a.needs.thirst=thirst-.01;assert.equal(E.baseUtilityForAction(a,'drinkWater'),0);
  a.needs.thirst=thirst;assert.ok(E.baseUtilityForAction(a,'drinkWater')>0);
  cat.needs.thirst=thirst-1;assert.ok(E.baseUtilityForAction(cat,'drinkWater')>0,'the Thirst threshold is Human only');
  a.needs.social=0;assert.ok(E.baseUtilityForAction(a,'petAnimal')>0,'petting stays possible without social need');
}
{ // Midnight refill raises stock to the daily amount, once, and never lowers it.
  const {st,source}=reset();
  assert.equal(source.dailyRestockUnits,6);
  for(const a of Object.values(st.agents))a.offMap=true;
  source.availableUnits=0;st.minute=1438;E.tick();assert.equal(source.availableUnits,0);
  E.tick();assert.equal(st.minute,0);assert.equal(source.availableUnits,6);
  source.availableUnits=9;st.minute=1439;E.tick();assert.equal(source.availableUnits,9);
  delete source.dailyRestockUnits;source.availableUnits=0;st.minute=1439;E.tick();assert.equal(source.availableUnits,0,'a source without daily refill stays finite');
  const doc=A.cloneAuthoring(A.DEFAULT_WORLD_AUTHORING);delete doc.offMapIngredientSources[SOURCE].dailyRestockUnits;
  assert.equal(A.validateAuthoring(doc).ok,true);
  for(const bad of [0,-1,1.5,'6',null]){doc.offMapIngredientSources[SOURCE].dailyRestockUnits=bad;assert.equal(A.validateAuthoring(doc).ok,false);}
}
{ // A past tick belongs to today until midnight.
  assert.equal(W.TIME.isToday({tick:100,minute:30},70),true);
  assert.equal(W.TIME.isToday({tick:100,minute:30},69),false);
}
{ // Human sleep schedule: about eight hours, starting late in the evening.
  const {a,cat}=reset(),p=E.sleepProfile(a);
  assert.equal(p.sleepNeedRecoveryPerTick,W.TIME.ratePerTick(.30));
  assert.equal(p.sleepOpportunityThreshold,85);assert.equal(p.phaseOffsetMinutes,160);
  assert.equal(E.sleepProfile(cat).phaseOffsetMinutes,0,'cats keep their schedule');
  a.traits.circadianPhaseOffsetMinutes=-60;assert.equal(E.sleepProfile(a).phaseOffsetMinutes,100,'the trait adds to the species shift');
  a.traits.circadianPhaseOffsetMinutes=0;Object.assign(a.needs,{fatigue:30,sleepNeed:75});
  const sleepy=hour=>E.sleepPropensity(a,hour*60)>=p.sleepOpportunityThreshold;
  assert.equal(sleepy(18),false,'no early evening sleep at an ordinary sleep need');
  assert.equal(sleepy(3),true,'the same need is enough at night');
}
// Asleep and awake animals share one relief floor and one appeal recovery.
for(const asleep of [false,true]){
  const {st,a,cat}=reset(),floor=E.PET_ANIMAL_SOCIAL_FLOOR;
  const pet=social=>{
    const other=st.agents.zhou;other.offMap=true;other.action=null;
    a.position={x:5,y:5,z:0};cat.position={x:5,y:6,z:0};
    a.needs.social=social;Object.assign(cat.needs,{social:90,hunger:0,thirst:0,fatigue:0,sleepNeed:asleep?90:0});
    cat.action=asleep?{kind:'sleep',phase:'sleeping',started:st.tick,sleepTicks:0,wait:0}:null;cat.activeIntent=null;
    a.activeIntent=null;a.action={kind:'petAnimal',phase:'interact',targetAgent:cat.id,started:st.tick,wait:0};E.ensureIntentForAction(st,a);
    const before=st.events.filter(e=>e.data?.action==='petAnimal').length;E.tick();
    assert.equal(st.events.filter(e=>e.data?.action==='petAnimal').length,before+1,'one successful pet, asleep='+asleep);
  };
  const rested=E.baseUtilityForAction({...a,needs:{...a.needs,social:0}},'petAnimal');
  pet(floor+2);assert.equal(a.needs.social,floor,'relief stops at the floor, asleep='+asleep);
  assert.equal(a.metrics.lastPetAnimalTick,st.tick);
  const appeal=()=>E.baseUtilityForAction({...a,needs:{...a.needs,social:0}},'petAnimal');
  assert.equal(appeal(),0,'no trait-driven appeal right after petting');
  a.metrics.lastPetAnimalTick=st.tick-E.PET_ANIMAL_APPEAL_RECOVERY_TICKS/2;assert.ok(Math.abs(appeal()-rested/2)<1e-9);
  a.metrics.lastPetAnimalTick=st.tick-E.PET_ANIMAL_APPEAL_RECOVERY_TICKS*2;assert.equal(appeal(),rested);
  pet(floor-15);assert.ok(a.needs.social>=floor-15&&a.needs.social<floor-14,'below the floor petting changes nothing, asleep='+asleep);
}
{
  const {st}=reset();assert.deepEqual(V.validateState(st).issues,[]);
}
console.log('Daily life balance: ok');
