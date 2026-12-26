import assert from 'node:assert/strict';
import {loadProductionBefore} from './helpers/production-loader.mjs';

globalThis.window=globalThis;
loadProductionBefore('src/ui/core.js');
const A=SimWorldAuthoring,E=SimEngine,SP=SimSpatial,C=SimCharacterTraits,V=SimValidator,R=E.READING;
const NEUTRAL={hunger:0,thirst:0,fatigue:0,sleepNeed:0,social:0,groomingNeed:0,stimulation:0,relaxation:0};

// Authored home: the book belongs in the bookcase and the residents differ in how much they like to read.
const doc=A.DEFAULT_WORLD_AUTHORING;
assert.deepEqual(doc.objectStorageAssignments.find(x=>x.objectId==='bookA'),{id:'storage:bookA',objectId:'bookA',target:{kind:'furniture',id:'bookshelfA'},mode:'contain'});
assert.deepEqual([R.SESSION_TICKS,R.APPEAL_RECOVERY_TICKS,R.PUT_AWAY_COOLDOWN_TICKS],[30,480,60]);

function scene(){
  E.reset(20261226);
  const st=E.getState();
  for(const agent of Object.values(st.agents)){Object.assign(agent.needs,NEUTRAL);agent.action=null;agent.activeIntent=null;}
  st.agents.orange.offMap=true;st.agents.zhou.offMap=true;
  return {st,zhen:st.agents.zhen,zhou:st.agents.zhou,book:st.objects.bookA};
}
const shelve=book=>{delete book.position;delete book.supportId;book.containedBy='bookshelfA';};
const start=(st,a)=>{a.action=E.buildAction(a,{id:'read',targetObject:'bookA'});assert.equal(a.action?.phase,'toBook');E.ensureIntentForAction(st,a);};
const hold=(a,book)=>{delete book.supportId;delete book.containedBy;a.held=book.id;};
const events=(st,action)=>st.events.filter(e=>e.data?.action===action);
function run(a,done,limit=120){for(let i=0;i<limit;i++){if(done())return;E.tick();}assert.fail('Not reached: '+JSON.stringify(a.action));}

{
  // Motivation: personal liking, gone right after reading, back after eight hours.
  const {st,zhen,zhou,book}=scene();zhou.offMap=false;
  assert.deepEqual([C.value(zhen,'readingInterest'),C.value(zhou,'readingInterest')],[.25,.5]);
  zhen.metrics.lastReadTick=null;assert.equal(E.readAppeal(st,zhen),1);
  zhen.metrics.lastReadTick=st.tick;assert.equal(E.readAppeal(st,zhen),0);
  zhen.metrics.lastReadTick=st.tick-240;assert.equal(E.readAppeal(st,zhen),.5);
  zhen.metrics.lastReadTick=st.tick-960;assert.equal(E.readAppeal(st,zhen),1);
  // The evening window follows the same recovery.
  const anchor=zhen.routine.anchors.find(x=>x.activityKind==='read');st.minute=anchor.context.startMinute;
  zhen.metrics.lastReadTick=null;const fresh=E.routineDecisionOption(st,zhen).score;
  zhen.metrics.lastReadTick=st.tick-240;const half=E.routineDecisionOption(st,zhen).score;
  zhen.metrics.lastReadTick=st.tick;const none=E.routineDecisionOption(st,zhen).score;
  assert.ok(fresh>half&&half>none&&none===0);
  // Hunger, thirst, another holder and a foreign reservation close every source of reading.
  assert.ok(E.readableAccess(st,zhen,book));
  for(const [need,limit] of [['hunger',50],['thirst',30]]){
    zhen.needs[need]=limit-1;assert.ok(E.readableAccess(st,zhen,book));
    zhen.needs[need]=limit;assert.equal(E.readableAccess(st,zhen,book),null);
    assert.equal(E.routineDecisionOption(st,zhen),null);assert.equal(E.buildAction(zhen,{id:'read',targetObject:'bookA'}),null);
    zhen.needs[need]=0;
  }
  st.reservations['object:bookA']='zhou';assert.equal(E.readableAccess(st,zhen,book),null);delete st.reservations['object:bookA'];
  hold(zhou,book);assert.equal(E.readableAccess(st,zhen,book),null);
}
{
  // The real chooser prefers reading more for the resident who likes it more.
  const score=id=>{
    const {st}=scene(),a=st.agents[id];for(const other of Object.values(st.agents))other.offMap=other.id!==id;
    a.position={...SP.bestInteractionPositionResult(st,a,{kind:'object',id:'bookA'},'pickup').position};E.tick();
    return st.thoughts[id].options.find(o=>o.decisionProviderId==='mentalRegulation.read').decisionContributors.find(c=>c.key==='readingInterest').value;
  };
  assert.ok(score('zhou')>score('zhen'));
}
{
  // A stored book: only who knows its place may fetch it, and not right after putting it away.
  const {st,zhen,book}=scene();shelve(book);
  assert.ok(Number.isFinite(E.readableAccess(st,zhen,book).traversalCost));
  zhen.metrics.lastBookPutAwayTick=st.tick-59;assert.equal(E.readableAccess(st,zhen,book),null);
  zhen.metrics.lastBookPutAwayTick=st.tick-60;assert.ok(E.readableAccess(st,zhen,book));
  const known=zhen.knownObjectStorageAssignmentIds;zhen.knownObjectStorageAssignmentIds=known.filter(id=>id!=='storage:bookA');
  assert.equal(E.readableAccess(st,zhen,book),null);zhen.knownObjectStorageAssignmentIds=known;
  delete st.furniture.bookshelfA;assert.equal(E.readableAccess(st,zhen,book),null,'A bookcase that is gone offers nothing');
}
{
  // Knowing where the book belongs says nothing about food: an unseen bookcase is not searched for a meal.
  const {st,zhen}=scene();zhen.position=SP.normalizeNode(st,{x:5,y:3},'floor');zhen.facing='north';zhen.containerObservations=[];
  assert.ok(E.containerInspectionTarget(st,zhen,'pantryA')?.evidence.kind==='knownStorageAssignment');
  assert.equal(E.containerInspectionTarget(st,zhen,'bookshelfA'),null);
}
{
  // Full cycle: bookcase -> seat -> thirty minutes -> left near the seat -> put back by a resident.
  const {st,zhen,book}=scene();shelve(book);start(st,zhen);
  run(zhen,()=>zhen.held==='bookA');assert.equal(events(st,'takeForReading')[0].data.from,'bookshelfA');
  run(zhen,()=>zhen.action?.phase==='reading');assert.equal(zhen.posture.kind,'sitting');
  assert.equal(zhen.metrics.lastReadTick,null,'Fetching the book is not reading');
  run(zhen,()=>events(st,'read').length>0);
  const read=events(st,'read')[0];assert.equal(read.data.feedbackUnits,30);assert.equal(read.data.stoppedFor,null);assert.ok(read.data.seatId);
  assert.equal(zhen.held,null);assert.equal(book.containedBy,undefined);assert.ok(book.position);
  assert.deepEqual(events(st,'leaveReading')[0].causeIds,[read.id]);
  assert.equal(E.readableAccess(st,zhen,book)!==null,true,'The book stays reachable where it was left');
  assert.equal(zhen.activityEpisode.lifecycle,'completed');
  assert.equal(V.validateState(st).issueCount,0);
  zhen.action=null;E.tick();
  const notice=zhen.misplacedNotices['storage:bookA'];
  assert.equal(notice?.own,true,'The reader remembers leaving it out');
  if(notice.sinceTick===null)run(zhen,()=>zhen.misplacedNotices['storage:bookA'].sinceTick!==null,30);
  zhen.misplacedNotices['storage:bookA'].sinceTick-=180;zhen.metrics.lastReadTick=st.tick;
  run(zhen,()=>book.containedBy==='bookshelfA',300);
  assert.ok(st.tick-zhen.metrics.lastBookPutAwayTick<=1);
}
{
  // On a dining chair the book goes on the table the reader can touch.
  const {st,zhen,book}=scene(),slot=SP.slotsForFurniture(st,'chairNW')[0];hold(zhen,book);
  zhen.position={...slot.position};zhen.posture={kind:'sitting',slotId:slot.id,furnitureId:'chairNW'};
  assert.equal(SP.releaseHeldObjectBesideSeat(st,zhen)?.supportId,'diningTable');
  // A wall between seat and table rules the table out.
  hold(zhen,book);delete book.position;
  const free=SP.edgeStructurallyOpen;SP.edgeStructurallyOpen=()=>false;
  const diagonal=SP.supportPlacementCells(st,book,'diningTable').filter(n=>n.y===slot.position.y&&SP.currentSlotSurfaceContactNode(st,n,zhen));
  SP.edgeStructurallyOpen=free;assert.deepEqual(diagonal,[]);
}
for(const [need,limit] of [['hunger',60],['thirst',45]]){
  // Getting hungry or thirsty on the way ends the reading early.
  const {st,zhen,book}=scene();hold(zhen,book);start(st,zhen);
  run(zhen,()=>zhen.action?.feedbackUnits===3);
  zhen.needs[need]=limit;E.tick();
  const read=events(st,'read')[0];assert.equal(read.data.stoppedFor,need);assert.equal(read.data.feedbackUnits,4);
  assert.equal(zhen.held,null);assert.equal(zhen.activityEpisode.lifecycle,'completed');
}
{
  // No seat: read standing.
  const {st,zhen,book}=scene();hold(zhen,book);start(st,zhen);
  const seats=SP.restTargets;SP.restTargets=()=>[];
  run(zhen,()=>events(st,'read').length>0);SP.restTargets=seats;
  assert.equal(events(st,'read')[0].data.seatId,null);assert.equal(zhen.held,null);
}
{
  // Someone else takes the book first.
  const {st,zhen,zhou,book}=scene();zhou.offMap=false;zhou.action={kind:'rest',phase:'resting',restTicks:0,targetFatigue:-1,started:st.tick};
  start(st,zhen);hold(zhou,book);E.tick();
  assert.equal(events(st,'abort').some(e=>e.data.actor==='zhen'&&e.data.actionKind==='read'),true);
  assert.equal(zhou.held,'bookA');assert.notEqual(zhen.held,'bookA');assert.equal(st.reservations['object:bookA'],undefined);
}
{
  // An emergency drops the book, keeps the progress, and does not resume while still thirsty.
  const {st,zhen,book}=scene();hold(zhen,book);start(st,zhen);
  run(zhen,()=>zhen.action?.feedbackUnits===5);zhen.needs.thirst=99;E.tick();
  assert.equal(zhen.activityEpisode.lifecycle,'suspended');assert.deepEqual(zhen.activityEpisode.suspendedProgress,{feedbackUnits:5,feedbackGoal:30});
  assert.notEqual(zhen.held,'bookA');assert.equal(E.activityContinuityResumeOption(st,zhen),null);
}
console.log('book-reading: ok');
