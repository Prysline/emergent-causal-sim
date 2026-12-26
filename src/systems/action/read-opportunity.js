(() => {
  const E=window.SimEngine,SP=window.SimSpatial;
  if(!E||!SP)throw new Error('systems/action/read-opportunity.js requires Engine and Spatial.');

  const T=window.SimWorld.TIME;
  const READING=Object.freeze({
    SESSION_TICKS:T.ticksFromReference(15),APPEAL_RECOVERY_TICKS:T.ticksFromReference(240),PUT_AWAY_COOLDOWN_TICKS:T.ticksFromReference(30),
    // Reading never starts at the first pair of needs and stops early at the second.
    START_NEEDS:Object.freeze({hunger:50,thirst:30}),STOP_NEEDS:Object.freeze({hunger:60,thirst:45})
  });
  const needReached=(agent,limits)=>Object.keys(limits).find(key=>(agent.needs?.[key]||0)>=limits[key])||null;
  // The wish to read is gone right after reading and returns linearly.
  function readAppeal(st,agent){const last=agent.metrics?.lastReadTick;return last==null?1:Math.min(1,(st.tick-last)/READING.APPEAL_RECOVERY_TICKS);}
  // Shared by every source of reading. A stored book is only an option for a resident who knows that it belongs there.
  function readableAccess(st,agent,object){
    if(agent?.kind!=='human'||!object?.affordances?.includes('read')||needReached(agent,READING.START_NEEDS))return null;
    if(agent.held)return agent.held===object.id?{position:agent.position,traversalCost:0}:null;
    if(SP.holderOf(st,object.id))return null;
    const reserved=st.reservations?.['object:'+object.id];if(reserved&&reserved!==agent.id)return null;
    const S=window.SimTidyingState,assignment=S?.knownAssignments(st,agent).find(item=>item.objectId===object.id),inPlace=!!assignment&&S.isInPlace(object,assignment);
    if(object.containedBy&&!inPlace)return null;
    const putAway=agent.metrics?.lastBookPutAwayTick;if(inPlace&&putAway!=null&&st.tick-putAway<READING.PUT_AWAY_COOLDOWN_TICKS)return null;
    return SP.bestInteractionPositionResult?.(st,agent,{kind:'object',id:object.id},'pickup')||null;
  }

  const READ_ACCESS_PENALTY_MAX=18;
  const readAccessPenalty=traversalCost=>Math.min(READ_ACCESS_PENALTY_MAX,Math.max(0,Number(traversalCost)||0)*1.5);
  function bestReadableObjectOpportunity(st,agent){
    const candidates=Object.values(st?.objects||{}).filter(object=>object?.affordances?.includes('read')).map(object=>{
      const result=readableAccess(st,agent,object);
      return result&&Number.isFinite(result.traversalCost)?{object,result}:null;
    }).filter(Boolean).sort((a,b)=>a.result.traversalCost-b.result.traversalCost||String(a.object.id).localeCompare(String(b.object.id)));
    const best=candidates[0];if(!best)return null;
    return Object.freeze({targetObject:best.object.id,traversalCost:best.result.traversalCost,accessPenalty:readAccessPenalty(best.result.traversalCost)});
  }

  Object.assign(E,{READING,readingStopNeed:agent=>needReached(agent,READING.STOP_NEEDS),readAppeal,readableAccess,bestReadableObjectOpportunity,readAccessPenalty});
})();
