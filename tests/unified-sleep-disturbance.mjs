import assert from 'node:assert/strict';
import {loadProductionBefore} from './helpers/production-loader.mjs';
globalThis.window=globalThis;
loadProductionBefore('src/ui/core.js');
const E=SimEngine,SP=SimSpatial,U=SimUsage,V=SimValidator,SC=SimSleepConflict,W=SimWorld,A=SimWorldAuthoring;
const doc=A.cloneAuthoring(A.DEFAULT_WORLD_AUTHORING);
doc.usageAssignments=[{id:'zhen-sleep-left',principal:{kind:'agent',id:'zhen'},activity:'sleep',target:{kind:'slot',id:'bed:left'}}];
doc.claimEligibility=[{id:'left-claimable',activity:'sleep',target:{kind:'slot',id:'bed:left'}}];
E.configureResetStateSource('unified-sleep-fixture',seed=>W.createInitialStateFromAuthoring(doc,seed));
const reset=(seed=20260911)=>{E.reset(seed);const st=E.getState(),a=st.agents.zhen;for(const other of Object.values(st.agents))if(other!==a)other.offMap=true;st.minute=180;st.noiseEvents=[];Object.assign(a.needs,{hunger:0,thirst:0,sleepNeed:80,fatigue:40,social:0,stimulation:0,relaxation:0});a.traits.circadianPattern='diurnal';a.traits.circadianPhaseOffsetMinutes=-SimWorld.SPECIES_PROFILES.human.circadianPhaseOffsetMinutes;/* fixture clock: effective phase 0 */return {st,a};};
const events=(st,action)=>st.events.filter(e=>e.data?.action===action);
const near=(st,a,id='bed:left')=>{const slot=SP.getSlot(st,id),node=SP.slotApproachNodes(st,slot,a,'walk')[0];assert.ok(node);a.position={...node};a.posture={kind:'standing',slotId:null,furnitureId:null};return slot;};
const bind=(st,a)=>{a.action=E.buildAction(a,{id:'sleep'});assert.ok(a.action,'fixture must pass canonical builder');E.ensureIntentForAction(st,a);E.adoptDecisionEvidence(st,a,a.action,{source:{type:'test',tick:st.tick,intentKind:'sleep'},contributors:E.decisionContributorsForAction(a,'sleep'),utility:E.baseUtilityForAction(a,'sleep')});return a.action;};
const settle=(st,a,slot)=>{const p=bind(st,a);p.phase='settle';p.sleepTarget={kind:'slot',id:slot.id,position:{...a.position},slotPosition:{...slot.position}};st.reservations['slot:'+slot.id]=a.id;return p;};
const equal=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);
assert.equal(E.SLEEP_DISTURBANCE_VERSION,'sleep-disturbance-v1');
{
 const {st,a}=reset();st.minute=540;
 for(const [value,expected] of [[0,0],[70,0],[82,45],[94,90],[100,96]]){a.needs.hunger=value;const d=E.evaluateSleepDisturbance(st,a);equal(d.hungerDisturbance,expected);equal(d.utilityPenalty,.2*expected);}
 a.needs.thirst=100;const d=E.evaluateSleepDisturbance(st,a);assert.equal(d.primaryReason,'thirst');assert.equal(d.disturbance,96);assert.equal(d.noiseKnown,false);assert.equal(d.noise,null);assert.equal(d.noiseDisturbance,null);
 const before=JSON.stringify(st);E.evaluateSleepDisturbance(st,a);E.sleepBodyEligibility(st,a);assert.equal(JSON.stringify(st),before,'evaluation must be read-only including RNG');
 a.needs.thirst=0;a.needs.sleepNeed=75;const original=SP.sleepTargets;let calls=0;SP.sleepTargets=(...args)=>{calls++;return original(...args);};try{assert.equal(E.buildAction(a,{id:'sleep'}),null);assert.equal(E.baseUtilityForAction(a,'sleep'),0);assert.equal(calls,0,'body rejection must precede spatial query');}finally{SP.sleepTargets=original;}
 st.minute=180;a.needs.sleepNeed=100;assert.ok(E.buildAction(a,{id:'sleep'}),'Hunger100 does not categorically forbid sleep');
 const slot=near(st,a);settle(st,a,slot);E.tick();assert.equal(a.action?.phase,'sleeping');E.tick();assert.equal(a.action?.phase,'sleeping','extreme pressure can maintain sleep despite Hunger100');
}
{
 const {st,a}=reset();st.minute=540;a.needs.sleepNeed=90;a.needs.hunger=80;
 const expected=42+90*.55-.2*37.5;equal(E.baseUtilityForAction(a,'sleep'),expected);
 const d=E.evaluateSleepDisturbance(st,a);assert.equal(d.entryAllowed,true);
 a.needs.sleepNeed=75;a.needs.hunger=90;const boundary=E.evaluateSleepDisturbance(st,a);assert.equal(boundary.maintenanceAllowed,true);assert.equal(boundary.entryAllowed,false);
 a.needs.hunger=0;a.needs.sleepNeed=80;
 const cat=st.agents.orange;cat.traits.circadianPattern='diurnal';cat.traits.circadianPhaseOffsetMinutes=0;Object.assign(cat.needs,{hunger:0,thirst:0,sleepNeed:80});
 assert.equal(E.sleepProfile(a).noiseWakeThreshold,30);assert.equal(E.sleepProfile(cat).noiseWakeThreshold,26);
 const position=a.position,background=SP.noiseAt(st,position);E.addNoise(position,30-background,3,'test');
 equal(E.evaluateSleepDisturbance(st,a,{position}).noiseDisturbance,90);assert.ok(E.evaluateSleepDisturbance(st,cat,{position}).noiseDisturbance>90);
 a.traits.circadianPattern='nocturnal';st.minute=180;equal(E.evaluateSleepDisturbance(st,a).resistance,74.5);a.traits.circadianPattern='diurnal';equal(E.evaluateSleepDisturbance(st,a).resistance,85.5);
}
{
 const {st,a}=reset();a.needs.hunger=100;a.needs.sleepNeed=75;st.minute=540;
 a.activeIntent={id:'intent:zhen:test:open-sleep',kind:'sleep',createdTick:st.tick,lifecycle:'open',source:{type:'test',tick:st.tick}};
 assert.equal(E.planOpenIntent(st,a),false);assert.equal(a.action,null);assert.equal(a.activeIntent,null);assert.equal(events(st,'sleepEntryDeferred').length,1);
 a.needs.sleepNeed=100;st.minute=180;a.activeIntent={id:'intent:zhen:test:open-sleep-2',kind:'sleep',createdTick:st.tick,lifecycle:'open',source:{type:'test',tick:st.tick}};
 assert.equal(E.planOpenIntent(st,a),true);assert.equal(a.decisionEvidence.source.type,'hardReplan');const evidence=a.decisionEvidence.contributors.find(x=>x.kind==='sleepDisturbance');assert.equal(evidence.evidence.hungerDisturbance,96);
}
{
 const {st,a}=reset();const slot=near(st,a);
 // A claimable but unassigned slot is necessary to prove that unsuccessful use cannot acquire a claim.
 st.usageAssignments=[];assert.equal(U.agentClaimDecision(st,a,'sleep',{kind:'slot',id:slot.id}).acquire,true);
 const p=settle(st,a,slot),old=JSON.stringify(a.decisionEvidence);p.phase='move';
 a.needs.hunger=100;a.needs.sleepNeed=75;E.tick();
 const defer=events(st,'sleepEntryDeferred')[0];assert.ok(defer);assert.equal(defer.data.owner,a.id);assert.equal(defer.data.visibility,'private');assert.equal(defer.data.disturbanceEvidence.primaryReason,'hunger');
 assert.equal(a.action,null);assert.equal(a.activeIntent,null);assert.equal(st.reservations['slot:'+slot.id],undefined);assert.equal(events(st,'sleep').some(e=>e.data.phase==='start'),false);assert.equal(events(st,'sleepWake').length,0);assert.equal(U.activeClaims(st,'sleep').length,0);assert.equal(E.usageHabit(st,a,'sleep',{kind:'slot',id:slot.id}),null);
 assert.ok(!a.episodicMemories.some(m=>m.sourceEventId===defer.id));assert.equal(JSON.stringify(a.decisionEvidence),old,'later evaluation must not overwrite adopted evidence');
}
{
 const {st,a}=reset();const slot=near(st,a);settle(st,a,slot);E.addNoise(slot.position,200,3,'test');const before=a.needs.sleepNeed;
 E.tick();assert.ok(events(st,'sleepEntryDeferred').some(e=>e.data.disturbanceEvidence.primaryReason==='noise'));assert.ok(a.needs.sleepNeed>=before,'no sleep recovery before actual settle');
 assert.equal(E.assessSleepOpportunity(st,a,slot).entryAllowed,false);assert.equal(E.sleepOpportunityTargets(st,a).some(t=>t.id===slot.id),false);
 const remote=SP.allSlots(st).find(s=>s.canSleep&&!E.assessSleepOpportunity(st,a,s).noiseKnown);assert.ok(remote,'fixture must include a remote opportunity');assert.equal(E.assessSleepOpportunity(st,a,remote).entryAllowed,true);
 E.tick();E.tick();assert.equal(E.assessSleepOpportunity(st,a,slot).entryAllowed,true,'expired TTL must not leave persistent sleep ban');
}
{
 const {st,a}=reset();const slot=near(st,a);
 assert.equal(U.agentClaimDecision(st,a,'sleep',{kind:'slot',id:slot.id}).reason,'authoritativeAssignment');
 st.usageAssignments=[];assert.equal(U.agentClaimDecision(st,a,'sleep',{kind:'slot',id:slot.id}).acquire,true);
 settle(st,a,slot);E.tick();assert.equal(a.action?.phase,'sleeping');
 const start=events(st,'sleep').find(e=>e.data.phase==='start');assert.ok(start);
 const claims=U.activeClaims(st,'sleep');assert.equal(claims.length,1);assert.equal(claims[0].claimant.id,a.id);assert.equal(claims[0].target.id,slot.id);assert.equal(claims[0].sourceEventId,start.id);
 E.addNoise(slot.position,200,3,'test');E.tick();const wake=events(st,'sleepWake')[0];assert.ok(wake);assert.equal(wake.data.wakeKind,'persistent');assert.equal(wake.data.disturbanceReason,'noise');assert.equal(wake.data.sleepTicks,1);assert.deepEqual(wake.causeIds,[],'persistent noise must not attribute an interaction actor');assert.equal(a.posture.kind,'lying');
}
{
 const {st,a}=reset();a.position={...SP.bestInteractionPositionResult(st,a,{kind:'object',id:'bookA'},'pickup').position};delete st.objects.bookA.supportId;a.held='bookA';a.action=E.buildAction(a,{id:'read',targetObject:'bookA'});assert.equal(a.action?.phase,'toBook');a.action.phase='reading';a.action.feedbackUnits=1;E.ensureIntentForAction(st,a);E.tick();const id=a.activityEpisode.id;
 st.minute=900;Object.assign(a.needs,{sleepNeed:96,hunger:95,thirst:0});assert.equal(E.buildAction(a,{id:'sleep'}),null);E.tick();assert.equal(events(st,'read')[0]?.data.stoppedFor,'hunger','hunger ends the reading; the inadmissible sleep emergency must not');assert.equal(a.activityEpisode.id,id);assert.equal(a.activityEpisode.lifecycle,'completed');assert.equal(events(st,'activitySuspended').length,0);assert.ok(!events(st,'intentPreempt').some(e=>e.data.emergencyNeed==='sleepNeed'));
}
{
 const {st,a}=reset();near(st,a);const slot=SP.getSlot(st,'bed:left'),cat=st.agents.orange;cat.offMap=false;cat.position={...slot.position};cat.posture={kind:'lying',slotId:slot.id,furnitureId:slot.furnitureId};cat.needs.sleepNeed=80;cat.action={kind:'sleep',phase:'sleeping',sleepTicks:0,started:st.tick,wait:0};E.ensureIntentForAction(st,cat);
 assert.ok(SC.hasPreferredSleepConflict(st,a));E.addNoise(slot.position,200,3,'test');assert.equal(SC.hasPreferredSleepConflict(st,a),false,'confirmed unsuitable target must not initiate conflict');
}
{
 // Exercise real social Action and real sleeping Action in one production tick.
 // Geometry comes from the current authored world, never a historic XY coordinate.
 let witness=false;const attempts=[];
 for(let seed=20260911;seed<20260923&&!witness;seed++){
  const {st,a}=reset(seed),cat=st.agents.orange,slot=SP.getSlot(st,'bed:left');
  cat.offMap=false;assert.ok(slot?.canSleep&&SP.slotAllows(slot,cat)&&SP.slotPoseFits(slot,cat,'lying'),'fixture sleeper must fit the real slot');
  cat.position={...slot.position};cat.posture={kind:'lying',slotId:slot.id,furnitureId:slot.furnitureId};
  cat.traits.circadianPattern='diurnal';cat.traits.circadianPhaseOffsetMinutes=0;
  Object.assign(cat.needs,{sleepNeed:80,hunger:100,thirst:0});
  cat.action={kind:'sleep',phase:'sleeping',sleepTicks:0,sleepTarget:{kind:'slot',id:slot.id,position:{...slot.position}},started:st.tick,wait:0};E.ensureIntentForAction(st,cat);
  const target={kind:'agent',id:cat.id},approach=SP.bestInteractionPositionResult(st,a,target,'social');
  assert.ok(approach?.position,'fixture requires reachable canonical pet contact geometry');
  a.position={...approach.position};a.posture={kind:'standing',slotId:null,furnitureId:null};
  assert.ok(SP.isAtInteraction(st,a,target,'social'),'fixture must satisfy actual social contact before ticking');
  assert.ok(E.canPetAnimal(a,cat));assert.equal(E.interactionWakeChance(cat,18),0,'fixture touch must be insufficient at initial sleep pressure');
  const d=E.evaluateSleepDisturbance(st,cat,{phase:'maintenance',position:cat.position});
  assert.equal(d.primaryReason,'hunger');assert.equal(d.maintenanceAllowed,false,'independent persistent stimulus must be sufficient');
  a.action={kind:'petAnimal',phase:'interact',targetAgent:cat.id,started:st.tick,wait:0};E.ensureIntentForAction(st,a);
  const priorRelationship=JSON.stringify(cat.relationships?.[a.id]??null);
  E.tick();
  const contact=events(st,'petAnimal').find(e=>e.tick===st.tick&&e.data.actor===a.id&&e.data.target===cat.id);
  const miss=events(st,'sleepDisturbance').find(e=>e.tick===st.tick&&e.data.target===cat.id&&e.causeIds.includes(contact?.id));
  const wake=events(st,'sleepWake').find(e=>e.tick===st.tick&&e.data.actor===cat.id);
  attempts.push({seed,contact:contact?.id??null,miss:miss?.id??null,wake:wake?.data.wakeKind??null,reason:wake?.data.disturbanceReason??null,actorPhase:a.action?.phase??null,catPhase:cat.action?.phase??null});
  // Core shuffles agents. A wake-first trial is not the required counterexample.
  if(!contact||!miss||!wake||wake.data.wakeKind!=='persistent')continue;
  assert.ok(st.events.indexOf(contact)>st.events.indexOf(miss)&&st.events.indexOf(miss)>st.events.indexOf(wake),'contact -> failed stimulus -> independent wake must be actual event order');
  assert.equal(wake.data.disturbanceReason,'hunger');assert.ok(!wake.causeIds.includes(contact.id));assert.equal(E.isSleeping(cat),false);
  assert.ok(!cat.episodicMemories.some(m=>m.sourceEventId===contact.id||m.sourceEventId===miss.id));
  assert.equal(JSON.stringify(cat.relationships?.[a.id]??null),priorRelationship,'unobserved failed touch must not create responder relationship evidence');
  witness=true;
 }
 assert.ok(witness,'bounded deterministic fixture must exercise failed contact then independent persistent wake in one tick: '+JSON.stringify(attempts));
}
console.log('unified-sleep-disturbance: ok');
