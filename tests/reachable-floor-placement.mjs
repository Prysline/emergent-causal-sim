import assert from 'node:assert/strict';
import {loadProductionBefore} from './helpers/production-loader.mjs';

globalThis.window=globalThis;
loadProductionBefore('src/ui/core.js');
const E=globalThis.SimEngine,SP=globalThis.SimSpatial,V=globalThis.SimValidator;

function seated(slotId){
  E.reset(11);
  const st=E.getState(),a=st.agents.zhen,cup=st.objects.cupB,slot=SP.getSlot(st,slotId);
  a.position={...slot.position};a.posture={kind:'sitting',slotId:slot.id,furnitureId:slot.furnitureId};a.action=null;
  a.held='cupB';delete cup.supportId;delete cup.position;
  return {st,a,cup,slot};
}
E.reset(11);
const chairs=SP.allSlots(E.getState()).filter(slot=>/^chair/.test(slot.furnitureId));
assert.equal(chairs.length,4);
for(const {id} of chairs){
  const {st,a,cup,slot}=seated(id);
  const result=SP.releaseHeldObjectNearby(st,a);
  assert.equal(a.held,null);
  if(result.kind==='surface')continue;
  assert.ok(SP.slotApproachNodes(st,slot,a,'walk').some(n=>SP.nodeSame(st,n,result.node)),id+' releases onto a cell beside the seat');
  for(const other of ['zhen','zhou'])
    assert.ok(Number.isFinite(SP.bestInteractionPositionResult(st,st.agents[other],{kind:'object',id:cup.id},'pickup')?.traversalCost),other+' can pick up the cup released on '+id);
  assert.equal(V.validateState(st).issueCount,0);
}
{ // The defect: a cup on the chair's own Floor cell cannot be picked up.
  const {st,a,cup,slot}=seated(chairs.find(s=>s.furnitureId==='chairNW').id);
  a.held=null;cup.position=SP.normalizeNode(st,{x:slot.position.x,y:slot.position.y},'floor');
  assert.equal(SP.bestInteractionPositionResult(st,st.agents.zhou,{kind:'object',id:cup.id},'pickup'),null);
}
{ // A standing actor on open Floor still releases onto its own cell.
  E.reset(11);
  const st=E.getState(),a=st.agents.zhen,cup=st.objects.cupB;
  a.position=SP.normalizeNode(st,{x:9,y:4},'floor');a.posture={kind:'standing',slotId:null,furnitureId:null};a.held='cupB';delete cup.supportId;
  const result=SP.releaseHeldObjectNearby(st,a);
  assert.equal(result.kind,'floor');
  assert.ok(SP.nodeSame(st,result.node,SP.nodeForAgent(st,a)));
}
{ // No reachable cell: the release still succeeds on the actor's own cell.
  const {st,a}=seated(chairs[0].id),original=SP.reachableFloorPlacementNodes;
  SP.reachableFloorPlacementNodes=()=>[];
  const result=SP.releaseHeldObjectOnFloor(st,a);
  SP.reachableFloorPlacementNodes=original;
  assert.equal(result.kind,'floor');assert.equal(a.held,null);
}
console.log('Reachable floor placement regression: ok');
