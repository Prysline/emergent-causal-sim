(() => {
  const E=window.SimEngine,S=window.SimTidyingState,P=window.SimPerception,SP=window.SimSpatial,O=window.SimObjectHandling;
  if(!E?.registerDecisionOptionProvider||!S?.knownAssignments||!P?.classifyObjectPointVisualAvailability||!P?.lacksVisualPoseEnvelopeForSupportedLocomotion||!SP?.bestInteractionPositionResult||!O?.canHoldObject)throw new Error('Tidying requires canonical Engine, Spatial, Handling and Perception consumers.');
  const T=window.SimCharacterTraits,W=window.SimWorld,D=window.SimDishware;
  if(!D?.needsWash)throw new Error('Tidying requires canonical Dishware state.');
  // Idle time before an Object counts as left behind, and until the wish to tidy stops growing.
  const IDLE_TICKS=W.TIME.ticksFromReference(30),FULL_INTEREST_TICKS=W.TIME.ticksFromReference(90);
  const INTEREST_SCORE=48,NOTICE_INTERVAL_TICKS=5;
  // Same minimum as stepDrink: less than one sip left counts as an empty cup.
  const SIP_CONTENTS=4;
  const holdsDrink=object=>Object.values(object.contents||{}).reduce((sum,x)=>sum+x,0)>=SIP_CONTENTS;
  // Used dishware appeals to cleanliness, anything else out of place to tidiness.
  const traitFor=object=>D.needsWash(object)?'cleanliness':'tidiness';
  function interest(st,agent,notice,object){
    const idle=st.tick-notice.sinceTick;if(idle<IDLE_TICKS)return 0;
    const care=T.value(agent,traitFor(object));
    return INTEREST_SCORE*care*(notice.own?1:care)*Math.min(1,idle/FULL_INTEREST_TICKS);
  }
  function destinationAvailable(destination,assignment){
    return assignment.mode==='support'?destination?.supportsObjects===true:destination?.objectContainment===true;
  }
  function destinationCost(st,agent,assignment){
    if(assignment.mode!=='support')return SP.bestInteractionPositionResult(st,agent,{kind:'furniture',id:assignment.target.id},'default')?.traversalCost;
    return SP.bestCandidateNodeResult(st,agent,SP.supportContactNodes(st,assignment.target.id,agent),{mode:window.SimLocomotion?'auto':'walk'})?.objectiveCost;
  }
  function notice(st){
    const look=st.tick%NOTICE_INTERVAL_TICKS===0;
    for(const agent of Object.values(st.agents)){
      if(agent.kind!=='human'||agent.offMap||!agent.knownObjectStorageAssignmentIds?.length)continue;
      const canLook=look&&!E.isSleeping(agent)&&!P.lacksVisualPoseEnvelopeForSupportedLocomotion(agent);
      for(const assignment of S.knownAssignments(st,agent)){
        const object=assignment.objectId!==undefined&&st.objects[assignment.objectId];if(!object)continue;
        if(agent.held===object.id){S.noteHandled(agent,assignment.id,true);continue;}
        if(!canLook)continue;
        const kind=SP.objectLocationState(st,object.id);
        if(kind==='held'){if(agent.misplacedNotices[assignment.id])S.noteHandled(agent,assignment.id,false);continue;}
        if(!['free','supported'].includes(kind)||!P.classifyObjectPointVisualAvailability(st,agent,object).visualAvailable)continue;
        S.noteSeen(st,agent,assignment,object);
      }
    }
  }
  function candidate(st,agent,assignment){
    if(S.putAwayDeferred(st,agent,assignment.id))return null;
    const object=st.objects?.[assignment.objectId],destination=st.furniture?.[assignment.target.id];
    if(!object||!destination||!destinationAvailable(destination,assignment)||(S.isInPlace(object,assignment)&&!D.needsWash(object))||agent.held||holdsDrink(object)||O.containedObjects(st,object.id).length)return null;
    const seen=S.misplacedNotice(agent,assignment,object),wish=seen?interest(st,agent,seen,object):0;if(!wish)return null;
    const locationState=SP.objectLocationState(st,object.id);
    if(!['free','supported'].includes(locationState)||SP.holderOf(st,object.id)||!O.canHoldObject(st,agent,object))return null;
    if(st.reservations?.['object:'+object.id]&&st.reservations['object:'+object.id]!==agent.id)return null;
    const observed=P.classifyObjectPointVisualAvailability(st,agent,object);
    if(!observed.visualAvailable)return null;
    const pickup=SP.bestInteractionPositionResult(st,agent,{kind:'object',id:object.id},'pickup');
    const storeCost=destinationCost(st,agent,assignment);
    const wash=D.needsWash(object),carryCost=wash?Math.max(storeCost,D.washSource(st,agent)?.traversalCost??Infinity):storeCost;
    if(!Number.isFinite(pickup?.traversalCost)||!Number.isFinite(carryCost))return null;
    const cost=Math.min(15,(pickup.traversalCost+carryCost)*.6),score=wish-cost;if(score<=0)return null;
    return {id:'putAwayObject',targetObject:object.id,destinationId:destination.id,storageAssignmentId:assignment.id,observed,score,why:wash?['看到用過還沒洗的餐具','可拿取並可到達清洗與收納位置']:['看到物件閒置在原位以外的地方','可拿取並可到達收納位置'],decisionContributors:[{kind:'knownStorageAssignment',key:assignment.id,role:'motivation',assignmentId:assignment.id,scoreDelta:score},{kind:'trait',key:traitFor(object),value:T.value(agent,traitFor(object)),role:'modifier'},{kind:'observation',key:'objectVisualAvailability',role:'evidence',objectId:object.id,observedTick:observed.observedTick},{kind:'spatial',key:'storageTraversalCost',role:'cost',value:pickup.traversalCost+carryCost}]};
  }
  function decisionOptionFor(st,agent){
    if(agent?.kind!=='human'||agent.offMap||agent.held)return null;
    if(P.lacksVisualPoseEnvelopeForSupportedLocomotion(agent))return null;
    const out=S.knownAssignments(st,agent).filter(assignment=>assignment.objectId!==undefined).map(assignment=>candidate(st,agent,assignment)).filter(Boolean);
    out.sort((a,b)=>b.score-a.score||a.storageAssignmentId.localeCompare(b.storageAssignmentId));
    return out[0]||null;
  }
  E.registerRuntimeHook('afterTick','tidying.notice',()=>notice(E.getState()),130);
  E.registerDecisionOptionProvider('tidying.putAway',decisionOptionFor,470);
  E.registerActionLabelResolver('tidying.putAway',(st,a)=>a.action?.kind==='putAwayObject'?(['toWash','wash'].includes(a.action.phase)?'清洗餐具・':'收拾物件・')+a.action.phase:null,470);
  E.TIDYING_VERSION=S.VERSION;
  E.tidyingDecisionOption=decisionOptionFor;
  E.EMERGENCY_PREEMPTIBLE?.add('putAwayObject');
})();
