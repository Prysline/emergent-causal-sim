(() => {
  const E=window.SimEngine,W=window.SimWorld,SP=window.SimSpatial;if(!E||!W||!SP)return;
  const VERSION=W.MEMORY_SCHEMA_VERSION||'11.42.0-usage-preference-sleep';
  const MAX_EPISODIC_MEMORIES=W.MAX_EPISODIC_MEMORIES||64;
  const EPISODIC_OBSERVATION_RANGE=W.EPISODIC_OBSERVATION_RANGE||4;
  const NON_EPISODIC_ACTIONS=new Set(['wait','abort','restReroute','intentReconsider','socialWaitEnded','catRequestExpired']);
  const deferredCoreEvents=[];
  const USAGE_HABIT_GAIN=Object.freeze({sleep:.30}),USAGE_HABIT_HALF_LIFE=Object.freeze({sleep:W.TIME.ticksFromReference(720)});
  const usageHabitKey=(activity,target)=>`${activity}|${target?.kind||'unknown'}:${target?.id||''}`;
  function effectiveUsageHabitStrength(st,a,activity,target){
    const h=a?.usageHabits?.[usageHabitKey(activity,target)];if(!h)return 0;
    const halfLife=USAGE_HABIT_HALF_LIFE[activity];
    if(!Number.isFinite(halfLife)||halfLife<=0)return Math.max(0,Math.min(1,Number(h.strength)||0));
    const age=Math.max(0,(Number(st?.tick)||0)-(Number(h.lastUsedTick)||0));
    return Math.max(0,Math.min(1,(Number(h.strength)||0)*Math.pow(.5,age/halfLife)));
  }
  function usageHabit(st,a,activity,target){const h=a?.usageHabits?.[usageHabitKey(activity,target)];return h?{...h,effectiveStrength:effectiveUsageHabitStrength(st,a,activity,target)}:null;}
  function consolidateUsageHabit(st,a,activity,target,{usedTick=st?.tick,sourceMemoryId=null}={}){
    if(!a||activity!=='sleep'||target?.kind!=='slot'||!target.id)return null;
    a.usageHabits??={};const key=usageHabitKey(activity,target),current=a.usageHabits[key],effective=current?effectiveUsageHabitStrength(st,a,activity,target):0,gain=USAGE_HABIT_GAIN[activity]||.2,next=Math.max(0,Math.min(1,effective+gain*(1-effective)));
    const summary={activity,target:{kind:target.kind,id:target.id},strength:next,lastUsedTick:Number(usedTick)||0,useCount:(Number(current?.useCount)||0)+1,lastSourceMemoryId:sourceMemoryId||null};
    a.usageHabits[key]=summary;return summary;
  }

  // Latest actor-private observation, never a current inventory mirror.
  const CONTAINER_KNOWLEDGE_VERSION=W.CONTAINER_KNOWLEDGE_VERSION,FRESH_TICKS=W.CONTAINER_KNOWLEDGE_FRESH_TICKS;
  if(!CONTAINER_KNOWLEDGE_VERSION||!Number.isSafeInteger(FRESH_TICKS)||FRESH_TICKS<=0)throw new Error('Container Knowledge requires its Memory schema.');
  const clone=value=>JSON.parse(JSON.stringify(value));
  function assertActor(st,a){
    if(st!==E.getState()||st.agents?.[a?.id]!==a||!Array.isArray(a.containerObservations))
      throw new Error('Container knowledge requires the live canonical actor and initialized Memory.');
  }
  function itemObservation(item,tick){
    return {objectId:item.id,observedTick:tick,ingredientTypeId:item.ingredient?.typeId||null,
      meal:item.meal!==undefined,volumeCubicMeters:window.SimObjectStorageVolume.physicalVolumeCubicMeters(item)};
  }
  function replaceRecord(records,key,value,record){
    const index=records.findIndex(x=>x[key]===value);
    if(index<0)records.push(record);else records[index]=record;
    records.sort((a,b)=>a[key].localeCompare(b[key]));
  }
  function readContainer(st,a,containerId){
    const record=a?.containerObservations?.find(x=>x.containerId===containerId);
    if(!record)return null;
    return {...clone(record),fresh:Number.isSafeInteger(record.observedTick)&&st.tick-record.observedTick<FRESH_TICKS,
      recentItems:clone(record.items.filter(x=>st.tick-x.observedTick<FRESH_TICKS))};
  }
  function commitInspection(st,a,evidence,eventId){
    assertActor(st,a);
    const event=st.causes?.[eventId];
    if(!evidence||evidence.actorId!==a.id||evidence.observedTick!==st.tick||E.isSleeping(a)||!a.action
      ||event?.tick!==st.tick||event.data?.actor!==a.id||event.data?.action!=='inspectContainer'
      ||event.data?.sourceId!==evidence.sourceId)return null;
    const observed=E.inspectContainedObjects(a,evidence.sourceId);
    if(!observed||JSON.stringify(observed.objectIds)!==JSON.stringify(evidence.objectIds))return null;
    const container=SP.objectContainerTarget(st,evidence.sourceId);
    const record={containerId:container.id,containerKind:container.kind,observedTick:st.tick,
      sourceEventId:eventId||null,items:observed.objectIds.map(id=>itemObservation(st.objects[id],st.tick))};
    replaceRecord(a.containerObservations,'containerId',container.id,record);
    return clone(record);
  }
  // This is an execution-only projection of one's own committed mutation. It does
  // not refresh the full inspection timestamp or observe anyone else's changes.
  function recordOwnTransfer(st,a,objectId,fromId,toId){
    assertActor(st,a);
    if(fromId){
      const previous=a.containerObservations.find(x=>x.containerId===fromId);
      if(previous){previous.items=previous.items.filter(x=>x.objectId!==objectId);previous.lastChangedTick=st.tick;}
    }
    if(toId){
      const item=st.objects?.[objectId],target=SP.objectContainerTarget(st,toId);
      if(!item||item.containedBy!==toId||!target)throw new Error('Own transfer evidence requires committed containment.');
      const previous=a.containerObservations.find(x=>x.containerId===toId);
      const record=previous||{containerId:toId,containerKind:target.kind,observedTick:null,sourceEventId:null,items:[]};
      replaceRecord(record.items,'objectId',objectId,itemObservation(item,st.tick));record.lastChangedTick=st.tick;
      replaceRecord(a.containerObservations,'containerId',toId,record);
    }
  }
  function recordSourceExperience(st,a,sourceId,status,eventId){
    assertActor(st,a);
    if(!a.knownOffMapIngredientSourceIds.includes(sourceId))return null;
    const event=st.causes?.[eventId];
    if(!a.offMap||!event||event.data?.actor!==a.id||event.data?.sourceId!==sourceId
      ||!['acquired','exhausted'].includes(status)
      ||event.data.action!==(status==='acquired'?'physicalIngredientAcquired':'physicalIngredientSourceExhausted'))
      throw new Error('Source experience requires the actor’s actual off-map outcome.');
    const record={sourceId,status,observedTick:st.tick,sourceEventId:eventId};
    replaceRecord(a.offMapIngredientExperiences,'sourceId',sourceId,record);
    return clone(record);
  }
  window.SimContainerKnowledge=Object.freeze({VERSION:CONTAINER_KNOWLEDGE_VERSION,FRESH_TICKS,readContainer,commitInspection,recordOwnTransfer,recordSourceExperience});

  function normalizeMemoryState(st){
    for(const a of Object.values(st?.agents||{})){
      if(!Array.isArray(a.episodicMemories))a.episodicMemories=[];
      if(!a.usageHabits||typeof a.usageHabits!=='object'||Array.isArray(a.usageHabits))a.usageHabits={};
      const seen=new Set(),clean=[];
      for(const m of a.episodicMemories){if(!m||!m.sourceEventId||seen.has(m.sourceEventId))continue;seen.add(m.sourceEventId);clean.push(m);}
      a.episodicMemories=clean;pruneAgentMemories(st,a);
    }
    return st;
  }
  function parsePositionRef(ref){
    if(ref&&typeof ref==='object'&&Number.isFinite(ref.x)&&Number.isFinite(ref.y)){const p={x:Number(ref.x),y:Number(ref.y)},z=Number(ref.z??0);if(Number.isInteger(z)&&z!==0)p.z=z;return p;}
    if(typeof ref!=='string')return null;
    let tail=ref.split('|').pop()||ref;if(tail.startsWith('tile:'))tail=tail.slice(5);
    const m=tail.match(/^(-?\d+),(-?\d+)(?:,(-?\d+))?$/);if(!m)return null;const p={x:Number(m[1]),y:Number(m[2])},z=Number(m[3]??0);if(Number.isInteger(z)&&z!==0)p.z=z;return p;
  }
  function eventPosition(st,e){
    const d=e?.data||{},fromData=parsePositionRef(d.position);if(fromData)return fromData;
    const actor=d.actor&&st.agents?.[d.actor];if(actor?.position)return SP.clonePos(actor.position);
    const target=d.target&&st.agents?.[d.target];if(target?.position)return SP.clonePos(target.position);
    return null;
  }
  function isSuccessfulResourceTransferConsequence(st,e){
    const d=e?.data||{};
    if(!e||!d.actor||!d.resource||!d.from||!d.to||!Number.isFinite(d.amount))return false;
    return (e.causeIds||[]).some(id=>st?.causes?.[id]?.data?.action==='pour');
  }
  function episodicPolicyForEvent(st,e){
    const d=e?.data||{};
    if(!e)return {episodic:false,reason:'missingEvent'};
    if(e.type==='system')return {episodic:false,reason:'systemEvent'};
    if(d.visibility==='private')return {episodic:false,reason:'privateVisibility'};
    if(d.phase==='plan')return {episodic:false,reason:'planPhase'};
    if(isSuccessfulResourceTransferConsequence(st,e))return {episodic:false,reason:'successfulResourceTransferConsequence'};
    if(!d.action)return {episodic:false,reason:'noObservableAction'};
    if(NON_EPISODIC_ACTIONS.has(d.action))return {episodic:false,reason:'nonEpisodicAction'};
    return {episodic:true,reason:'observableWorldAction'};
  }
  function isWorldObservableEvent(e){return episodicPolicyForEvent(E.getState?.(),e).episodic;}
  function canObserveEvent(st,a,e){
    if(!a||!e||!episodicPolicyForEvent(st,e).episodic)return false;const d=e.data||{};
    if(a.id===d.actor)return true;if(d.action==='physicalIngredientAcquired')return false;if(a.offMap||E.isSleeping?.(a))return false;
    if(a.id===d.target){
      // A failed instantaneous stimulus remains unobserved even if a different
      // later cause wakes this target before deferred core-event observation.
      if(d.action==='sleepDisturbance'||(d.socialBid===true&&d.conflictContext==='sleepSlotConflict'&&d.perceivedByTarget===false))return false;
      if(['attentionStimulus','petAnimal','seekHuman'].includes(d.action)&&Object.values(st.causes||{}).some(outcome=>outcome.data?.action==='sleepDisturbance'&&outcome.data?.target===a.id&&(outcome.causeIds||[]).includes(e.id)))return false;
      return true;
    }
    const p=eventPosition(st,e);if(!p||!a.position)return false;const ar=SP.roomAt?.(st,a.position),er=SP.roomAt?.(st,p);if(ar&&er&&ar!==er)return false;
    return (SP.manhattan?.(a.position,p)??Infinity)<=EPISODIC_OBSERVATION_RANGE;
  }
  function observableProjection(st,e){
    const d=e?.data||{},p=eventPosition(st,e);let positionRef=null;
    if(typeof d.position==='string')positionRef=d.position;else if(d.position&&typeof d.position==='object')positionRef=E.positionRef?.(d.position)||SP.key(d.position);else if(p)positionRef=E.positionRef?.(p)||SP.key(p);
    const observed={action:String(d.action||''),actorId:d.actor||null,targetId:d.target||null,positionRef:positionRef||null};
    if(d.slot!=null)observed.slotId=d.slot;
    if(d.furniture!=null)observed.furnitureId=d.furniture;
    return observed;
  }
  function pruneAgentMemories(st,a){
    if(!Array.isArray(a?.episodicMemories))return [];
    if(typeof E.pruneAgentMemoriesBySalience==='function')return E.pruneAgentMemoriesBySalience(st,a);
    const removed=[];while(a.episodicMemories.length>MAX_EPISODIC_MEMORIES)removed.push(a.episodicMemories.shift());return removed;
  }
  function rememberObservedEvent(st,a,e,observedTick=st.tick){
    if(!canObserveEvent(st,a,e))return null;if(!Array.isArray(a.episodicMemories))a.episodicMemories=[];
    const existing=a.episodicMemories.find(m=>m.sourceEventId===e.id);if(existing){existing.lastObservedTick=Math.max(existing.lastObservedTick??existing.observedTick??0,observedTick);return existing;}
    const memory={id:`memory:${a.id}:${e.id}`,kind:'episodic',sourceEventId:e.id,observedTick,lastObservedTick:observedTick,observed:observableProjection(st,e)};
    a.episodicMemories.push(memory);
    if(a.id===e.data?.actor&&e.data?.action==='sleep'&&e.data?.phase==='start'&&e.data?.slot)consolidateUsageHabit(st,a,'sleep',{kind:'slot',id:e.data.slot},{usedTick:e.tick,sourceMemoryId:memory.id});
    if(typeof E.onEpisodicMemoryCreated==='function')E.onEpisodicMemoryCreated(st,a,memory);pruneAgentMemories(st,a);return memory;
  }
  function observeEventForMemories(st,e,observedTick=st.tick){if(!episodicPolicyForEvent(st,e).episodic)return [];const out=[];for(const a of Object.values(st?.agents||{})){const m=rememberObservedEvent(st,a,e,observedTick);if(m)out.push({agentId:a.id,memory:m});}return out;}
  function onEventCreated({state:st,event,duringCoreTick}){if(!st||!event)return;if(duringCoreTick){deferredCoreEvents.push(event);return;}observeEventForMemories(st,event,event.tick);}
  function flushDeferredCoreEvents(st){const pending=deferredCoreEvents.splice(0);for(const event of pending)observeEventForMemories(st,event,event.tick);return pending.length;}
  function resetMemoryRuntime(st){deferredCoreEvents.length=0;return normalizeMemoryState(st);}

  if(!E.registerEventCreatedListener)throw new Error('Memory runtime requires core event-created listener support');
  E.registerEventCreatedListener('memory.episodic-observation',onEventCreated,100);

  if(!E.registerRuntimeHook)throw new Error('systems/memory/runtime.js requires runtime-hook-pipeline.js');
  E.registerRuntimeHook('afterTick','memory.process-events',()=>flushDeferredCoreEvents(E.getState()),500);
  E.registerRuntimeHook('afterReset','memory.normalize-reset',()=>resetMemoryRuntime(E.getState()),300);

  Object.assign(E,{MEMORY_SCHEMA_VERSION:VERSION,MAX_EPISODIC_MEMORIES,EPISODIC_OBSERVATION_RANGE,NON_EPISODIC_ACTIONS,USAGE_HABIT_GAIN,USAGE_HABIT_HALF_LIFE,usageHabitKey,usageHabit,effectiveUsageHabitStrength,consolidateUsageHabit,parseMemoryPositionRef:parsePositionRef,eventPositionForMemory:eventPosition,isSuccessfulResourceTransferConsequence,episodicPolicyForEvent,isWorldObservableEvent,canObserveEvent,observableMemoryProjection:observableProjection,rememberObservedEvent,observeEventForMemories,pruneAgentMemories,flushDeferredMemoryEvents:flushDeferredCoreEvents});
})();
