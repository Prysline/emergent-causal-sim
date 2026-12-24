// R4-C1 opt-in observation only; not a routine regression or acceptance deadline.
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {loadProductionBefore} from '../helpers/production-loader.mjs';
globalThis.window=globalThis;
loadProductionBefore('src/ui/core.js');
const A=SimWorldAuthoring,W=SimWorld,E=SimEngine,F=SimFood,I=SimIngredient,SP=SimSpatial,V=SimValidator,K=SimContainerKnowledge;
const args=Object.fromEntries(process.argv.slice(2).map(x=>{const m=/^--(case|seed|ticks)=(.+)$/.exec(x);assert.ok(m,'unknown argument '+x);return [m[1],m[2]];}));
const mode=args.case,seed=Number(args.seed),requested=Number(args.ticks);
assert.ok(['intact','no-initial-food','cat-witness'].includes(mode));
assert.ok([20261121,20261126,20260911].includes(seed));
assert.ok([320,720,1440].includes(requested));
const ticks=mode==='cat-witness'?Math.min(80,requested):requested;
const doc=A.cloneAuthoring(A.DEFAULT_WORLD_AUTHORING);
if(mode==='no-initial-food'){delete doc.entities.objects.readyMealF0;delete doc.entities.objects.ingredientA1;}
if(mode==='cat-witness'){
  // Authored controlled opportunity only: no state edits after reset.
  const meal=doc.entities.objects.readyMealF0;
  delete meal.supportId;meal.position={x:9,y:7,z:0};meal.interactions.eatFrom.mode='reach';
  const cat=doc.residents.orange.initial;
  cat.facing='east';Object.assign(cat.needs,{hunger:80,thirst:0,fatigue:0,sleepNeed:0,social:0,groomingNeed:0});
}
const validation=A.validateAuthoring(doc);assert.equal(validation.ok,true,JSON.stringify(validation.errors));
E.configureResetStateSource('r4c1-'+mode,s=>W.createInitialStateFromAuthoring(doc,s));
E.reset(seed);
const st=E.getState(),sourceId='externalIngredientSupplyA',out=process.env.FOOD_CYCLE_OUT||'artifacts/food-r4c1';
fs.mkdirSync(out,{recursive:true});
const report={mode,seed,requestedTicks:ticks,sha:process.env.GITHUB_SHA??null,release:SimRelease.VERSION,authoring:A.VERSION,initialValidation:V.validateState(st),initialFood:[],initialSourceUnits:st.offMapIngredientSources[sourceId].availableUnits,events:[],decisions:[],samples:[],eventGaps:[],counts:{},actions:{},intakeGrams:{},hunger94Ticks:{},abortReasons:{},chains:[],failure:null};
const traceEnabled=process.env.FOOD_CANDIDATE_TRACE==='1',hashEnabled=process.env.FOOD_CYCLE_HASHES==='1';
const reservationTraceEnabled=traceEnabled||process.env.FOOD_RESERVATION_TRACE==='1';
if(reservationTraceEnabled){
  // Existing synchronous event observer runs before abortAction releases reservations.
  // Read only; never feed this evidence to agents or add canonical history.
  report.reservationConflicts=[];
  report.reservationChanges=[];
  report.supplyReturnReservations=[];
  E.registerEventCreatedListener('diagnostic.foodReservationConflict',({state,event})=>{
    const d=event.data||{};
    if(d.action==='physicalIngredientSupplyReturn'){
      const actor=state.agents[d.actor];
      report.supplyReturnReservations.push({tick:state.tick,eventId:event.id,actor:d.actor,carrier:d.carrier,
        reservations:{...state.reservations},action:actor?.action?JSON.parse(JSON.stringify(actor.action)):null,
        intentId:actor?.activeIntent?.id??null,decisionId:actor?.decisionEvidence?.id??null});
    }
    if(d.action!=='abort'||d.actionKind!=='transferContainedObjects'||d.reason!=='容器已有其他持有者或預約')return;
    const actor=state.agents[d.actor],p=actor?.action;
    if(!p)return;
    const target=SP.objectContainerTarget(state,p.destinationId);
    const keys=['object:'+p.sourceId,(target?.kind==='object'?'object:':'furniture:')+p.destinationId];
    report.reservationConflicts.push({tick:state.tick,eventId:event.id,actor:actor.id,action:JSON.parse(JSON.stringify(p)),intentId:actor.activeIntent?.id??null,decisionId:actor.decisionEvidence?.id??null,
      keys:keys.map(key=>{const ownerId=state.reservations[key]??null,owner=state.agents[ownerId];return {key,ownerId,ownerAction:owner?.action?JSON.parse(JSON.stringify(owner.action)):null,ownerIntentId:owner?.activeIntent?.id??null,ownerDecisionId:owner?.decisionEvidence?.id??null};}),
      destinationHolder:target?.kind==='object'?SP.holderOf(state,p.destinationId)?.id??null:null});
  },10000);
}
let previousReservations={...st.reservations};
function observeReservations(){
  if(!reservationTraceEnabled)return;
  const current={...st.reservations};
  for(const key of new Set([...Object.keys(previousReservations),...Object.keys(current)])){
    const before=previousReservations[key]??null,after=current[key]??null;
    if(before!==after)report.reservationChanges.push({tick:st.tick,key,before,after});
  }
  previousReservations=current;
}
const seen=new Set(),eventMap=new Map(),decisionSeen=new Set();
const candidateTraces=[],foodCandidateDecisions=[],stateHashes=[],feasibilityDecisions=[];
if(traceEnabled){
 assert.equal(typeof E.setFoodCandidateDiagnosticSink,'function','trace-enabled runtime must expose the opt-in observer');
 E.setFoodCandidateDiagnosticSink(row=>candidateTraces.push(row));
 report.candidateTraces=candidateTraces;report.foodCandidateDecisions=foodCandidateDecisions;
 assert.equal(typeof E.setCandidateFeasibilityDiagnosticSink,'function','trace-enabled runtime must expose scoped initial-decision evidence');
 E.setCandidateFeasibilityDiagnosticSink(row=>{if(row.actorKind==='human'&&row.hunger>94)feasibilityDecisions.push(row);});
 report.feasibilityDecisions=feasibilityDecisions;
}
if(hashEnabled)report.stateHashes=stateHashes;
let traceCursor=0;
const recoveryOption=x=>x?.id==='eat'||x?.id==='cookMeal'||(x?.id==='externalSupply'&&x.mode==='physicalIngredient')||((x?.id==='inspectContainer'||x?.id==='transferContainedObjects'||x?.id==='observeArea')&&String(x.decisionProviderId||'').startsWith('food.'));
function observeCandidateDecisions(){
 if(!traceEnabled)return;
 const rows=candidateTraces.slice(traceCursor);traceCursor=candidateTraces.length;
 const groups=new Map();
 for(const row of rows){const key=row.tick+':'+row.actor;const group=groups.get(key)||[];group.push(row);groups.set(key,group);}
 for(const group of groups.values()){
   const {tick,actor,hunger}=group[0],thought=st.thoughts?.[actor];
   if(thought?.tick!==tick)continue;
   const food=(thought.options||[]).filter(recoveryOption).map(x=>({id:x.id,mode:x.mode??null,provider:x.decisionProviderId??null,score:x.score,needChain:x.decisionContributors?.find(c=>c.kind==='needChain')??null}));
   const pick=thought.pick;
   if(st.agents[actor]?.kind!=='human'||hunger<=94)continue;
   foodCandidateDecisions.push({tick,actor,hunger,pick:pick?{id:pick.id,score:pick.score,needChain:pick.decisionContributors?.find(c=>c.kind==='needChain')??null}:null,food,
     classification:!food.length?'absent':recoveryOption(pick)?'selected':'lost',
     providers:group.map(x=>({provider:x.provider,result:x.result,legalAlternatives:x.legalAlternatives??null,reasons:x.reasons}))});
 }
}
function observeStateHash(){
 if(hashEnabled)stateHashes.push({tick:st.tick,rngState:st.rngState,sha256:createHash('sha256').update(JSON.stringify(st)).digest('hex')});
}
const clone=x=>JSON.parse(JSON.stringify(x));
const food=()=>Object.values(st.objects).filter(o=>F.hasMeal(o)||I.hasIngredient(o)).map(o=>({id:o.id,kind:F.hasMeal(o)?'meal':'ingredient',grams:F.hasMeal(o)?F.remainingGrams(o):I.massGrams(o),containedBy:o.containedBy??null,supportId:o.supportId??null,holder:SP.holderOf(st,o.id)?.id??null,position:o.position??null}));
report.initialFood=food();
if(mode==='cat-witness'){
 const cat=st.agents.orange,target={kind:'object',id:'readyMealF0'};
 report.catWitness={contact:SP.isAtInteraction(st,cat,target,'eatFrom'),reachable:Number.isFinite(SP.bestInteractionPositionResult(st,cat,target,'eatFrom')?.traversalCost),canSatisfyHunger:E.canSatisfyHunger(cat)};
}
report.sleepLifecycle={starts:{},wakes:{},deferred:{},shortWakes:{},recovery:{},recoverySteps:[],unresolved:[]};
let lastEventNumber=0;
const inc=(o,k,n=1)=>{o[k]=(o[k]||0)+n;};
function observe(){
  for(const event of [...st.events].reverse()){
    if(seen.has(event.id))continue;
    seen.add(event.id);const e=clone(event),d=e.data||{};
    const serial=Number(e.id.replace(/^e/,''));if(Number.isSafeInteger(serial)&&serial>lastEventNumber+1)report.eventGaps.push({tick:st.tick,after:lastEventNumber,before:serial});
    if(Number.isSafeInteger(serial))lastEventNumber=Math.max(lastEventNumber,serial);
    report.events.push(e);eventMap.set(e.id,e);
    inc(report.counts,(d.action||'none')+':'+(d.phase||''));
    const sleep=report.sleepLifecycle;
    if(d.action==='sleep'&&d.phase==='start')inc(sleep.starts,d.actor);
    if(d.action==='sleepEntryDeferred')inc(sleep.deferred,d.actor+':'+d.reason);
    if(d.action==='sleepWake'){inc(sleep.wakes,d.actor+':'+(d.disturbanceReason||d.wakeKind||d.wakeReason||'unknown'));if(d.sleepTicks<=2)inc(sleep.shortWakes,d.actor);}
    if(d.action==='abort')inc(report.abortReasons,(d.actionKind||'?')+':'+(d.reason||'?'));
    if(d.action==='eat'&&d.phase==='intake'&&d.foodKind==='meal')inc(report.intakeGrams,d.actor,d.intakeGrams);
  }
  for(const a of Object.values(st.agents)){
    const p=a.action,ev=a.decisionEvidence;
    if(st.tick>0){inc(report.actions,a.id+':'+(p?.kind||'idle')+':'+(p?.phase||''));if(a.needs.hunger>94)inc(report.hunger94Ticks,a.id);}
    if(ev?.id&&!decisionSeen.has(ev.id)){decisionSeen.add(ev.id);report.decisions.push({tick:st.tick,actor:a.id,evidence:clone(ev),thought:st.thoughts?.[a.id]?clone(st.thoughts[a.id]):null});}
  }
}
// Actual recovery step evidence, baseline-compatible and not an idle/sleep-phase proxy.
function beforeSleepTick(){return Object.values(st.agents).filter(a=>a.action?.kind==='sleep'&&a.action.phase==='sleeping').map(a=>({actor:a.id,started:a.action.started,ticks:a.action.sleepTicks||0,sleepNeed:a.needs.sleepNeed,fatigue:a.needs.fatigue}));}
function observeSleepRecovery(before){
 for(const b of before){
  const a=st.agents[b.actor],p=a.action;
  const wake=st.events.find(e=>e.tick===st.tick&&e.data?.action==='sleepWake'&&e.data.actor===b.actor);
  const same=p?.kind==='sleep'&&p.phase==='sleeping'&&p.started===b.started;
  const end=same?{sleepTicks:p.sleepTicks,sleepNeed:a.needs.sleepNeed,fatigue:a.needs.fatigue}:wake?.data;
  if(end?.sleepTicks===b.ticks+1){
   const row={tick:st.tick,actor:b.actor,started:b.started,step:end.sleepTicks,minutes:SimWorld.TIME.MINUTES_PER_TICK,sleepNeedRecovered:b.sleepNeed-end.sleepNeed,fatigueRecovered:b.fatigue-end.fatigue,wakeEventId:wake?.id??null};
   report.sleepLifecycle.recoverySteps.push(row);
   const totals=report.sleepLifecycle.recovery[b.actor]??={steps:0,minutes:0,sleepNeed:0,fatigue:0};totals.steps++;totals.minutes+=SimWorld.TIME.MINUTES_PER_TICK;totals.sleepNeed+=row.sleepNeedRecovered;totals.fatigue+=row.fatigueRecovered;
  }else if(!same&&!wake)report.sleepLifecycle.unresolved.push({tick:st.tick,actor:b.actor,started:b.started,priorSleepTicks:b.ticks,afterAction:p?.kind??null});
 }
}
function snapshot(){
 report.samples.push({tick:st.tick,sourceUnits:st.offMapIngredientSources[sourceId].availableUnits,food:food(),
 agents:Object.values(st.agents).map(a=>({id:a.id,needs:clone(a.needs),action:a.action?clone(a.action):null,intent:a.activeIntent?clone(a.activeIntent):null,held:a.held,offMap:a.offMap,position:clone(a.position),containerKnowledge:(a.containerObservations||[]).map(x=>K.readContainer(st,a,x.containerId)),sourceExperiences:clone(a.offMapIngredientExperiences||[]),thought:st.thoughts?.[a.id]?clone(st.thoughts[a.id]):null}))});
}
function ancestors(id,visited=new Set()){
 const pending=[id];while(pending.length){const x=pending.pop();if(!x||visited.has(x))continue;visited.add(x);for(const c of eventMap.get(x)?.causeIds||[])pending.push(c);}return visited;
}
function summary(){
 const relevant=(action,phase)=>report.events.filter(e=>e.data?.action===action&&(phase===undefined||e.data.phase===phase));
 const acquired=relevant('physicalIngredientAcquired'),returns=relevant('physicalIngredientSupplyReturn'),transfers=relevant('objectContainerTransfer'),cooked=relevant('cookMeal','complete'),intakes=relevant('eat','intake').filter(e=>e.data.foodKind==='meal');
 report.chains=acquired.map(e=>{
  const id=e.data.ingredientId,ret=returns.filter(x=>x.data.ingredientIds?.includes(id)),unload=transfers.filter(x=>x.data.objectId===id),cook=cooked.filter(x=>x.data.ingredientId===id);
  const eat=intakes.filter(x=>cook.some(c=>ancestors(x.id).has(c.id)));
  return {ingredientId:id,acquisition:e.id,returnEvents:ret.map(x=>x.id),unloadEvents:unload.map(x=>x.id),cookEvents:cook.map(x=>x.id),intakeEvents:eat.map(x=>x.id),consumers:[...new Set(eat.map(x=>x.data.actor))],intakeGrams:eat.reduce((n,x)=>n+x.data.intakeGrams,0),causalComplete:eat.some(x=>{const a=ancestors(x.id);return a.has(e.id)&&ret.some(y=>a.has(y.id))&&unload.some(y=>a.has(y.id))&&cook.some(y=>a.has(y.id));})};
 });
 report.completedTicks=st.tick;
 report.finalFood=food();report.finalSourceUnits=st.offMapIngredientSources[sourceId].availableUnits;
 report.materialLedger={initialGrams:report.initialFood.reduce((n,x)=>n+x.grams,0),acquiredGrams:acquired.reduce((n,x)=>n+(x.data.amountGrams||0),0),consumedGrams:intakes.reduce((n,x)=>n+x.data.intakeGrams,0),finalGrams:report.finalFood.reduce((n,x)=>n+x.grams,0),cookingOutflowGrams:cooked.reduce((n,x)=>n+(x.data.processOutflowMassGrams||0),0)};
 const m=report.materialLedger;m.unexplainedGrams=m.initialGrams+m.acquiredGrams-m.consumedGrams-m.finalGrams-m.cookingOutflowGrams;
 return {mode,seed,tick:st.tick,sourceUnits:report.finalSourceUnits,acquisitions:acquired.length,returns:returns.length,transfers:transfers.length,cooks:cooked.length,intakeGrams:report.intakeGrams,completeChains:report.chains.filter(c=>c.causalComplete).length,materialLedger:m,eventGaps:report.eventGaps,hunger94Ticks:report.hunger94Ticks,abortReasons:report.abortReasons,catWitness:report.catWitness,failure:report.failure,initialValidation:report.initialValidation.issueCount,finalValidation:report.finalValidation?.issueCount};
}
// Developer-only projections from the recorded initial decision; no Engine query.
function summarizeFeasibility(){
 const counts={},absenceEvidence={},lossEvidence={},foodDispositions={},foodUplift={},downstreamAvailability={},proofLimits={},notEvaluatedByRoot={},witnesses={};
 const isFood=x=>recoveryOption({...x,decisionProviderId:x.provider});
 for(const row of feasibilityDecisions){
   const raw=row.events.find(e=>e.stage==='rawCandidates')?.candidates||[];
   const final=row.events.find(e=>e.stage==='finalRanking')?.candidates||[];
   const foodRaw=raw.filter(isFood),foodFinal=final.filter(isFood),refs=new Set(foodRaw.map(x=>x.candidateRef));
   const classification=!foodRaw.length?'candidateAbsent':!foodFinal.length?'allFoodEliminated':isFood(final[0])?'candidateSelected':'candidateLost';
   inc(counts,classification);
   const evidenceKeys=new Set();
   for(const event of row.events){
     if((event.stage==='foodEvidence'||event.stage==='directEatEvidence')&&event.reason){
       const key=(event.provider?event.provider+':':'')+event.reason+(event.detail?':'+event.detail:'');
       evidenceKeys.add(key);
       if(!witnesses[key])witnesses[key]={tick:row.tick,actor:row.actor,...event};
     }
     if(event.stage==='candidateDisposition'&&refs.has(event.candidateRef)){
       inc(foodDispositions,event.disposition);inc(foodUplift,event.uplift);
     }
     if(event.stage==='downstreamProof'&&refs.has(event.candidateRef))inc(downstreamAvailability,event.availability);
     if(event.stage==='proofLimit')inc(proofLimits,event.reason);
   }
   for(const key of evidenceKeys){
     if(classification==='candidateAbsent'||classification==='allFoodEliminated')inc(absenceEvidence,key);
     else if(classification==='candidateLost')inc(lossEvidence,key);
   }
   const visited=new Map();
   for(const event of row.events)if(event.stage==='proofVisit'){
     const set=visited.get(event.rootId)||new Set();set.add(event.nodeId);visited.set(event.rootId,set);
   }
   // A domain node can be computed but not visited by the bounded solver.
   // Keep these distinct from actual Unknown or Blocked results.
   row.notEvaluatedNodes=[];
   for(const root of row.events.filter(e=>e.stage==='proofRoot'&&e.result==='declared')){
     const seen=visited.get(root.rootId)||new Set();
     for(const node of root.nodes)if(!seen.has(node.id)){
       row.notEvaluatedNodes.push({rootId:root.rootId,nodeId:node.id,candidateRef:node.candidateRef});
       inc(notEvaluatedByRoot,root.rootId);
     }
   }
 }
 return {counts,absenceEvidence,lossEvidence,foodDispositions,foodUplift,downstreamAvailability,proofLimits,notEvaluatedByRoot,witnesses};
}
function flush(){
 const s=summary();
 if(traceEnabled)report.feasibilitySummary=summarizeFeasibility();
 fs.writeFileSync(out+'/report.json',JSON.stringify(report,null,2));console.log('R4C1 '+JSON.stringify(s));
 if(reservationTraceEnabled&&(report.finalValidation||report.failure))console.log('FOOD_RESERVATION_CONFLICTS '+JSON.stringify({mode,seed,conflicts:report.reservationConflicts}));
 if(traceEnabled&&(report.finalValidation||report.failure))console.log('FOOD_FEASIBILITY_TRACE '+JSON.stringify({mode,seed,tick:st.tick,...report.feasibilitySummary}));
 if(traceEnabled){
  const counts={},absenceReasons={},sleepCounts={},witnesses={},inheritedCandidates={},inheritedAdoptions={};
  for(const row of foodCandidateDecisions){
   inc(counts,row.classification);
   for(const option of row.food)if(option.needChain)inc(inheritedCandidates,row.actor+':'+option.id);
   if(row.pick?.needChain){inc(inheritedAdoptions,row.actor+':'+row.pick.id);if(!witnesses.inherited)witnesses.inherited=row;}
   if(row.pick?.id==='sleep')inc(sleepCounts,row.classification);
   if(!witnesses[row.classification])witnesses[row.classification]=row;
   if(row.classification==='absent')for(const p of row.providers)for(const k of Object.keys(p.reasons))inc(absenceReasons,k);
  }
  console.log('FOOD_CANDIDATE_TRACE '+JSON.stringify({mode,seed,tick:st.tick,counts,sleepCounts,absenceReasons,inheritedCandidates,inheritedAdoptions,witnesses}));
 }
}
try{
 observe();observeStateHash();snapshot();flush();
 for(let n=0;n<ticks;n++){const before=beforeSleepTick();E.tick();observeSleepRecovery(before);observe();observeReservations();observeCandidateDecisions();observeStateHash();if(st.tick%40===0||n===ticks-1){snapshot();flush();}}
 report.finalValidation=V.validateState(st);
}catch(e){report.failure={tick:st.tick,message:String(e),stack:e.stack};process.exitCode=1;}
finally{if(traceEnabled){E.setFoodCandidateDiagnosticSink(null);E.setCandidateFeasibilityDiagnosticSink(null);}flush();}
if(report.initialValidation.issueCount!==0||report.finalValidation?.issueCount!==0)process.exitCode=1;
// Zero food cycles or no pet intake are diagnostic findings, not automatic test failure.
