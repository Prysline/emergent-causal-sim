// R4-A1: real R3 physical Ingredient IDs through ordinary Object container lifecycle.
import assert from 'node:assert/strict';
import {loadProductionBefore} from './helpers/production-loader.mjs';

globalThis.window=globalThis;
loadProductionBefore('src/ui/core.js');
const A=globalThis.SimWorldAuthoring,W=globalThis.SimWorld,E=globalThis.SimEngine;
const O=globalThis.SimObjectHandling,R=globalThis.SimResources;
const S=globalThis.SimObjectStorageVolume,V=globalThis.SimValidator,SP=globalThis.SimSpatial;
const P=globalThis.SimPerception,L=globalThis.SimSurfacePlacement;
const facings=['north','northEast','east','southEast','south','southWest','west','northWest'];
assert.equal(A.DEFAULT_WORLD_AUTHORING.authoringSchema,A.VERSION);
const doc=A.DEFAULT_WORLD_AUTHORING;
const large=doc.entities.objects.basketA,small=doc.entities.objects.basketSmallA;
assert.ok(large&&small&&large!==small);
assert.equal(large.objectStorage.capacityCubicMeters,.024);
assert.equal(small.objectStorage.capacityCubicMeters,.018);
assert.equal(large.handling.handsRequired,2);
assert.equal(small.handling.handsRequired,1);
assert.equal(small.handling.massKg,.6);
assert.deepEqual(small.handling.carryGeometry,{width:.4,height:.25,length:.3});
assert.equal(A.validateAuthoring(doc).ok,true);
assert.equal(A.parseAuthoringJSON(A.serializeAuthoring(doc)).entities.objects.basketSmallA.objectStorage.capacityCubicMeters,.018);

E.configureResetStateSource('r4a1-real-ingredient-supply',seed=>W.createInitialStateFromAuthoring(doc,seed));
let serial=0;
function events(st,kind){return st.events.filter(e=>e.data?.action===kind).reverse();}
// The material's latest actual event is its R3 return, which itself descends
// from this exact Ingredient's acquisition. Both links are required.
function citesActualSupply(st,event,id){
  const direct=event.causeIds.map(x=>st.causes[x]).find(e=>e?.data?.action==='physicalIngredientSupplyReturn'&&e.data.ingredientIds.includes(id));
  const seen=new Set(),walk=x=>{if(!x||seen.has(x))return;seen.add(x);(st.causes[x]?.causeIds||[]).forEach(walk);};walk(direct?.id);
  return [...seen].some(x=>st.causes[x]?.data?.action==='physicalIngredientAcquired'&&st.causes[x].data.ingredientId===id);
}
function valid(st,label){const issues=V.validateState(st).issues;assert.deepEqual(issues,[],label+': '+issues.map(i=>i.code).join(','));}
function until(predicate,label,max=360){
  for(let i=0;i<max;i++){if(predicate())return;E.tick();}
  assert.fail(label+' not reached in '+max+' real Engine ticks');
}
function supply(carrierId='basketSmallA',limit=3){
  E.reset(20261124+(serial++));
  const st=E.getState(),a=st.agents.zhen,carrier=st.objects[carrierId];
  for(const other of Object.values(st.agents))if(other.id!==a.id)other.offMap=true;
  Object.assign(a.needs,{hunger:0,thirst:0,fatigue:0,sleepNeed:0});
  a.position={...carrier.position};a.action=null;a.activeIntent=null;
  a.action=E.buildAction(a,{id:'externalSupply',mode:'physicalIngredient',
    sourceId:'externalIngredientSupplyA',carrierId,unitLimit:limit});
  assert.equal(a.action?.mode,'physicalIngredient','R3 must accept the selected ordinary carrier, not only basketA');
  E.ensureIntentForAction(st,a);
  until(()=>!a.action,'R3 return');
  const items=O.containedObjects(st,carrierId);
  assert.equal(items.length,limit);
  assert.ok(items.every(item=>item.id.startsWith('ingredient:offmap:externalIngredientSupplyA:')));
  assert.equal(new Set(items.map(x=>x.id)).size,limit);
  valid(st,'R3 return');
  return {st,a,carrier,ids:items.map(item=>item.id).sort()};
}
function begin(a,sourceId,destinationId){
  assert.equal(a.action,null);
  a.action=E.buildAction(a,{id:'transferContainedObjects',sourceId,destinationId});
  assert.equal(a.action?.kind,'transferContainedObjects');
  E.ensureIntentForAction(E.getState(),a);
}

function fillCargoSupport(st,id){
  const support=st.furniture[id],entry=SP.supportSurfaceForFurniture(st,support);
  if(!entry)return;
  for(const [index,cell] of entry.surface.cells.entries()){
    const node=SP.normalizeNode(st,cell,entry.surface.id),region=L.placementCellRegion(support,node);
    const used=Object.values(st.objects).filter(o=>o.supportId===id&&!o.containedBy&&SP.nodeSame(st,o.position,node))
      .reduce((sum,o)=>sum+o.placementFootprint.width*o.placementFootprint.depth,0);
    const remaining=region.area-used,key='r4a1-capacity-'+id+'-'+index;
    if(remaining>1e-9)st.objects[key]={id:key,name:'capacity witness',portable:false,supportId:id,position:node,
      placementFootprint:{width:region.width,depth:remaining/region.width}};
  }
}
function cargoPlacementFixture({remote=false}={}){
  const result=supply('basketA',2),{st,a,carrier}=result;
  begin(a,carrier.id,'pantryA');
  until(()=>a.action?.phase==='placeSource','two-hand cargo reaches placement phase');
  const action=a.action,destination={kind:'furniture',id:'pantryA'};
  assert.equal(a.held,carrier.id);
  assert.equal(O.availableSupportHands(st,a),0);
  // Fixture setup selects an actual alternative pantry contact/facing before
  // placement starts. Subsequent approach and unloading are Engine-owned.
  for(const node of SP.interactionPositions(st,destination,a,'default')){
    if(!SP.nodeLocomotionAccessible(st,node,a))continue;
    a.position={...node};
    if(!SP.isAtInteraction(st,a,destination,'default'))continue;
    if(!remote){
      const local=SP.nearbySupportPlacementResults(st,a)[0];
      if(!local)continue;
      delete action.spatialGoal;delete action.locomotionStep;delete action.locomotionCredit;
      return {...result,action,witness:local};
    }
    for(const facing of facings){
      a.facing=facing;
      const observed=Object.values(st.furniture).filter(f=>{
        if(f.supportsObjects!==true||!f.spatial?.solids?.length)return false;
        const sample=P.deriveFurnitureSightSamples(f).targetSamples[0].position;
        return !(sample.x===a.position.x&&sample.y===a.position.y)
          &&P.classifyFurnitureVisualSensoryAvailability(st,a,f)?.visualAvailable===true;
      }).map(f=>f.id);
      const goal=SP.intentionalSupportApproachResults(st,a,observed,{maxTraversalCost:4})[0];
      if(!goal||!SP.supportPlacementCells(st,carrier,goal.supportId).length)continue;
      for(const f of Object.values(st.furniture))if(f.supportsObjects&&SP.supportContactNodes(st,f.id,a).some(n=>SP.nodeSame(st,n,SP.nodeForAgent(st,a))))fillCargoSupport(st,f.id);
      assert.equal(SP.bestNearbySupportPlacement(st,a),null,'no legal current contact for the two-hand carrier');
      delete action.spatialGoal;delete action.locomotionStep;delete action.locomotionCredit;
      return {...result,action,witness:goal};
    }
  }
  assert.fail('fixture requires actual '+(remote?'observed reachable remote':'local')+' legal support at a pantry contact for the full-size carrier');
}
function assertCargoUnloaded(st,a,carrier,ids){
  until(()=>!a.action,'two-hand placed source completes real unload');
  assert.deepEqual(O.containedObjects(st,'pantryA').filter(o=>ids.includes(o.id)).map(o=>o.id).sort(),ids);
  assert.equal(O.containedObjects(st,carrier.id).length,0);
  const releases=events(st,'releaseCargoCarrier'),pickups=events(st,'takeContainerCargo'),transfers=events(st,'objectContainerTransfer');
  assert.equal(releases.length,1);
  assert.equal(pickups.length,ids.length);assert.equal(transfers.length,ids.length);
  assert.equal(st.causes[releases[0].id],releases[0]);
  for(const id of ids){
    const pickup=pickups.find(e=>e.data.objectId===id),transfer=transfers.find(e=>e.data.objectId===id);
    const acquisition=events(st,'physicalIngredientAcquired').find(e=>e.data.ingredientId===id);
    assert.ok(pickup&&transfer&&acquisition);
    assert.ok(pickup.causeIds.includes(releases[0].id)&&citesActualSupply(st,pickup,id));
    assert.ok(transfer.causeIds.includes(pickup.id));
    assert.equal(transfer.data.method,'placedSourcePickup');
  }
  assert.equal(a.held,null);valid(st,'intentional two-hand cargo placement and full unload');
}

{
  const {st,a,carrier,ids}=supply('basketSmallA',3);
  assert.ok(Math.abs(R.effectiveCarryLoad(st,{held:carrier.id})-2.4)<1e-12);
  const original={...a.position};a.position={x:1,y:2,z:0};
  assert.equal(E.inspectContainedObjects(a,carrier.id),null,'remote World contents are not an Agent observation');
  a.position=original;
  begin(a,carrier.id,'pantryA');
  until(()=>a.action?.phase==='transferHeld','one-hand unloading phase');
  assert.equal(a.held,carrier.id);
  assert.equal(O.availableSupportHands(st,a),1);
  assert.equal(globalThis.SimPhysical.getEffectiveTraversalEnvelope(st,a,'walk').carriedObjectId,carrier.id);
  assert.ok(SP.objectPosition(st,ids[0]));
  until(()=>!a.action,'small basket unload to fixed pantry');
  assert.equal(a.held,null);
  assert.deepEqual(O.containedObjects(st,'pantryA').filter(o=>ids.includes(o.id)).map(o=>o.id).sort(),ids);
  assert.equal(O.containedObjects(st,carrier.id).length,0);
  assert.equal(events(st,'objectContainerTransfer').length,3);
  assert.ok(events(st,'objectContainerTransfer').every(e=>e.data.method==='oneHandHeldSource'));
  assert.equal(events(st,'takeContainerCargo').length,0,'one-hand path must not invent a second held Object');
  const acquired=events(st,'physicalIngredientAcquired');
  for(const e of events(st,'objectContainerTransfer'))
    assert.ok(citesActualSupply(st,e,e.data.objectId),'transfer should cite actual R3 acquisition through its return');
  assert.equal(Object.keys(st.objects).filter(id=>ids.includes(id)).length,3);
  valid(st,'single hand unload with canonical events');
}
{
  const {st,a,carrier,ids}=supply('basketSmallA',2);
  begin(a,carrier.id,'basketA');
  until(()=>!a.action,'small basket unload into large basket');
  assert.deepEqual(O.containedObjects(st,'basketA').map(x=>x.id).sort(),ids);
  assert.equal(O.containedObjects(st,carrier.id).length,0);
  valid(st,'basket to basket');
}
{
  const {st,a,carrier,ids}=supply('basketA',2);
  begin(a,carrier.id,'pantryA');
  until(()=>a.action?.phase==='placeSource','two-hand carrier arrival');
  assert.equal(a.held,carrier.id);
  assert.equal(O.availableSupportHands(st,a),0);
  const inspection=E.inspectContainedObjects(a,carrier.id);
  assert.ok(inspection?.objectIds.includes(ids[0]));
  assert.equal(E.transferContainedObject(a,ids[0],'pantryA',inspection),null,
    'two occupied hands must not silently transfer a child');
  assert.equal(st.objects[ids[0]].containedBy,carrier.id);
  until(()=>!a.action,'placed two-hand carrier unload');
  assert.equal(events(st,'releaseCargoCarrier').length,1);
  assert.equal(events(st,'takeContainerCargo').length,2);
  assert.deepEqual(O.containedObjects(st,'pantryA').filter(x=>ids.includes(x.id)).map(x=>x.id).sort(),ids);
  assert.ok(events(st,'objectContainerTransfer').every(e=>e.data.method==='placedSourcePickup'));
  for(const pickup of events(st,'takeContainerCargo'))
    assert.ok(citesActualSupply(st,pickup,pickup.data.objectId),
      'two-handed pickup must cite the actual R3 Ingredient acquisition');
  valid(st,'two-hand release, take, place');
}
{
  const {st,a,carrier,ids}=supply('basketSmallA',2);
  st.objects.basketA.objectStorage.capacityCubicMeters=.0001;
  begin(a,carrier.id,'basketA');
  until(()=>!a.action,'full destination abort');
  assert.deepEqual(O.containedObjects(st,carrier.id).map(x=>x.id).sort(),ids);
  assert.equal(O.containedObjects(st,'basketA').length,0);
  assert.equal(events(st,'objectContainerTransfer').length,0);
  valid(st,'volume failure leaves cargo unchanged');
}
{
  const {st,a,carrier,ids}=supply('basketSmallA',1);
  st.reservations['furniture:pantryA']='zhou';
  begin(a,carrier.id,'pantryA');
  until(()=>!a.action,'destination reservation abort');
  assert.deepEqual(O.containedObjects(st,carrier.id).map(x=>x.id),ids);
  assert.equal(events(st,'objectContainerTransfer').length,0);
  delete st.reservations['furniture:pantryA'];
  valid(st,'reservation failure leaves cargo unchanged');
}
{
  const {st,a,carrier,ids}=supply('basketSmallA',3);
  begin(a,carrier.id,'pantryA');
  until(()=>events(st,'objectContainerTransfer').length===1,'first transfer');
  st.reservations['furniture:pantryA']='zhou';
  until(()=>!a.action,'interrupted partial unload');
  assert.equal(O.containedObjects(st,'pantryA').filter(x=>ids.includes(x.id)).length,1);
  assert.equal(O.containedObjects(st,carrier.id).filter(x=>ids.includes(x.id)).length,2);
  assert.equal(events(st,'objectContainerTransfer').length,1,'a committed item must never replay');
  delete st.reservations['furniture:pantryA'];
  valid(st,'partial interruption preserves all Object identities');
}
{
  const {st,a,carrier,ids}=supply('basketSmallA',1);
  a.held=carrier.id;
  const observation=E.inspectContainedObjects(a,carrier.id);
  assert.ok(observation?.objectIds.includes(ids[0]));
  assert.equal(E.transferContainedObject(a,ids[0],'pantryA',observation),null,'remote target must not be reachable');
  const contact=SP.interactionGeometry(st,{kind:'furniture',id:'pantryA'},a,'default').positions[0];
  assert.ok(contact);
  a.position={...contact};
  st.objects[ids[0]].handling.handsRequired=2;
  const local=E.inspectContainedObjects(a,carrier.id);
  assert.equal(E.transferContainedObject(a,ids[0],'pantryA',local),null,'child needing two hands cannot be unloaded with one free hand');
  assert.equal(st.objects[ids[0]].containedBy,carrier.id);
}

{
  const {st,a,carrier,ids,action,witness}=cargoPlacementFixture();
  const origin={...a.position};
  E.tick();
  assert.equal(a.action,action);
  assert.equal(action.phase,'inspectPlaced');
  assert.equal(events(st,'releaseCargoCarrier').length,1,'legal current support commits immediately');
  assert.equal(carrier.supportId,witness.supportId);
  assert.ok(SP.nodeSame(st,origin,a.position),'local placement does not travel');
  assert.equal(a.held,null);
  assertCargoUnloaded(st,a,carrier,ids);
}
for(const lateOccupation of [false,true]){
  const {st,a,carrier,ids,action,witness}=cargoPlacementFixture({remote:true}),origin={...a.position};
  const started=st.tick;
  E.tick();
  assert.equal(a.action,action);assert.equal(action.phase,'placeSource');
  assert.equal(action.intentionalPlacement?.supportId,witness.supportId);
  assert.equal(a.held,carrier.id,'remote selection must not release the basket');
  assert.equal(events(st,'releaseCargoCarrier').length,0);
  assert.deepEqual(O.containedObjects(st,carrier.id).map(o=>o.id).sort(),ids);
  if(lateOccupation){
    for(const f of Object.values(st.furniture))if(f.supportsObjects)fillCargoSupport(st,f.id);
  }
  until(()=>events(st,'releaseCargoCarrier').length===1,'bounded two-hand placement',16);
  assert.equal(action.phase,'inspectPlaced');
  assert.equal(a.held,null);assert.equal(action.intentionalPlacement,undefined);
  assert.ok(st.tick-started<=14,'shared approach has a bounded elapsed budget');
  if(lateOccupation){
    assert.equal(carrier.supportId,undefined,'actual occupied surfaces cannot receive the carrier');
    assert.ok(SP.nodeSame(st,SP.objectNode(st,carrier.id),SP.normalizeNode(st,a.position,'floor')));
  }else{
    assert.equal(carrier.supportId,witness.supportId);
    assert.ok(!SP.nodeSame(st,origin,a.position),'real movement precedes committed remote release');
  }
  assertCargoUnloaded(st,a,carrier,ids);
}
{
  const {st,a,carrier,ids,action}=cargoPlacementFixture({remote:true});
  E.tick();assert.equal(a.held,carrier.id);assert.equal(action.phase,'placeSource');
  const expected=SP.bestNearbySupportPlacement(st,a)?.node||SP.normalizeNode(st,a.position,'floor');
  st.reservations['furniture:pantryA']='zhou';
  E.tick();
  assert.notEqual(a.action,action,'destination reservation loss ends the old transfer');
  assert.equal(a.held,null);
  assert.ok(SP.nodeSame(st,SP.objectNode(st,carrier.id),expected),'ordinary interruption release does not travel');
  assert.equal(events(st,'releaseCargoCarrier').length,0,'cleanup is not successful intentional unload placement');
  assert.equal(events(st,'objectContainerTransfer').length,0);
  assert.deepEqual(O.containedObjects(st,carrier.id).map(o=>o.id).sort(),ids);
  delete st.reservations['furniture:pantryA'];valid(st,'two-hand placement interruption preserves cargo');
}

console.log('R4-A1 R3 dynamic cargo, single/two hand, intentional placement, volume, reservation, interruption and Engine events: ok');
