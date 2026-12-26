import assert from 'node:assert/strict';
import {loadProductionBefore} from './helpers/production-loader.mjs';

globalThis.window=globalThis;
loadProductionBefore('src/ui/core.js');
const A=SimWorldAuthoring,W=SimWorld,E=SimEngine,SP=SimSpatial,T=SimTidyingState,C=SimCharacterTraits,V=SimValidator,F=SimFood,D=SimDishware;

// Authored home: plates share the rack with the cups, and cleanliness is a trait of its own.
const doc=A.cloneAuthoring(A.DEFAULT_WORLD_AUTHORING);
for(const id of ['plateA','plateB'])assert.deepEqual(doc.objectStorageAssignments.find(x=>x.objectId===id),{id:'storage:'+id,objectId:id,target:{kind:'furniture',id:'dishRackA'},mode:'support'});
assert.deepEqual(['zhen','zhou'].map(id=>doc.residents[id].traits.cleanliness),[.8,.3]);
assert.equal(C.value({},'cleanliness'),.5);
assert.equal(C.validateTraits({cleanliness:2}).ok,false);

const only=(st,id)=>{for(const a of Object.values(st.agents))if(a.id!==id)a.offMap=true;};
function scene({who='zhen',x=11,y=7,hunger=0}={}){
  E.reset(20261226);const st=E.getState();only(st,who);
  const a=st.agents[who];
  Object.assign(a.needs,{hunger,thirst:0,fatigue:0,sleepNeed:0,social:0});a.activeIntent=null;a.action=null;
  a.position=SP.normalizeNode(st,{x,y},'floor');a.facing='north';a.posture={kind:'standing',slotId:null,furnitureId:null};
  return {st,a};
}
function idle(st,a,id,own=true){
  const assignment=T.knownAssignments(st,a).find(x=>x.objectId===id);
  a.knownObjectStorageAssignmentIds=[assignment.id];delete a.misplacedNotices[assignment.id];
  if(own)T.noteHandled(a,assignment.id,true);
  T.noteSeen(st,a,assignment,st.objects[id]);a.misplacedNotices[assignment.id].sinceTick-=180;
  return assignment;
}
const on=(st,id,furnitureId)=>{const {surface}=SP.supportSurfaceForFurniture(st,furnitureId);Object.assign(st.objects[id],{supportId:furnitureId,position:SP.normalizeNode(st,surface.cells[0],surface.id)});};
const option=(st,a)=>E.tidyingDecisionOption(st,a);
const events=(st,action)=>st.events.filter(e=>e.data?.action===action).map(e=>e.data).reverse();
function run(st,done,limit=240){for(let i=0;i<limit&&!done();i++)E.tick();assert.ok(done(),'not reached within '+limit+' ticks');}

{
  // Cleanliness decides about used dishware, tidiness about clean dishware out of place.
  const {st,a}=scene();idle(st,a,'plateA');
  assert.equal(option(st,a).decisionContributors.find(x=>x.kind==='trait').key,'tidiness');
  D.markUsed(st.objects.plateA);
  assert.equal(option(st,a).decisionContributors.find(x=>x.kind==='trait').key,'cleanliness');
  a.traits.tidiness=0;assert.ok(option(st,a),'A clean but untidy resident still washes');
  a.traits.tidiness=.8;a.traits.cleanliness=0;assert.equal(option(st,a),null);
  delete st.objects.plateA.needsWash;assert.ok(option(st,a),'and a tidy one still puts clean plates back');
}
{
  // Used dishware in its place is offered; clean dishware is not.
  const {st,a}=scene({x:10,y:4});on(st,'plateA','dishRackA');D.markUsed(st.objects.plateA);idle(st,a,'plateA');
  assert.ok(option(st,a));delete st.objects.plateA.needsWash;assert.equal(option(st,a),null);
}
{
  // Leftovers and a sip or more stay. Only dishware can need washing.
  const {st,a}=scene();idle(st,a,'plateA');D.markUsed(st.objects.plateA);
  const meal=Object.values(st.objects).find(o=>F.hasMeal(o));
  assert.equal(F.serveMeal(st,meal.id,'plateA',50,'left').served,true);assert.equal(option(st,a),null);
  const s=scene();idle(s.st,s.a,'cupB');D.markUsed(s.st.objects.cupB);
  s.st.objects.cupB.contents={alcohol:4};assert.equal(option(s.st,s.a),null);
  s.st.objects.cupB.contents={alcohol:3.9};assert.ok(option(s.st,s.a));
  for(const id of ['potA','alcoholBottle','waterBucket','bookA']){D.markUsed(s.st.objects[id]);assert.equal(s.st.objects[id].needsWash,undefined,id);}
  s.st.objects.bookA.needsWash=true;
  assert.ok(V.validateState(s.st).issues.some(x=>x.code==='dishware_state_invalid'));
}
for(const id of ['plateA','cupB']){
  // Full cycle through the real tick loop.
  const {st,a}=scene(),o=st.objects[id];idle(st,a,id);D.markUsed(o);if(o.contents)o.contents={alcohol:.5};
  run(st,()=>events(st,'putAwayObject').some(e=>e.objectId===id));
  const wash=events(st,'washObject');
  assert.equal(wash.length,1);assert.equal(wash[0].source,'tap');
  assert.equal(o.needsWash,undefined);assert.equal(o.supportId,'dishRackA');assert.equal(a.held,null);
  if(o.contents){assert.deepEqual(o.contents,{});assert.ok(Math.abs(wash[0].poured.alcohol-.5)<1e-9);}
  assert.equal(option(st,a),null);assert.equal(V.validateState(st).issueCount,0);
}
{
  // Clean dishware skips washing.
  const {st,a}=scene();idle(st,a,'plateA');
  run(st,()=>events(st,'putAwayObject').some(e=>e.objectId==='plateA'));
  assert.equal(events(st,'washObject').length,0);
}
{
  // No water source: nothing is offered, and losing it on the way ends the attempt once.
  const {st,a}=scene();idle(st,a,'plateA');D.markUsed(st.objects.plateA);
  const tap=st.sources.tap;delete st.sources.tap;assert.equal(option(st,a),null);st.sources.tap=tap;
  run(st,()=>a.action?.phase==='toWash');delete st.sources.tap;E.tick();
  assert.equal(a.action?.kind==='putAwayObject',false);assert.equal(a.held,null);
  assert.equal(st.objects.plateA.needsWash,true);assert.equal(T.putAwayDeferred(st,a,'storage:plateA'),true);
}
{
  // An urgent need interrupts washing; the cup stays used and keeps its remainder.
  const {st,a}=scene(),cup=st.objects.cupB;idle(st,a,'cupB');D.markUsed(cup);cup.contents={alcohol:.5};
  run(st,()=>a.action?.phase==='toWash');a.needs.thirst=99;
  run(st,()=>a.action?.kind!=='putAwayObject',20);
  assert.equal(events(st,'washObject').length,0);assert.equal(cup.needsWash,true);
}
{
  // Drinking marks the cup, whoever drinks. A rinsed cup can hold water again.
  const {st,a}=scene();a.needs.thirst=75;
  for(const id of ['cupA','cupB'])st.objects[id].contents={};
  run(st,()=>events(st,'drinkWater').some(e=>e.from));
  assert.equal(st.objects[events(st,'drinkWater').find(e=>e.from).from].needsWash,true);
  E.reset(20261226);const s=E.getState(),cat=s.agents.orange;only(s,'orange');
  Object.assign(cat.needs,{hunger:0,thirst:80,fatigue:0,sleepNeed:0,social:0,groomingNeed:0});
  s.objects.waterBucket.contents={};s.objects.cupB.contents={water:20};delete s.objects.cupB.supportId;s.objects.cupB.position=SP.normalizeNode(s,{x:9,y:5},'floor');
  run(s,()=>events(s,'drinkWater').some(e=>e.from==='cupB'));assert.equal(s.objects.cupB.needsWash,true);
}
function meal({who,hunger,used,cleanliness,tap=true}){
  const {st,a}=scene({who,hunger});
  if(cleanliness!==undefined)a.traits.cleanliness=cleanliness;
  for(const id of used)D.markUsed(st.objects[id]);if(!tap)delete st.sources.tap;
  run(st,()=>events(st,'eat').some(e=>e.phase==='intake'),90);
  const served=events(st,'eat').find(e=>e.phase==='serveMeal');
  assert.equal(st.objects[served.to].needsWash,true,'Eating uses the plate');
  return {plate:served.to,washed:events(st,'washObject').length};
}
const both=['plateA','plateB'];
assert.equal(meal({who:'zhen',hunger:60,used:['plateB']}).plate,'plateA','A clean plate comes first');
assert.equal(meal({who:'zhen',hunger:60,used:['plateA']}).plate,'plateB');
assert.equal(meal({who:'zhen',hunger:60,used:both}).washed,1);
assert.equal(meal({who:'zhou',hunger:60,used:both}).washed,0,'Residents differ');
assert.equal(meal({who:'zhou',hunger:60,used:both,cleanliness:.4}).washed,1);
assert.equal(meal({who:'zhen',hunger:85,used:both}).washed,0,'Too hungry to wash');
assert.equal(meal({who:'zhen',hunger:60,used:both,tap:false}).washed,0,'Nowhere to wash');
{
  // Hunger that becomes urgent on the way stops washing, not the meal.
  const {st,a}=scene({hunger:60});for(const id of both)D.markUsed(st.objects[id]);
  run(st,()=>a.action?.phase==='toWashDish');a.needs.hunger=80;
  run(st,()=>events(st,'eat').some(e=>e.phase==='intake'),90);assert.equal(events(st,'washObject').length,0);
}
console.log('Dish washing regression passed');
