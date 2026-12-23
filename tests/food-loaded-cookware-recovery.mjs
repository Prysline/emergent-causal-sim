// Loaded Cookware Recovery: production Engine, Builder and normal decisions.
import assert from 'node:assert/strict';
import {loadProductionBefore} from './helpers/production-loader.mjs';
globalThis.window=globalThis;
loadProductionBefore('src/ui/core.js');
const A=SimWorldAuthoring,W=SimWorld,E=SimEngine,SP=SimSpatial,K=SimContainerKnowledge,I=SimIngredient,V=SimValidator,P=SimPerception,C=SimFoodCooking,F=SimFood;
const POT='potA',STOVE='stoveA';
let doc;
E.configureResetStateSource('loaded-cookware',seed=>W.createInitialStateFromAuthoring(doc,seed));
const events=(st,action,phase)=>Object.values(st.causes).filter(e=>e.data?.action===action&&(phase===undefined||e.data.phase===phase));
function quiet(a,hunger=80){
  Object.assign(a.needs,{hunger,thirst:0,fatigue:0,sleepNeed:0,social:0});a.action=null;a.activeIntent=null;
}
function reset(objects={}){
  doc=A.cloneAuthoring(A.DEFAULT_WORLD_AUTHORING);
  delete doc.entities.objects.readyMealF0;delete doc.entities.objects.ingredientA1;
  Object.assign(doc.entities.objects,objects);
  const report=A.validateAuthoring(doc);assert.equal(report.ok,true,JSON.stringify(report.errors));
  E.reset(20261219);
  const st=E.getState();
  for(const other of Object.values(st.agents))if(!['zhen','zhou'].includes(other.id))other.offMap=true;
  for(const id of ['zhen','zhou'])quiet(st.agents[id]);
  return st;
}
const loaded=(id='probe',massGrams)=>I.createIngredientObject({id,typeId:'A',massGrams,containedBy:POT});
function valid(st){const r=V.validateState(st);assert.equal(r.issueCount,0,JSON.stringify(r.issues));}
function stand(st,a,ref,affordance){
  const g=SP.interactionGeometry(st,ref,a,affordance),w=g.witnesses?.[0];
  assert.ok(g.positions.length,'legal interaction position');
  a.position={...g.positions[0]};a.posture={kind:w?.requiredPosture||'standing',slotId:null,furnitureId:null};
}
function until(predicate,label,limit=160){
  for(let i=0;i<limit;i++){if(predicate())return;E.tick();}
  assert.fail(label+' not reached');
}
function ancestors(st,id,seen=new Set()){
  if(!id||seen.has(id)||!st.causes[id])return seen;
  seen.add(id);for(const c of st.causes[id].causeIds||[])ancestors(st,c,seen);return seen;
}
// Real event store pressure: no direct edit of causes or the pruning policy.
function prune(st,count=600){for(let i=0;i<count;i++)E.addEvent('背景事件。','system',[],{});}
function inspectPot(st,a){
  stand(st,a,{kind:'object',id:POT},'pickup');
  a.action=E.buildAction(a,{id:'inspectContainer',sourceId:POT,observedTick:st.tick});
  assert.ok(a.action,'actual inspection Action');
  until(()=>!a.action||a.action.kind!=='inspectContainer','inspection');
  assert.equal(K.readContainer(st,a,POT)?.fresh,true);a.action=null;a.activeIntent=null;
}

const onCounter=(id='probe')=>I.createIngredientObject({id,typeId:'A',position:{...A.DEFAULT_WORLD_AUTHORING.furniture.counterA.origin},supportId:'counterA'});
const option=(st,a)=>(E.cookingDecisionOption(st,a,{enumerate:true})||[]).find(x=>x.inputMode==='confirmLoadedInput')||null;
// A real floor position that currently sees the pot without touching it.
function remote(st,a){
  a.posture={kind:'standing',slotId:null,furnitureId:null};
  for(const tile of Object.values(st.map.tiles)){
    const pos=SP.normalizeNode(st,{x:tile.x,y:tile.y,z:tile.z??0},'floor');
    if(!pos||!SP.nodeWalkable(st,pos,a)||!SP.floorNodeFitsMode(st,pos,a,'walk'))continue;
    for(const facing of SimLocomotion.FACING_DIRECTIONS){
      a.position={...pos};a.facing=facing;
      if(E.inspectContainedObjects(a,POT)||!(E.containerInspectionTarget(st,a,POT)?.cost>2))continue;
      return;
    }
  }
  assert.fail('remote observed cookware position');
}
function start(st,a,choice=option(st,a)){
  assert.ok(choice,'loaded cooking option');
  const action=E.buildAction(a,choice);assert.ok(action,'Builder shares admission');
  a.action=action;return action;
}
// Normal exposed Cooking up to its actual loadPot event.
function realLoad(st,a){
  let found=false;
  for(const pos of SP.interactionPositions(st,{kind:'furniture',id:STOVE},a,'default')){
    for(const facing of SimLocomotion.FACING_DIRECTIONS){a.position={...pos};a.facing=facing;if(E.cookingDecisionOption(st,a)){found=true;break;}}
    if(found)break;
  }
  assert.ok(found,'exposed Cooking decision');
  until(()=>events(st,'cookMeal','loadPot').length,'actual loadPot');
  return events(st,'cookMeal','loadPot')[0];
}
// The production emergency path, not a cleared Action.
function interrupt(st,a){
  a.needs.thirst=100;
  until(()=>a.action?.kind!=='cookMeal','emergency preemption',12);
  assert.ok(events(st,'intentPreempt').some(e=>e.data.priorActionKind==='cookMeal'&&e.data.actor===a.id));
  assert.ok(!Object.values(st.reservations).includes(a.id)||a.action,'interrupted Cooking reservations released');
}
const grams=st=>Object.values(st.objects).reduce((n,o)=>n+(I.hasIngredient(o)?I.massGrams(o):F.hasMeal(o)?F.remainingGrams(o):0),0);

{ // R1: no hidden, foreign, partial or stale evidence becomes availability.
  const st=reset({probe:loaded()}),a=st.agents.zhen,b=st.agents.zhou;
  remote(st,a);
  const choices=()=>JSON.stringify([E.cookingDecisionOption(st,a,{enumerate:true}),E.physicalReplenishmentOption(st,a,null,{enumerate:true})]);
  const hidden=choices(),probe=st.objects.probe;
  delete st.objects.probe;assert.equal(choices(),hidden,'hidden remote contents do not change candidates');st.objects.probe=probe;
  assert.equal(option(st,a),null);
  inspectPot(st,b);remote(st,a);
  assert.equal(option(st,a),null,'another resident inspection is not shared');
  remote(st,b);
  const known=option(st,b);assert.ok(known,'own fresh full inspection works remotely');
  assert.equal(known.observed.contentsContact,false);
  assert.equal(known.observed.contentsEventId,K.readContainer(st,b,POT).sourceEventId);
  assert.equal(E.buildAction(b,{...known,ingredientId:'other'}),null);
  assert.equal(E.buildAction(b,{...known,observed:{...known.observed,contentsEventId:'e1'}}),null);
  assert.equal(E.buildAction(a,known),null,'evidence is private to its actor');
  b.held='bookA';assert.equal(option(st,b),null,'needs empty hands');b.held=null;
  const record=b.containerObservations.find(x=>x.containerId===POT),full=JSON.stringify(record);
  Object.assign(record,{observedTick:null,sourceEventId:null});assert.equal(option(st,b),null,'transfer-only record is partial');
  Object.assign(record,JSON.parse(full));
  const tick=st.tick;st.tick=record.observedTick+K.FRESH_TICKS;assert.equal(option(st,b),null,'stale inspection');st.tick=tick;
  // Remembered contents need the pot itself to be currently observed.
  const facing=b.facing,unseen=SimLocomotion.FACING_DIRECTIONS.find(f=>{b.facing=f;return !P.classifyObjectPointVisualAvailability(st,b,st.objects[POT])?.visualAvailable;});
  assert.ok(unseen,'a facing that does not see the pot');b.facing=unseen;
  assert.equal(option(st,b),null,'unobserved pot');b.facing=facing;assert.ok(option(st,b));
  // Seeing the remembered Ingredient itself elsewhere contradicts that memory.
  st.objects.probe=onCounter();
  const sees=SimLocomotion.FACING_DIRECTIONS.some(f=>{b.facing=f;return [POT,'probe'].every(id=>P.classifyObjectPointVisualAvailability(st,b,st.objects[id])?.visualAvailable===true);});
  assert.ok(sees,'pot and displaced Ingredient both visible');
  assert.equal(option(st,b),null,'visible displacement contradicts memory');
  st.objects.probe=probe;b.facing=facing;
  record.items.push({...record.items[0],objectId:'second'});assert.equal(option(st,b),null,'not the only contents');
}
for(const change of ['removed','replaced']){ // R1: remote change is discovered by arrival, not by oracle.
  const st=reset({probe:loaded()}),a=st.agents.zhen;st.agents.zhou.offMap=true;
  inspectPot(st,a);remote(st,a);
  const before=JSON.stringify(option(st,a));
  delete st.objects.probe;if(change==='replaced')st.objects.swap=loaded('swap');
  assert.equal(JSON.stringify(option(st,a)),before,'unseen change does not overwrite memory');
  start(st,a);E.tick();
  assert.equal(a.action?.phase,'toLoadedPot','still approaching on own evidence');
  assert.deepEqual([st.reservations['object:'+POT],st.reservations['furniture:'+STOVE],st.reservations['object:probe']],[a.id,a.id,undefined]);
  until(()=>events(st,'abort').some(e=>e.data.actionKind==='cookMeal'),'arrival revalidation');
  assert.equal(events(st,'cookMeal','confirmLoadedInput').length,0);
  assert.equal(events(st,'cookMeal','complete').length,0);
  assert.deepEqual(K.readContainer(st,a,POT).items.map(x=>x.objectId),change==='replaced'?['swap']:[],'own new observation replaces memory');
  valid(st);
}
{ // R2 + R6: authored loaded pot has no invented past; normal decision, evidence, presentation.
  const st=reset({probe:loaded()}),a=st.agents.zhen;st.agents.zhou.offMap=true;
  assert.equal(st.objects.probe.materialCauseEventId,undefined);
  inspectPot(st,a);remote(st,a);quiet(a);const mass=grams(st);
  until(()=>a.action?.kind==='cookMeal','normal decision',4);
  assert.equal(a.action.inputMode,'confirmLoadedInput');
  const evidence=E.currentDecisionEvidence(a),chain=evidence?.contributors.find(x=>x.kind==='needChain');
  const source=evidence.contributors.find(x=>x.key==='loadedCookwareObservation')?.sourceEventId;
  assert.equal(st.causes[source]?.data.action,'inspectContainer');
  assert.equal(chain?.quality,1);
  assert.ok(chain.proof.some(n=>n.evidenceRefs.some(x=>x.sourceEventId===source))&&chain.proof.some(n=>n.evidenceRefs.some(x=>x.key==='downstreamCookwareMealExposure')),'need chain cites contents and reachable output');
  assert.match(E.actionLabel(a),/確認鍋內食材/);
  prune(st);assert.ok(st.causes[source],'adopted evidence retained');valid(st);
  until(()=>{valid(st);return events(st,'cookMeal','complete').length;},'authored input cooked');
  const confirm=events(st,'cookMeal','confirmLoadedInput')[0],done=events(st,'cookMeal','complete')[0];
  assert.deepEqual(done.causeIds,[confirm.id]);
  assert.deepEqual(confirm.causeIds.map(id=>st.causes[id].data.action),['inspectContainer'],'no fabricated origin');
  assert.equal(events(st,'cookMeal','loadPot').length,0);
  assert.equal(st.objects.probe,undefined);assert.equal(grams(st),mass);
}
{ // R2 + R3 + R4: real loading, emergency, long pruning, then the original cook resumes from zero heat.
  const st=reset({probe:onCounter()}),a=st.agents.zhen;st.agents.zhou.offMap=true;const mass=grams(st);
  const load=realLoad(st,a);
  until(()=>a.action?.phase==='cooking'&&a.action.progressTicks===2,'partial heating',40);
  const old={...a.action};prune(st);
  assert.ok(st.causes[load.id]&&st.causes[load.causeIds[0]],'cause chain retained while material exists');
  interrupt(st,a);valid(st);
  assert.equal(st.objects.probe.containedBy,POT,'completed material change stays');
  prune(st,1200);assert.ok(st.causes[load.id]);
  stand(st,a,{kind:'object',id:POT},'pickup');quiet(a);
  assert.equal(option(st,a)?.observed.contentsContact,true);
  E.tick();assert.equal(a.action?.inputMode,'confirmLoadedInput','normal decision resumes');
  until(()=>a.action?.phase==='cooking','confirmed');
  assert.equal(a.action.progressTicks,0,'heat does not carry over');
  // Forged and cross-attempt citations fail without any material change.
  const live={...a.action},reject=patch=>{
    Object.assign(a.action,live,{progressTicks:C.REQUIRED_TICKS},patch);
    assert.deepEqual(C.complete(st,a,a.action,()=>assert.fail('no event')),{completed:false,reason:'missing-input-provenance'});
  };
  reject({inputEventId:load.id});reject({inputEventId:load.id,inputMode:'loadPot'});reject({inputEventId:null});
  reject({inputMode:'loadPot'});reject({inputMode:'forged'});reject({started:old.started});
  reject({started:old.started,inputMode:'loadPot',inputEventId:load.id});
  for(const key of Object.keys(a.action))if(!(key in live))delete a.action[key];
  Object.assign(a.action,live);assert.equal(st.objects.probe.containedBy,POT);
  const codes=()=>V.validateState(st).issues.map(i=>i.code);valid(st);
  for(const patch of [{inputEventId:null},{inputEventId:load.id},{inputMode:'loadPot'},{inputMode:'forged'},{started:old.started}]){
    Object.assign(a.action,patch);assert.ok(codes().includes('food_cooking_input_invalid'),JSON.stringify(patch));Object.assign(a.action,live);
  }
  const cause=st.objects.probe.materialCauseEventId;
  for(const id of ['missing',E.addEvent('無關事件。','system',[],{})]){
    st.objects.probe.materialCauseEventId=id;assert.ok(codes().includes('food_ingredient_cause_invalid'));
  }
  st.objects.probe.materialCauseEventId=cause;valid(st);
  const from=st.tick;until(()=>events(st,'cookMeal','complete').length,'resumed completion',12);
  assert.equal(events(st,'cookMeal','complete')[0].tick-from,C.REQUIRED_TICKS);
  const chain=ancestors(st,events(st,'cookMeal','complete')[0].id);
  assert.ok(chain.has(load.id),'completion reaches the actual earlier loading');
  assert.equal(grams(st),mass);valid(st);
  const total=Object.keys(st.causes).length;prune(st,1200);
  assert.ok(Object.keys(st.causes).length<=total+500,'retention stays bounded');
  const meal=Object.values(st.objects).find(F.hasMeal);
  assert.ok(ancestors(st,meal.producedByEventId).has(load.id),'Meal retains its ancestry');
  const produced=meal.producedByEventId;meal.producedByEventId='missing';
  assert.ok(codes().includes('food_meal_cause_invalid'));meal.producedByEventId=produced;
  delete st.objects[meal.id];a.episodicMemories=[];a.containerObservations=[];a.action=null;a.decisionEvidence=null;
  prune(st,600);assert.equal(st.causes[load.id],undefined,'unreferenced history is still pruned');
}
{ // R4: reservation and equipment lifecycle.
  const st=reset({probe:loaded()}),a=st.agents.zhen,b=st.agents.zhou;inspectPot(st,a);remote(st,a);b.offMap=true;
  for(const key of ['object:'+POT,'furniture:'+STOVE]){st.reservations[key]=b.id;assert.equal(option(st,a),null);delete st.reservations[key];}
  st.reservations['object:probe']=b.id;
  assert.ok(option(st,a),'hidden content reservation is not queried remotely');
  start(st,a);until(()=>a.action?.phase!=='toLoadedPot','arrival');
  assert.equal(events(st,'cookMeal','confirmLoadedInput').length,0,'foreign Ingredient reservation rejects at contact');
  assert.equal(st.reservations['object:probe'],b.id);assert.equal(st.reservations['object:'+POT],undefined);
  delete st.reservations['object:probe'];remote(st,a);quiet(a);
  const c=option(st,a);start(st,a,c);st.reservations['object:'+POT]=b.id;
  for(let i=0;i<8&&a.action?.kind==='cookMeal';i++)E.tick();
  assert.notEqual(a.action?.phase,'toLoadedPot','bounded reservation wait');assert.equal(st.reservations['object:'+POT],b.id);
  delete st.reservations['object:'+POT];remote(st,a);quiet(a);
  start(st,a);E.tick();const pot=st.objects[POT],old={supportId:pot.supportId,position:pot.position};
  pot.supportId='counterA';pot.position={...st.furniture.counterA.footprint[0]};E.tick();
  assert.notEqual(a.action?.phase,'toLoadedPot','equipment revalidated on the way');
  assert.equal(events(st,'cookMeal','confirmLoadedInput').length,0);Object.assign(pot,old);valid(st);
}
{ // R4: two residents with the same knowledge cannot both take the input.
  const st=reset({probe:loaded()}),a=st.agents.zhen,b=st.agents.zhou;
  inspectPot(st,a);remote(st,a);const at={position:{...a.position},facing:a.facing};
  inspectPot(st,b);remote(st,b);Object.assign(a,at);quiet(a);quiet(b);
  start(st,a);start(st,b);
  until(()=>events(st,'cookMeal','complete').length,'one completion');
  assert.equal(events(st,'cookMeal','complete').length,1);valid(st);
}
{ // R5: cookware judgement shared by both replenishment checks.
  const book=()=>({...A.DEFAULT_WORLD_AUTHORING.entities.objects.bookA});
  function shortage(st,a){ // actual own inspections of every fixed storage
    for(const f of Object.values(st.furniture).filter(x=>x.objectContainment===true)){
      stand(st,a,{kind:'furniture',id:f.id},'default');
      a.action=E.buildAction(a,{id:'inspectContainer',sourceId:f.id,observedTick:st.tick});
      until(()=>a.action?.kind!=='inspectContainer','storage inspection');a.action=null;a.activeIntent=null;
    }
  }
  function at(st,a,want){ // a real position where supply itself is feasible and the pot is seen
    a.posture={kind:'standing',slotId:null,furnitureId:null};
    for(const tile of Object.values(st.map.tiles)){
      const pos=SP.normalizeNode(st,{x:tile.x,y:tile.y,z:0},'floor');
      if(!pos||!SP.nodeWalkable(st,pos,a)||!SP.floorNodeFitsMode(st,pos,a,'walk'))continue;
      for(const facing of SimLocomotion.FACING_DIRECTIONS){a.position={...pos};a.facing=facing;
        if(!E.inspectContainedObjects(a,POT)&&P.classifyObjectPointVisualAvailability(st,a,st.objects[POT])?.visualAvailable&&want())return true;}
    }
    return false;
  }
  const supply=(st,a)=>E.physicalReplenishmentOption(st,a,null,{enumerate:true});
  const trip=(st,a)=>supply(st,a)?.some(x=>x.id==='externalSupply')===true;
  // Same actor, position and world: only the remembered food makes the difference.
  function blocksTrip(st,a,containerId){
    const record=a.containerObservations.find(x=>x.containerId===containerId),items=record.items;
    record.items=[];assert.ok(at(st,a,()=>trip(st,a)),'a trip is otherwise legal here');
    record.items=items;return !trip(st,a);
  }
  const meal={id:'soup',name:'料理餐點',icon:'🍲',portable:false,canEatFrom:true,containedBy:POT,interactions:{eatFrom:{mode:'supportReach'}},meal:{edibleMassGrams:300,standardServingMassGrams:300,densityKgPerM3:1000}};
  { // usable stock: cook, do not shop; foreign reservation: keep stock, still allow inspection.
    const st=reset({probe:loaded()}),a=st.agents.zhen;st.agents.zhou.offMap=true;inspectPot(st,a);
    assert.ok(at(st,a,()=>option(st,a)&&Object.values(st.objects).some(o=>/^basket/.test(o.id)&&E.containerInspectionTarget(st,a,o.id))),'pot and carrier visible');
    assert.equal(supply(st,a),null,'usable loaded food blocks shopping');
    st.reservations['object:'+POT]='zhou';
    assert.equal(option(st,a),null);
    assert.ok(at(st,a,()=>supply(st,a)?.some(x=>x.id==='inspectContainer')),'temporary obstruction permits legal storage inspection');
    delete st.reservations['object:'+POT];
    shortage(st,a);inspectPot(st,a);st.reservations['object:'+POT]='zhou';
    assert.ok(blocksTrip(st,a,POT),'retained stock is never a shortage');
  }
  { // confirmed unusable mixed contents release only this blocker; partial/stale evidence does not.
    const mixed=book();mixed.containedBy=POT;delete mixed.position;delete mixed.supportId;mixed.physicalVolumeCubicMeters=.0001;
    const st=reset({probe:loaded('probe',300),bookA:mixed}),a=st.agents.zhen;st.agents.zhou.offMap=true;
    inspectPot(st,a);assert.equal(option(st,a),null);shortage(st,a);
    const can=()=>supply(st,a)?.some(x=>x.id==='externalSupply'&&x.unitLimit===6);
    assert.ok(at(st,a,can),'confirmed unusable contents no longer block a legal trip');
    const record=a.containerObservations.find(x=>x.containerId===POT),event=record.sourceEventId,tick=record.observedTick;
    Object.assign(record,{observedTick:null,sourceEventId:null});assert.equal(can()??false,false,'partial evidence keeps blocking');
    Object.assign(record,{observedTick:tick,sourceEventId:event});assert.ok(can());
  }
  { // Meal uses existing eating; an unreachable-but-exposed Meal stays stock.
    const st=reset({soup:meal}),a=st.agents.zhen;st.agents.zhou.offMap=true;inspectPot(st,a);
    assert.equal(option(st,a),null);assert.ok(E.canSatisfyHunger(a));assert.equal(supply(st,a),null);
    shortage(st,a);inspectPot(st,a);st.reservations['object:soup']='zhou';st.reservations['object:'+POT]='zhou';
    assert.ok(blocksTrip(st,a,POT),'retained Meal is never a shortage');
  }
  for(const food of [loaded(),meal]){ // Food taken out of the pot: no trip until own contact sees it gone.
    const st=reset({[food.id]:structuredClone(food)}),a=st.agents.zhen;st.agents.zhou.offMap=true;
    shortage(st,a);inspectPot(st,a);
    const actual=st.objects[food.id];delete st.objects[food.id];
    const contact=SP.interactionPositions(st,{kind:'object',id:POT},a,'pickup').some(pos=>SimLocomotion.FACING_DIRECTIONS.some(f=>{
      a.position={...pos};a.facing=f;return !!E.inspectContainedObjects(a,POT)&&trip(st,a);}));
    assert.ok(contact,'own contact with the emptied pot releases its remembered food');
    st.objects[food.id]=actual;assert.equal(supply(st,a),null,'same position, food still there: blocked');
    delete st.objects[food.id];
    assert.ok(a.containerObservations.find(x=>x.containerId===POT).items.length,'memory itself is unchanged');
    assert.ok(blocksTrip(st,a,POT),'without contact the remembered stock still blocks a trip');
  }
  { // carrier and pantry stock keep their original veto; cookware is not an unloading source.
    const st=reset({probe:loaded(),cargo:I.createIngredientObject({id:'cargo',typeId:'A',containedBy:'pantryA'})}),a=st.agents.zhen;st.agents.zhou.offMap=true;
    inspectPot(st,a);assert.ok(!(E.physicalUnloadingOption(st,a,{enumerate:true})||[]).some(x=>x.sourceId===POT));
    shortage(st,a);for(const key of ['object:'+POT,'furniture:'+STOVE])st.reservations[key]='zhou';
    a.containerObservations.find(x=>x.containerId===POT).items=[];
    assert.ok(blocksTrip(st,a,'pantryA'),'known pantry food still vetoes');
  }
}
{ // R6 core: acquire → store → load → interrupt → pruning → other resident → eat.
  const st=reset(),a=st.agents.zhen,b=st.agents.zhou;b.offMap=true;
  until(()=>events(st,'physicalIngredientAcquired').length,'autonomous acquisition',400);
  const got=events(st,'physicalIngredientAcquired')[0],id=got.data.ingredientId;
  until(()=>{Object.assign(a.needs,{thirst:0,fatigue:0,sleepNeed:0,social:0});return events(st,'cookMeal','loadPot').length;},'acquired food loaded',600);
  assert.equal(st.objects[id].containedBy,POT);const mass=grams(st);
  assert.ok(ancestors(st,st.objects[id].materialCauseEventId).has(got.id));
  interrupt(st,a);prune(st,1200);a.offMap=true;a.action=null;a.activeIntent=null;
  for(const key of Object.keys(st.reservations))if(st.reservations[key]===a.id)delete st.reservations[key];
  if(a.held)a.held=null;
  b.offMap=false;quiet(b);inspectPot(st,b);remote(st,b);quiet(b);
  until(()=>b.action?.kind==='cookMeal','other resident normal decision',4);
  assert.equal(b.action.ingredientId,id);assert.equal(b.action.inputMode,'confirmLoadedInput');
  until(()=>events(st,'cookMeal','complete').length,'takeover completion');
  const done=events(st,'cookMeal','complete')[0];assert.equal(done.data.actor,b.id);assert.equal(grams(st),mass);
  until(()=>{Object.assign(b.needs,{thirst:0,fatigue:0,sleepNeed:0,social:0});return events(st,'eat','intake').length;},'actual intake',200);
  const eaten=ancestors(st,events(st,'eat','intake')[0].id);
  for(const x of [got.id,done.id,...events(st,'cookMeal','loadPot').map(e=>e.id)])assert.ok(eaten.has(x),'intake traces to '+x);
  assert.ok(events(st,'eat','intake').every(e=>e.data.actor===b.id));
}
console.log('Loaded Cookware Recovery: ok');
