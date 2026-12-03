(() => {
  const W=window.SimWorld;if(!W)return;
  if(!W.registerInitialStateInitializer)throw new Error('systems/memory/state.js requires world.js initial-state pipeline.');

  const MEMORY_VERSION='11.42.0-usage-preference-sleep';
  W.registerInitialStateInitializer('memory.schema',(st,{authoring}={})=>{
    for(const a of Object.values(st.agents||{})){
      a.usageHabits={};
      a.containerObservations=[];
      a.knownOffMapIngredientSourceIds=[...(authoring?.residents?.[a.id]?.initial?.knownOffMapIngredientSourceIds||[])];
      a.offMapIngredientExperiences=[];
    }
    return st;
  },600);
  W.MEMORY_SCHEMA_VERSION=MEMORY_VERSION;
  W.MAX_EPISODIC_MEMORIES=64;
  W.EPISODIC_OBSERVATION_RANGE=4;

  // Latest actor-private observation, never a current inventory mirror.
  const CONTAINER_KNOWLEDGE_VERSION='container-knowledge-v1',FRESH_TICKS=32;
  const clone=value=>JSON.parse(JSON.stringify(value));
  function assertActor(st,a){
    if(st!==window.SimEngine?.getState()||st.agents?.[a?.id]!==a||!Array.isArray(a.containerObservations))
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
    const E=window.SimEngine;
    const event=st.causes?.[eventId];
    if(!evidence||evidence.actorId!==a.id||evidence.observedTick!==st.tick||E.isSleeping(a)||!a.action
      ||event?.tick!==st.tick||event.data?.actor!==a.id||event.data?.action!=='inspectContainer'
      ||event.data?.sourceId!==evidence.sourceId)return null;
    const observed=E.inspectContainedObjects(a,evidence.sourceId);
    if(!observed||JSON.stringify(observed.objectIds)!==JSON.stringify(evidence.objectIds))return null;
    const container=window.SimSpatial.objectContainerTarget(st,evidence.sourceId);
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
      const item=st.objects?.[objectId],target=window.SimSpatial.objectContainerTarget(st,toId);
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
  W.CONTAINER_KNOWLEDGE_VERSION=CONTAINER_KNOWLEDGE_VERSION;
  window.SimContainerKnowledge=Object.freeze({VERSION:CONTAINER_KNOWLEDGE_VERSION,FRESH_TICKS,readContainer,commitInspection,recordOwnTransfer,recordSourceExperience});

  const RETENTION_VERSION='11.13.3-memory-salience-pruning';
  W.registerInitialStateInitializer('memoryRetention.schema',(st)=>{
    
    return st;
  },1000);
  W.MEMORY_RETENTION_SCHEMA_VERSION=RETENTION_VERSION;
  W.MEMORY_SALIENCE_WEIGHTS=Object.freeze({relevance:.50,affectImpact:.25,recurrence:.15,recency:.10});
  W.MEMORY_RECENCY_HALF_LIFE=32;
  W.MEMORY_RECURRENCE_RELEVANCE_MIN=.45;
  W.MEMORY_RECURRENCE_FULL_COUNT=3;

  const DELIBERATION_VERSION='11.13.4-memory-deliberation-influence';
  W.registerInitialStateInitializer('memoryDeliberation.schema',(st)=>{
    
    return st;
  },1200);
  W.MEMORY_DELIBERATION_SCHEMA_VERSION=DELIBERATION_VERSION;
  W.MEMORY_DELIBERATION_TOP_MEMORIES=6;
  W.MEMORY_DELIBERATION_MAX_DELTA=18;
  W.MEMORY_TARGET_ACCESS_COST_WEIGHT=2;
  W.MEMORY_TARGET_ACCESS_COST_CAP=12;

  const SOCIAL_OUTCOME_VERSION='11.13.5-requester-social-outcome-memory';
  W.registerInitialStateInitializer('socialOutcomeMemory.schema',(st)=>{
    
    return st;
  },1300);
  W.SOCIAL_OUTCOME_MEMORY_SCHEMA_VERSION=SOCIAL_OUTCOME_VERSION;
  W.SOCIAL_OUTCOME_RELEVANCE_BASE=.30;
  W.SOCIAL_OUTCOME_RELEVANCE_SOCIAL_SCALE=.40;
  W.SOCIAL_OUTCOME_CONTEXT_CONGRUENCE=Object.freeze({
    unobserved:-.22,
    sleeping:-.05,
    highCommitment:-.12,
    observedAction:-.28,
    observedIdle:-.45
  });
})();
