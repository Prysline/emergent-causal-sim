import assert from 'node:assert/strict';
import {loadProductionBefore,loadScriptsInThisContext} from './helpers/production-loader.mjs';

globalThis.window=globalThis;
loadProductionBefore('src/ui/core.js');
const A=SimWorldAuthoring,W=SimWorld,E=SimEngine,SP=SimSpatial,T=SimTidyingState,C=SimCharacterTraits,V=SimValidator,D=SimFurnitureDefinitions;
const MINUTES=n=>n/W.TIME.MINUTES_PER_TICK;

// Authored home: cups belong on the rack, by support rather than containment.
const doc=A.cloneAuthoring(A.DEFAULT_WORLD_AUTHORING);
assert.equal(D.getDefinition(doc.furniture.dishRackA.definitionId).supportsObjects,true);
for(const id of ['cupA','cupB'])assert.deepEqual(doc.objectStorageAssignments.find(x=>x.objectId===id),{id:'storage:'+id,objectId:id,target:{kind:'furniture',id:'dishRackA'},mode:'support'});
assert.deepEqual(A.parseAuthoringJSON(A.serializeAuthoring(doc)).objectStorageAssignments,doc.objectStorageAssignments);
for(const [mutate,code] of [
  [a=>{a.target.id='sofa';},'object_storage_support_unavailable'],
  [a=>{a.mode='hang';},'object_storage_target_invalid'],
  [a=>{a.mode='contain';},'object_storage_containment_unavailable']
]){
  const bad=A.cloneAuthoring(doc);mutate(bad.objectStorageAssignments.find(x=>x.id==='storage:cupA'));
  assert.ok(A.validateAuthoring(bad).errors.some(e=>e.code===code),code);
}

// Deleting a cup in the Editor takes its own assignment along and leaves the others.
loadScriptsInThisContext(['src/editor-authoring-mutations.js','src/editor-container-source-authoring.js','src/editor-ordinary-object-authoring.js']);
for(const [remove,args] of [['deleteContainer',{containerId:'cupA'}],['deleteOrdinaryObject',{objectId:'cupA'}]]){
  const result=SimEditorAuthoringMutations[remove](doc,args);
  assert.equal(result.ok,true,JSON.stringify(result.issues));
  assert.deepEqual(result.candidate.objectStorageAssignments.map(x=>x.id),['storage:bookA','storage:cupB','storage:ingredients','storage:plateA','storage:plateB']);
  for(const id of ['zhen','zhou'])assert.deepEqual(result.candidate.residents[id].initial.knownObjectStorageAssignmentIds,['storage:bookA','storage:cupB','storage:ingredients','storage:plateA','storage:plateB']);
}

function scene(contents={}){
  E.reset(20261224);
  const st=E.getState();
  for(const agent of Object.values(st.agents)){
    Object.assign(agent.needs,{hunger:0,thirst:0,fatigue:0,sleepNeed:0,social:0,groomingNeed:0});
    agent.activeIntent=null;agent.action=null;
  }
  st.agents.orange.offMap=true;
  const {zhen,zhou}=st.agents,cup=st.objects.cupA,table=SP.objectPosition(st,'cupA');
  for(const [agent,x] of [[zhen,table.x],[zhou,table.x+1]]){agent.position=SP.normalizeNode(st,{x,y:table.y+2},'floor');agent.facing='north';agent.posture={kind:'standing',slotId:null,furnitureId:null};}
  cup.contents=contents;
  // Only cupA is under test.
  for(const agent of [zhen,zhou])agent.knownObjectStorageAssignmentIds=['storage:cupA'];
  return {st,zhen,zhou,cup,assignment:T.knownAssignments(st,zhen)[0]};
}
function saw({st,cup,assignment},agent,minutes,own=false){
  delete agent.misplacedNotices[assignment.id];
  if(own)T.noteHandled(agent,assignment.id,true);
  T.noteSeen(st,agent,assignment,cup);
  agent.misplacedNotices[assignment.id].sinceTick-=MINUTES(minutes);
}
{
  const s=scene(),{st,zhen,zhou,cup}=s,score=agent=>E.tidyingDecisionOption(st,agent)?.score??0;
  assert.equal(score(zhen),0,'World truth alone gives no wish to tidy');
  saw(s,zhen,59);assert.equal(score(zhen),0,'Still in use for the first hour');
  saw(s,zhen,60);const early=score(zhen);assert.ok(early>0);
  saw(s,zhen,180);const others=score(zhen);assert.ok(others>early,'The wish grows while the cup stays idle');
  saw(s,zhen,600);assert.equal(score(zhen),others,'and stops growing after three hours');
  saw(s,zhen,180,true);const own=score(zhen);assert.ok(own>others,'Own mess matters more');
  assert.equal(C.value(zhen,'tidiness'),.8);assert.equal(C.value(zhou,'tidiness'),.3);
  saw(s,zhou,180,true);assert.ok(score(zhou)<own,'Residents differ in tidiness');
  zhen.traits.tidiness=0;assert.equal(score(zhen),0);zhen.traits.tidiness=.8;
  // A move restarts the clock, and what another resident did stays private to them.
  cup.position={...cup.position,x:cup.position.x-1};
  assert.equal(score(zhen),0,'An old sighting elsewhere is no evidence');
  T.noteSeen(st,zhen,s.assignment,cup);
  assert.deepEqual([zhen.misplacedNotices['storage:cupA'].own,zhen.misplacedNotices['storage:cupA'].sinceTick],[false,st.tick]);
}
for(const [contents,offered] of [[{water:3.9},true],[{alcohol:3.9},true],[{water:4},false],[{water:2,alcohol:2},false]]){
  const s=scene(contents);saw(s,s.zhen,180);
  assert.equal(!!E.tidyingDecisionOption(s.st,s.zhen),offered,JSON.stringify(contents));
}
{
  // The real tick loop must choose, carry and place the cup.
  const s=scene({alcohol:.2}),{st,zhen,zhou,cup}=s;zhou.offMap=true;
  // Nothing else may put this cup back into use.
  st.objects.alcoholBottle.contents={};
  let done=false;
  saw(s,zhen,180,true);
  for(let i=0;i<240&&!done;i++){E.tick();done=st.events.some(e=>e.data?.action==='putAwayObject'&&e.data.objectId==='cupA');}
  assert.equal(done,true,'zhen must put the idle cup away');
  assert.equal(cup.supportId,'dishRackA');assert.equal(zhen.held,null);
  assert.ok(Math.abs(cup.contents.alcohol-.2)<1e-9,'The remainder is not poured out');
  assert.equal(E.tidyingDecisionOption(st,zhen),null);
  assert.equal(V.validateState(st).issueCount,0);
}
{
  // The afterTick hook records sightings and handling by itself.
  const s=scene(),{st,zhen,cup}=s;zhen.held=null;
  for(const agent of Object.values(st.agents))agent.action={kind:'rest',phase:'resting',restTicks:0,targetFatigue:-1,started:st.tick};
  for(let i=0;i<5;i++)E.tick();
  assert.equal(zhen.misplacedNotices['storage:cupA']?.own,false,'Seen on the table, left by nobody known');
  assert.ok(cup.supportId!=='dishRackA');
}
{
  // A full rack fails once, then waits.
  const s=scene(),{st,zhen,zhou}=s;zhou.offMap=true;
  const rack=SP.supportSurfaceForFurniture(st,st.furniture.dishRackA).surface;
  st.objects.potA.placementFootprint={width:.84,depth:.84};st.objects.potA.supportId='dishRackA';
  st.objects.potA.position=SP.normalizeNode(st,rack.cells[0],rack.id);
  saw(s,zhen,180);
  const failures=()=>st.events.filter(e=>e.data?.action==='abort'&&e.data.actionKind==='putAwayObject').length;
  for(let i=0;i<240&&!failures();i++)E.tick();
  assert.equal(failures(),1);assert.equal(T.putAwayDeferred(st,zhen,'storage:cupA'),true);assert.equal(zhen.held,null);
}
console.log('Cup put-away regression passed');
