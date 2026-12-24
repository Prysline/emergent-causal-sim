import assert from 'node:assert/strict';
import {loadRuntimeProfile} from './helpers/test-profiles.mjs';
import {loadScriptsInThisContext} from './helpers/production-loader.mjs';

globalThis.window=globalThis;
loadRuntimeProfile([
  'world-authoring.js','world-initializer.js','world.js','release.js','spatial.js','spatial-traversal.js',
  'systems/physical.js','spatial-passage.js','engine.js','validation/registry.js','validation/rules/spatial-node.js'
]);

const E=globalThis.SimEngine,SP=globalThis.SimSpatial;
const floor=(st,x,y)=>SP.normalizeNode(st,{x,y},'floor');

function openSquare(){
  E.reset(22900);
  const st=E.getState();
  for(const tile of Object.values(st.map.tiles||{})){tile.terrain='wall';tile.walkable=false;tile.furnitureIds=[];}
  for(const [x,y] of [[1,1],[2,1],[1,2],[2,2]]){const tile=st.map.tiles[x+','+y];tile.terrain='floor';tile.walkable=true;tile.furnitureIds=[];}
  st.furniture={};st.map.boundaries={};st.doors={};st.map.passageConstraints={};
  for(const c of Object.values(st.objects||{}))if(c.position)c.position={x:7,y:4};
  for(const source of Object.values(st.sources||{}))if(source.position)source.position={x:7,y:4};
  const human=st.agents.zhen;human.position=floor(st,1,1);human.posture={kind:'standing',slotId:null,furnitureId:null};
  return {st,human,a:floor(st,1,1),b:floor(st,2,2),east:floor(st,2,1)};
}

assert.equal(SP.PASSAGE_PROFILE_VERSION,'11.39.1-surface-boundary-transition');
assert.equal(SP.VERSION,'11.38.0-carried-handling-risk');

{
  const {st,human,a,b,east}=openSquare();
  const passage=SP.getPassageProfile(st,a,b);
  assert.equal(passage.edgeKind,'horizontal');
  assert.equal(passage.horizontalKind,'diagonal');
  assert.equal(passage.status,'candidate');
  assert.ok(Math.abs(passage.distanceMeters-Math.SQRT2)<1e-9);
  assert.equal(passage.resource,'corner:world|floor|0|2,2');
  assert.equal(passage.horizontalConnection.kind,'diagonal');
  const connectionBefore=JSON.stringify(passage.horizontalConnection);
  const feasibility=SP.traversalFeasibility(st,human,a,b);
  assert.equal(feasibility.modes.walk.feasible,true);
  assert.equal(JSON.stringify(passage.horizontalConnection),connectionBefore,'Agent feasibility must not mutate objective HorizontalConnection geometry');
  assert.equal(Object.hasOwn(passage.horizontalConnection,'effectiveClearanceWidth'),false,'Agent-specific effective clearance must stay out of HorizontalConnection');

  const cardinalPassage=SP.getPassageProfile(st,a,east);
  assert.equal(cardinalPassage.horizontalKind,'cardinal');
  assert.equal(cardinalPassage.status,'candidate');
  assert.equal(cardinalPassage.distanceMeters,1);
  const cardinalManeuver=SP.traversalManeuver(st,a,east);
  assert.equal(cardinalManeuver.primaryResource,cardinalPassage.resource);
  assert.equal(cardinalManeuver.primaryResource.startsWith('edge:'),true);
  assert.equal(cardinalManeuver.influenceNodes.length,2);

  const maneuver=SP.traversalManeuver(st,a,b);
  assert.deepEqual(maneuver.directionVector,{x:1,y:1,z:0});
  assert.ok(Math.abs(maneuver.distanceMeters-Math.SQRT2)<1e-9);
  assert.equal(maneuver.primaryResource,passage.resource);
  assert.equal(maneuver.influenceNodes.length,4);

  const reverse=SP.traversalManeuver(st,b,a);
  assert.deepEqual(reverse.directionVector,{x:-1,y:-1,z:0});
  assert.equal(reverse.primaryResource,maneuver.primaryResource,'directed maneuvers must share the objective connection resource');

  const productionNeighbors=SP.traversalNeighbors(st,a,human.id);
  assert.ok(productionNeighbors.some(node=>SP.nodeSame(st,node,east)),'existing cardinal production traversal remains active');
  assert.equal(productionNeighbors.some(node=>SP.nodeSame(st,node,b)),true,'Slice 3 must expose feasible diagonal floor traversal to production routing');
}

{
  const {st,human,a,b}=openSquare();
  const cat=st.agents.orange;
  cat.position=floor(st,1,1);
  cat.posture={kind:'standing',slotId:null,furnitureId:null};
  st.furniture.northEastStrip={id:'northEastStrip',footprint:[{x:1,y:1}],slots:[],spatial:{solids:[{key:'northEastStrip',layerZ:0,bounds:{x:1.9,y:1,z:0,width:.1,depth:.62,height:1}}]}};
  st.furniture.southWestStrip={id:'southWestStrip',footprint:[{x:1,y:1}],slots:[],spatial:{solids:[{key:'southWestStrip',layerZ:0,bounds:{x:1,y:1.9,z:0,width:.64,depth:.1,height:1}}]}};
  const passage=SP.getPassageProfile(st,a,b);
  assert.equal(passage.status,'candidate','objective narrow diagonal must remain a candidate independent of Agent envelope');
  const connectionBefore=JSON.stringify(passage.horizontalConnection);
  assert.equal(SP.traversalFeasibility(st,cat,a,b).modes.walk.feasible,true,'small cat MovementEnvelope must fit the narrow diagonal candidate');
  assert.equal(SP.traversalFeasibility(st,human,a,b).modes.walk.feasible,false,'larger Human MovementEnvelope must fail the same narrow diagonal candidate');
  assert.equal(JSON.stringify(passage.horizontalConnection),connectionBefore,'Agent-specific narrow-corner feasibility must not rewrite objective HorizontalConnection');
}

{
  const {st,human,a,b}=openSquare();
  st.map.boundaries['0|v:2,1']={id:'v:2,1',kind:'wall'};
  const passage=SP.getPassageProfile(st,a,b);
  assert.equal(passage.status,'blocked');
  assert.equal(passage.options.length,0);
  assert.equal(SP.traversalManeuver(st,a,b),null,'objectively blocked horizontal connection must not become a traversal maneuver');
  const feasibility=SP.traversalFeasibility(st,human,a,b);
  assert.equal(feasibility.edgeValid,true);
  assert.equal(feasibility.edgeOpen,false);
  assert.equal(feasibility.modes.walk.feasible,false);
}

{
  const {st,human,a,b}=openSquare();
  st.furniture.cornerNib={id:'cornerNib',footprint:[{x:1,y:1}],slots:[],spatial:{solids:[{key:'cornerNib',layerZ:0,bounds:{x:1.9,y:1.9,z:0,width:.1,depth:.1,height:1}}]}};
  const passage=SP.getPassageProfile(st,a,b);
  assert.equal(passage.status,'unsupported');
  assert.equal(SP.traversalManeuver(st,a,b),null,'unsupported horizontal geometry must not become a production traversal maneuver');
  assert.equal(SP.traversalFeasibility(st,human,a,b).edgeOpen,false,'unsupported geometry must conservatively reject feasibility');
}

// Layer geometry is reused between queries. Every world input must still take effect at once:
// compare the long-lived instance with a newly loaded one that has nothing to reuse.
{
  const originalH=globalThis.SimHorizontalGeometry;let derives=0;
  globalThis.SimHorizontalGeometry={...originalH,deriveHorizontalGeometry:snapshot=>{derives++;return originalH.deriveHorizontalGeometry(snapshot);}};
  const loadPassage=()=>{loadScriptsInThisContext(['src/spatial-passage.js']);return SP.getPassageProfile;};
  const reused=loadPassage(),{st,human}=openSquare();
  const squares=[[1,1],[2,1],[1,2],[2,2]];
  const profiles=query=>squares.flatMap(([x,y])=>squares.map(([u,v])=>query(st,floor(st,x,y),floor(st,u,v))));
  const check=(label,expectedDerives)=>{
    const before=derives,actual=JSON.stringify(profiles(reused)),used=derives-before;
    assert.equal(actual,JSON.stringify(profiles(loadPassage())),label+' must match geometry derived from the current world');
    assert.equal(used,expectedDerives,label+' derive count');
    return actual;
  };
  let previous=check('first query',1);
  check('unchanged world',0);
  const changed=(label,change)=>{change();const next=check(label,1);assert.notEqual(next,previous,label+' must change the fixture passages');previous=next;};

  const portable=Object.values(st.objects).find(object=>object.portable!==false&&!object.supportId&&!object.containedBy);
  human.position=floor(st,2,2);st.agents.orange.position=floor(st,2,1);if(portable)portable.position={x:2,y:2};
  check('Agent occupancy and portable Objects',0);

  st.furniture.strip={id:'strip',footprint:[{x:1,y:1}],slots:[],spatial:{solids:[{key:'strip',layerZ:0,bounds:{x:1.9,y:1,z:0,width:.1,depth:.4,height:1}}]}};
  changed('Furniture added',()=>{});
  changed('Furniture moved in place',()=>{st.furniture.strip.spatial.solids[0].bounds.y=1.6;});
  changed('Furniture resized in place',()=>{st.furniture.strip.spatial.solids[0].bounds.depth=.2;});
  changed('Furniture removed',()=>{delete st.furniture.strip;});
  changed('opening narrowed',()=>{st.map.boundaries['0|v:2,1']={id:'v:2,1',kind:'opening',clearanceWidth:.7,clearanceHeight:2};});
  changed('opening width changed in place',()=>{st.map.boundaries['0|v:2,1'].clearanceWidth=.6;});
  changed('opening height',()=>{st.map.boundaries['0|v:2,1'].clearanceHeight=1.2;});
  changed('Door closed',()=>{st.doors.testDoor={id:'testDoor',boundary:{z:0,id:'v:2,1'},state:'closed'};});
  changed('Door opened',()=>{st.doors.testDoor.state='open';});
  changed('wall',()=>{st.map.boundaries['0|v:2,1'].kind='wall';});
  changed('boundaries cleared',()=>{st.map.boundaries={};st.doors={};});
  changed('fixed Object placed',()=>{st.objects.testFixture={id:'testFixture',portable:false,position:{x:2,y:2}};});
  changed('fixed Object moved',()=>{st.objects.testFixture.position={x:2,y:1};});
  changed('fixed Object made portable',()=>{st.objects.testFixture.portable=true;});
  changed('Source placed',()=>{st.sources.testSource={id:'testSource',position:{x:1,y:2}};});
  changed('Source stops blocking',()=>{st.sources.testSource.blocksMovement=false;});
  changed('Tile closed',()=>{st.map.tiles['2,2'].walkable=false;});
  changed('Tile opened',()=>{st.map.tiles['2,2'].walkable=true;});
  const constraintKey=SP.passageConstraintKey(st,floor(st,1,1),floor(st,2,1));
  changed('edge constraint added',()=>{st.map.passageConstraints[constraintKey]={clearanceWidth:.5};});
  changed('edge constraint changed in place',()=>{st.map.passageConstraints[constraintKey].clearanceWidth=.3;});
  changed('room id no longer matches the constraint',()=>{st.map.tiles['1,1'].roomId='otherRoom';});

  st.map.boundaries['0|v:2,1']={id:'v:2,1',kind:'opening',clearanceWidth:.7};
  st.doors.testDoor={id:'testDoor',boundary:{z:0,id:'v:2,1'},state:'open'};
  const baseline=check('caller isolation baseline',1),profile=reused(st,floor(st,1,1),floor(st,2,1));
  const shared=[profile.constrainedBy,profile.horizontalConnection,...profile.options.map(option=>option.constrainedBy.doors)];
  for(let i=0;i<shared.length;i++){
    assert.ok(Object.isFrozen(shared[i]),'data shared with reused geometry must be frozen at every level');
    shared.push(...Object.values(shared[i]).filter(value=>value&&typeof value==='object'));
  }
  assert.throws(()=>profile.constrainedBy.doors.push('intruder'),TypeError,'shared data must reject caller mutation');
  profile.options[0].clearanceWidth=99;profile.options[0].interval.start=99;
  const feasibility=SP.traversalFeasibility(st,human,floor(st,1,1),floor(st,2,1)),effective=feasibility.modes.walk.effectiveOption;
  assert.ok(effective&&feasibility.passage.options.includes(effective),'the fixture must expose the shared effective option');
  assert.ok(Object.isFrozen(effective)&&Object.isFrozen(effective.interval)&&Object.isFrozen(effective.constrainedBy),'the option shared by a passage and its modes must be frozen');
  assert.equal(check('caller mutation',0),baseline,'a caller must not be able to change reused geometry');
  globalThis.SimHorizontalGeometry=originalH;loadPassage();
}
console.log('8-direction runtime Passage + TraversalManeuver production contract: ok');
