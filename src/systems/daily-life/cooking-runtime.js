(() => {
  const E=window.SimEngine,C=window.SimFoodCooking,P=window.SimPerception,SP=window.SimSpatial,F=window.SimFood;
  if(!E?.registerDecisionOptionProvider||C?.VERSION!=='food-cooking-v4-contained-output'||!P?.classifyObjectPointVisualAvailability||!P?.lacksVisualPoseEnvelopeForSupportedLocomotion||!SP?.bestInteractionPositionResult||!F?.isExposedCookingMealContainer||!C?.cookwareAcceptsInputVolume)throw new Error('Cooking runtime requires canonical Engine, Food, Perception and Spatial contracts.');
  // Opt-in observation of actual initial-provider branches. No state, route or RNG query.
  let foodCandidateDiagnosticSink=null,activeFoodCandidateTrace=null;
  function setFoodCandidateDiagnosticSink(sink){
    if(sink!==null&&typeof sink!=='function')throw new Error('Food candidate diagnostic sink must be a function or null');
    foodCandidateDiagnosticSink=sink;
  }
  function noteFoodCandidateRejection(reason){
    if(activeFoodCandidateTrace)activeFoodCandidateTrace[reason]=(activeFoodCandidateTrace[reason]||0)+1;
  }
  function rejectFoodCandidate(reason){noteFoodCandidateRejection(reason);return null;}
  function traceFoodProvider(id,provider){
    return function(st,a,priorOptions){
      if(!foodCandidateDiagnosticSink)return provider(st,a,priorOptions);
      if(activeFoodCandidateTrace)throw new Error('Unexpected nested initial Food provider trace');
      const reasons={};
      activeFoodCandidateTrace=reasons;
      let result;
      try{result=provider(st,a,priorOptions);}
      finally{activeFoodCandidateTrace=null;}
      const first=Array.isArray(result)?result[0]:result;
      foodCandidateDiagnosticSink({tick:st.tick,actor:a.id,provider:id,
        hunger:a.needs?.hunger??null,fatigue:a.needs?.fatigue??null,sleepNeed:a.needs?.sleepNeed??null,thirst:a.needs?.thirst??null,
        directEatAvailable:!!priorOptions?.some(x=>x.id==='eat'),
        result:first?{id:first.id,score:first.score,mode:first.mode??null}:null,legalAlternatives:Array.isArray(result)?result.length:(result?1:0),reasons});
      return result;
    };
  }
  E.setFoodCandidateDiagnosticSink=setFoodCandidateDiagnosticSink;
  // Raw alternatives already have current legal admission and stable local
  // tie order. Only initial deliberation uses these groups; direct/continuation
  // queries keep their original local winner contract.
  function initialGroup(id,choices,positiveOnly=false){
    return (choices||[]).map(choice=>({...choice,needChainRankGroup:id,needChainPositiveOnly:positiveOnly}));
  }
  function legalOptions(choices,enumerate,reason){
    if(!choices.length)return rejectFoodCandidate(reason);
    return enumerate?choices:choices[0];
  }
  const observedRecipeInputs=items=>items.filter(x=>C.acceptsIngredientType(x.ingredientTypeId)).map(x=>({typeId:x.ingredientTypeId,volume:x.volumeCubicMeters}));
  function candidate(st,a,ingredient,station,pot){
    const context=C.eligible(st,ingredient.id,station.id,{potId:pot.id});
    if(!context||context.location!=='exposed')return rejectFoodCandidate('cooking.ingredientOrRecipeNotEligible');
    for(const key of ['object:'+ingredient.id,'object:'+pot.id,'furniture:'+station.id]){
      if(st.reservations?.[key]&&st.reservations[key]!==a.id)return rejectFoodCandidate('cooking.reserved');
    }
    const visible=P.classifyObjectPointVisualAvailability(st,a,ingredient);
    const potVisible=P.classifyObjectPointVisualAvailability(st,a,pot);
    if(visible?.visualAvailable!==true||potVisible?.visualAvailable!==true)return rejectFoodCandidate('cooking.visualUnavailable');
    const target=SP.bestInteractionPositionResult(st,a,{kind:'furniture',id:station.id},'default');
    const pickup=SP.bestInteractionPositionResult(st,a,{kind:'object',id:ingredient.id},'pickup');
    const receive=SP.bestInteractionPositionResult(st,a,{kind:'object',id:pot.id},'receive');
    if(![target,pickup,receive].every(result=>Number.isFinite(result?.traversalCost)))return rejectFoodCandidate('cooking.routeUnavailable');
    const localBase=24+Math.min(80,Number(a.needs?.hunger)||0)*.65,cost=Math.min(18,target.traversalCost*1.8),score=Math.max(0,localBase-cost);
    return {id:'cookMeal',ingredientId:ingredient.id,stationId:station.id,potId:pot.id,
      observed:{ingredientId:ingredient.id,potId:pot.id,sourceId:context.sourceId,observedTick:st.tick},
      score,needChainScore:{localBase,cost,effect:'meal',information:false},why:['已觀察到完整食材、合法容器與可到達的料理設備','從合法支撐表面拿取食材、搬至指定容器並完成單批料理'],
      decisionContributors:[
        {kind:'observation',key:'ingredientVisualAvailability',role:'evidence',objectId:ingredient.id,observedTick:st.tick},
        {kind:'observation',key:'cookwareVisualAvailability',role:'evidence',objectId:pot.id,observedTick:st.tick},
        {kind:'need',key:'hunger',role:'motivation',value:Number(a.needs?.hunger)||0},
        {kind:'spatial',key:'cookingStationTraversalCost',role:'cost',value:target.traversalCost}
      ]};
  }
  function decisionOptionFor(st,a,{enumerate=false}={}){
    if(a?.kind!=='human'||a.offMap||a.held)return rejectFoodCandidate('cooking.actorOrHandsUnavailable');
    if(P.lacksVisualPoseEnvelopeForSupportedLocomotion(a))return rejectFoodCandidate('cooking.visualPoseUnavailable');
    const stations=Object.values(st?.furniture||{}).filter(f=>f.cookingStation===true).sort((a,b)=>a.id.localeCompare(b.id));
    const ingredients=Object.values(st?.objects||{}).filter(o=>window.SimIngredient.hasIngredient(o))
      .sort((a,b)=>a.id.localeCompare(b.id));
    const options=[];
    for(const station of stations)for(const ingredient of ingredients)for(const pot of C.potsOnStation(st,station.id)){
      const pick=candidate(st,a,ingredient,station,pot);if(pick)options.push(pick);
    }
    options.sort((a,b)=>b.score-a.score||a.stationId.localeCompare(b.stationId)||a.ingredientId.localeCompare(b.ingredientId)||a.potId.localeCompare(b.potId));
    return legalOptions(options,enumerate,'cooking.noExposedOption');
  }
  const O=window.SimObjectHandling;
  function available(st,a,key){return !st.reservations?.[key]||st.reservations[key]===a.id;}
  function furnitureKnown(st,a,f){
    if(SP.isAtInteraction(st,a,{kind:'furniture',id:f.id},'default'))return true;
    if(!f.spatial?.solids?.length||!P.classifyFurnitureVisualSensoryAvailability)return false;
    const sample=P.deriveFurnitureSightSamples(f).targetSamples[0].position;
    if(sample.x===a.position.x&&sample.y===a.position.y)return false;
    return P.classifyFurnitureVisualSensoryAvailability(st,a,f)?.visualAvailable===true;
  }
  function supportCost(st,a,f){
    const contacts=SP.supportContactNodes(st,f.id,a);
    // An accessible current route origin at a legal support contact has zero
    // movement cost. No other candidate can improve a nonnegative cost.
    const here=SP.nodeForAgent(st,a);
    if(!a.posture?.slotId&&here&&contacts.some(node=>SP.nodeSame(st,node,here))
      &&SP.routeOriginsForAgent(st,a,'walk').some(node=>SP.nodeSame(st,node,here)))return 0;
    return SP.bestCandidateNodeResult(st,a,contacts,{mode:window.SimLocomotion?'auto':'walk'})?.objectiveCost??Infinity;
  }
  // Pure eligibility projection of an already locally inspected child, not a World mutation.
  // Cooking remains the authority for recipe, cookware, footprint, storage and material balance.
  function stagingIngredientEligible(st,a,ingredient,storageSourceId,stationId,potId,sourceId){
    if(st!==E.getState()||!SP.isAtInteraction(st,a,{kind:'furniture',id:storageSourceId},'default')||!ingredient||ingredient.containedBy!==storageSourceId||a.held||!window.SimIngredient.validIngredient(ingredient)||!O.canHoldObject(st,a,ingredient))return false;
    if(!available(st,a,'object:'+ingredient.id))return false;
    const prep=st.furniture?.[sourceId],entry=SP.supportSurfaceForFurniture(st,prep);
    if(prep?.supportsObjects!==true||prep.cookingStation===true||!entry?.surface)return false;
    // Intrinsic fit only: the preparation surface may be remote or occupied.
    // Execution inspects the actual capacity at real support contact before extraction.
    const position=SP.supportPlacementCells(st,ingredient,sourceId,{intrinsicOnly:true})[0];
    if(!position)return false;
    const exposed={...ingredient,position,supportId:sourceId};delete exposed.containedBy;
    const projected={...st,objects:{...st.objects,[ingredient.id]:exposed}};
    return C.eligible(projected,ingredient.id,stationId,{potId})?.location==='exposed';
  }
  function pantryDecisionOptionFor(st,a,{enumerate=false}={}){
    if(a?.kind!=='human'||a.offMap||a.held||!O||O.availableSupportHands(st,a)<1||
      P.lacksVisualPoseEnvelopeForSupportedLocomotion(a))return rejectFoodCandidate('pantry.actorHandsOrPoseUnavailable');
    if(st!==E.getState())return rejectFoodCandidate('pantry.nonLiveState'); // contact inspection is bound to the live Engine state
    const furniture=Object.values(st.furniture||{}).sort((x,y)=>x.id.localeCompare(y.id));
    const storage=furniture.filter(f=>f.objectContainment===true&&available(st,a,'furniture:'+f.id)&&furnitureKnown(st,a,f))
      .map(f=>({f,contact:E.inspectContainedObjects(a,f.id)}))
      .filter(({f,contact})=>{
        if(contact)return true;
        const memory=window.SimContainerKnowledge?.readContainer(st,a,f.id);
        const eligible=!memory?.fresh||memory.items.some(item=>item.ingredientTypeId);if(!eligible)noteFoodCandidateRejection('pantry.observedNoIngredient');return eligible;
      });
    if(!storage.length)return rejectFoodCandidate('pantry.noAvailableKnownStorage');
    const supports=furniture.filter(f=>f.supportsObjects===true&&f.cookingStation!==true&&available(st,a,'furniture:'+f.id)&&furnitureKnown(st,a,f));
    if(!supports.length)return rejectFoodCandidate('pantry.noAvailableKnownPrepSurface');
    // Query-local lazy costs only: never search routes for an impossible cookware/
    // source/support combination, and never keep results across decisions or ticks.
    const sourceCosts=new Map(),supportCosts=new Map();
    function costOnce(map,id,query){if(!map.has(id))map.set(id,query());return map.get(id);}
    const options=[];
    for(const station of furniture.filter(f=>f.cookingStation===true&&available(st,a,'furniture:'+f.id))){
      let target;
      for(const pot of C.potsOnStation(st,station.id)){
        const status=O.objectStorageStatus(st,pot);
        if(!available(st,a,'object:'+pot.id)||!status.withinCapacity||status.count!==0){noteFoodCandidateRejection('pantry.cookwareReservedOrNotEmpty');continue;}
        const pos=SP.objectPosition(st,pot.id);
        if(!pos||(pos.x===a.position.x&&pos.y===a.position.y)||P.classifyObjectPointVisualAvailability(st,a,pot)?.visualAvailable!==true){noteFoodCandidateRejection('pantry.cookwareVisualUnavailable');continue;}
        target??=SP.bestInteractionPositionResult(st,a,{kind:'furniture',id:station.id},'default')||{traversalCost:Infinity};
        if(!Number.isFinite(target.traversalCost)){noteFoodCandidateRejection('pantry.stationRouteUnavailable');continue;}
        if(!Number.isFinite(SP.bestInteractionPositionResult(st,a,{kind:'object',id:pot.id},'receive')?.traversalCost)){noteFoodCandidateRejection('pantry.receiveRouteUnavailable');continue;}
        for(const source of storage)for(const prepFurniture of supports){
          const prep={f:prepFurniture};
          if(source.f.id===prep.f.id)continue;
          // Only a real local inspection may use child identity. Remote selection is an
          // uncertain search for food, independent of the hidden inventory.
          if(source.contact&&!source.contact.objectIds.some(id=>stagingIngredientEligible(st,a,st.objects[id],source.f.id,station.id,pot.id,prep.f.id))){noteFoodCandidateRejection('pantry.contactNoEligibleIngredient');continue;}
          const sourceCost=costOnce(sourceCosts,source.f.id,()=>SP.bestInteractionPositionResult(st,a,{kind:'furniture',id:source.f.id},'default')?.traversalCost??Infinity);
          if(!Number.isFinite(sourceCost)){noteFoodCandidateRejection('pantry.storageRouteUnavailable');continue;}
          const prepCost=costOnce(supportCosts,prep.f.id,()=>supportCost(st,a,prep.f));
          if(!Number.isFinite(prepCost)){noteFoodCandidateRejection('pantry.prepRouteUnavailable');continue;}
          const distance=SP.manhattan(station.displayAt,prep.f.displayAt);
          const localBase=24+Math.min(80,Number(a.needs?.hunger)||0)*.65,cost=Math.min(18,(sourceCost+prepCost+target.traversalCost)*1.8)+(source.contact?0:4),score=Math.max(0,localBase-Math.min(18,(sourceCost+prepCost+target.traversalCost)*1.8)-(source.contact?0:4));
          options.push({id:'cookMeal',storageSourceId:source.f.id,sourceId:prep.f.id,stationId:station.id,potId:pot.id,
            observed:{storageSourceId:source.f.id,sourceId:prep.f.id,potId:pot.id,observedTick:st.tick,storageContact:!!source.contact},
            score,needChainScore:{localBase,cost,effect:'meal',information:!source.contact},prepDistance:distance,why:['已接觸或觀察到可到達的固定收納處及料理設備','到場檢視後才決定是否取出可料理食材'],
            decisionContributors:[
              {kind:'observation',key:'storageAvailability',role:'evidence',sourceId:source.f.id,observedTick:st.tick},
              {kind:'observation',key:'cookwareVisualAvailability',role:'evidence',objectId:pot.id,observedTick:st.tick},
              {kind:'need',key:'hunger',role:'motivation',value:Number(a.needs?.hunger)||0},
              {kind:'spatial',key:'storageTraversalCost',role:'cost',value:sourceCost}
            ]});
        }
      }
    }
    options.sort((x,y)=>y.score-x.score||x.prepDistance-y.prepDistance||x.storageSourceId.localeCompare(y.storageSourceId)||x.sourceId.localeCompare(y.sourceId)||x.stationId.localeCompare(y.stationId)||x.potId.localeCompare(y.potId));
    return legalOptions(options,enumerate,'pantry.noOption');
  }
  function validatePantryCookingChoice(st,a,choice){
    if(choice.ingredientId!=null)return null;
    const e=choice.observed;
    if(e?.observedTick!==st.tick)return null;
    return (pantryDecisionOptionFor(st,a,{enumerate:true})||[]).find(current=>
      ['storageSourceId','sourceId','stationId','potId'].every(key=>current[key]===choice[key])&&
      ['storageSourceId','sourceId','potId','storageContact'].every(key=>e[key]===current.observed[key]))||null;
  }
  // Generic inspection target, using the same current contact/visual and approach
  // authorities. Query-only: no observation or knowledge mutation during planning.
  function containerInspectionTarget(st,a,id){
    if(a?.kind!=='human'||a.offMap||a.held||P.lacksVisualPoseEnvelopeForSupportedLocomotion(a))return null;
    const target=SP.objectContainerTarget(st,id);
    if(!target||target.entity.objectContainment!==true||!available(st,a,target.kind+':'+id))return null;
    if(target.kind==='object'&&(target.entity.portable!==true||target.entity.resourceContainer===true||E.holderOf(id)))return null;
    const affordance=target.kind==='object'?'pickup':'default',contact=SP.isAtInteraction(st,a,{kind:target.kind,id},affordance);
    let known=contact;
    if(!known){
      if(target.kind==='furniture')known=furnitureKnown(st,a,target.entity);
      else{
        // Ground pickup can require a different posture even on the same node.
        // Without legal contact, a coincident point has no defined visual bearing.
        // Do not manufacture visibility or relax Perception's strict geometry.
        const position=SP.objectPosition(st,id);
        if(!position||(Math.abs(position.x-a.position.x)<1e-12&&Math.abs(position.y-a.position.y)<1e-12))return null;
        known=P.classifyObjectPointVisualAvailability(st,a,target.entity)?.visualAvailable===true;
      }
    }
    if(!known)return null;
    const cost=SP.bestInteractionPositionResult(st,a,{kind:target.kind,id},affordance)?.traversalCost;
    return Number.isFinite(cost)?{id,kind:target.kind,cost}:null;
  }
  // Class assignment is a known purpose, not a live inventory or a physical restriction.
  // Remote cargo and occupied volume are read only from the actor's contact records.
  function physicalUnloadingOption(st,a,{sourceId=null,returnEventId=null,enumerate=false}={}){
    if(a?.kind!=='human'||a.offMap)return rejectFoodCandidate('unload.actorUnavailable');
    if(!a.knownObjectStorageAssignmentIds?.length)return rejectFoodCandidate('unload.noKnownAssignment');
    if(E.physicalSupplyNeedsTooHigh(a,{autonomousFoodRecovery:true}))return rejectFoodCandidate('unload.workGuard');
    if(P.lacksVisualPoseEnvelopeForSupportedLocomotion(a))return rejectFoodCandidate('unload.visualPoseUnavailable');
    const K=window.SimContainerKnowledge,S=window.SimObjectStorageVolume,T=window.SimTidyingState;
    if(!K||!S||!T)throw new Error('Autonomous unloading requires existing knowledge, volume and storage assignment owners.');
    if(a.held&&a.held!==sourceId)return rejectFoodCandidate('unload.handsOccupied');
    const assignments=T.knownAssignments(st,a).filter(x=>x.objectClass==='ingredient');
    if(!assignments.length)return rejectFoodCandidate('unload.noIngredientAssignment');
    const choices=[];
    for(const record of a.containerObservations||[]){
      if(record.containerKind!=='object'||(sourceId&&record.containerId!==sourceId)||!record.items.some(x=>x.ingredientTypeId))continue;
      const carrier=st.objects?.[record.containerId];
      if(!carrier?.portable||!carrier.objectContainment||carrier.resourceContainer||carrier.cookingEligible||carrier.canEatFrom||!O.canHoldObject(st,a,carrier))continue;
      const held=a.held===carrier.id;
      if(!available(st,a,'object:'+carrier.id)||(!held&&E.holderOf(carrier.id)))continue;
      const opportunity=held?{cost:0}:containerInspectionTarget(st,a,carrier.id);
      if(!opportunity){noteFoodCandidateRejection('unload.carrierNotKnownReachable');continue;}
      const known=K.readContainer(st,a,carrier.id),items=known.recentItems.filter(x=>x.ingredientTypeId);
      if(!items.length){
        if(!held&&!known.fresh){
          const localBase=54,cost=Math.min(18,opportunity.cost*1.2),score=Math.max(0,localBase-cost);
          choices.push({id:'inspectContainer',sourceId:carrier.id,observedTick:st.tick,score,needChainScore:{localBase,cost,effect:'cargoInformation',information:true,recipeInputs:observedRecipeInputs(record.items)},
            why:['重新確認已知搬運籃內的食材'],
            decisionContributors:[{kind:'observation',key:'unloadingCargoStale',role:'evidence',sourceId:carrier.id,sourceEventId:known.sourceEventId}]});
        }
        continue;
      }
      for(const assignment of assignments){
        const dest=st.furniture?.[assignment.target.id];
        if(!dest?.objectContainment||!available(st,a,'furniture:'+dest.id)){noteFoodCandidateRejection('unload.destinationUnavailable');continue;}
        const memory=K.readContainer(st,a,dest.id);
        const capacity=S.storageOf(dest).capacityCubicMeters;
        const observedVolume=memory?.fresh?memory.items.reduce((sum,x)=>sum+x.volumeCubicMeters,0):0;
        if(!items.some(x=>x.volumeCubicMeters<=capacity-observedVolume+Math.max(1e-12,capacity*1e-9))){noteFoodCandidateRejection('unload.observedCapacityInsufficient');continue;}
        const route=SP.bestInteractionPositionResult(st,a,{kind:'furniture',id:dest.id},'default');
        if(!Number.isFinite(route?.traversalCost)){noteFoodCandidateRejection('unload.destinationRouteUnavailable');continue;}
        const cost=opportunity.cost+route.traversalCost;
        const localBase=55+Math.min(80,Number(a.needs?.hunger)||0)*.35,scoreCost=Math.min(24,cost*1.2)+(a.needs?.fatigue||0)*.18+(a.needs?.sleepNeed||0)*.12,score=Math.max(0,localBase-Math.min(24,cost*1.2)-(a.needs?.fatigue||0)*.18-(a.needs?.sleepNeed||0)*.12);
        if(score<=0){noteFoodCandidateRejection('unload.nonpositiveScore');if(!enumerate)continue;}
        choices.push({id:'transferContainedObjects',sourceId:carrier.id,destinationId:dest.id,storageAssignmentId:assignment.id,
          objectClass:'ingredient',autonomous:true,observedTick:st.tick,score,needChainScore:{localBase,cost:scoreCost,effect:'storedIngredient',information:false,recipeInputs:observedRecipeInputs(items.filter(x=>x.volumeCubicMeters<=capacity-observedVolume+Math.max(1e-12,capacity*1e-9)))},why:['依已知食材收納指定整理搬運籃'],
          decisionContributors:[{kind:'knownStorageAssignment',key:assignment.id,role:'targetSelection',assignmentId:assignment.id},
            {kind:'observation',key:'unloadingCargo',role:'evidence',sourceId:carrier.id,sourceEventId:known.sourceEventId},
            ...(returnEventId?[{kind:'observation',key:'physicalSupplyReturn',role:'evidence',sourceEventId:returnEventId}]:[]),
            {kind:'spatial',key:'storageTraversalCost',role:'cost',value:cost}]});
      }
    }
    choices.sort((x,y)=>y.score-x.score||x.sourceId.localeCompare(y.sourceId)||(x.destinationId||'').localeCompare(y.destinationId||''));
    return legalOptions(choices,enumerate,'unload.noOption');
  }
  function validatePhysicalUnloadingChoice(st,a,choice){
    if(choice.observedTick!==st.tick)return null;
    // The held-source return continuation intentionally keeps its original
    // local selection; an initial decision revalidates the selected legal leaf.
    const choices=a.held?[physicalUnloadingOption(st,a,{sourceId:a.held})]:
      (physicalUnloadingOption(st,a,{enumerate:true})||[]);
    return choices.find(current=>current?.id==='transferContainedObjects'&&
      ['sourceId','destinationId','storageAssignmentId','objectClass','autonomous'].every(k=>current[k]===choice[k]))||null;
  }
  function physicalReplenishmentOption(st,a,priorOptions=null,{enumerate=false}={}){
    const K=window.SimContainerKnowledge,I=window.SimIngredient,S=window.SimObjectStorageVolume;
    if(a?.kind!=='human'||a.offMap||a.held)return rejectFoodCandidate('supply.actorOrHandsUnavailable');
    if(!a.knownOffMapIngredientSourceIds?.length)return rejectFoodCandidate('supply.noKnownSource');
    if(P.lacksVisualPoseEnvelopeForSupportedLocomotion(a))return rejectFoodCandidate('supply.visualPoseUnavailable');
    if(!K||!I||!S)throw new Error('Autonomous Physical Supply requires Container Knowledge and canonical Ingredient/Volume.');
    const n=a.needs||{},h=Math.min(80,Number(n.hunger)||0);
    if(h<=0)return rejectFoodCandidate('supply.noPositiveHunger');
    if(E.physicalSupplyNeedsTooHigh(a,{autonomousFoodRecovery:true}))return rejectFoodCandidate('supply.workGuard');
    if(priorOptions?priorOptions.some(x=>x.decisionProviderId==='food.physicalUnloading'&&x.score>0):physicalUnloadingOption(st,a))return rejectFoodCandidate('supply.unloadingOptionExists');
    const records=a.containerObservations.map(x=>K.readContainer(st,a,x.containerId));
    if(records.some(x=>x.recentItems.some(item=>item.ingredientTypeId||item.meal)))return rejectFoodCandidate('supply.recentKnownFood');
    if(priorOptions?priorOptions.some(x=>x.id==='eat'||(x.id==='cookMeal'&&x.ingredientId)):(E.canSatisfyHunger(a)||decisionOptionFor(st,a)))return rejectFoodCandidate('supply.directEatOrExposedCookExists');
    const inspected=records.filter(x=>x.containerKind==='furniture'&&x.fresh);
    const unknown=Object.values(st.furniture||{}).filter(f=>f.objectContainment===true&&!inspected.some(x=>x.containerId===f.id))
      .map(f=>containerInspectionTarget(st,a,f.id)).filter(Boolean)
      .sort((x,y)=>x.cost-y.cost||x.id.localeCompare(y.id));
    if(unknown.length){
      const choices=unknown.map(t=>{
        const localBase=.85*h,cost=Math.min(18,t.cost*1.2),score=Math.max(0,localBase-cost);
        return {id:'inspectContainer',sourceId:t.id,observedTick:st.tick,score,needChainScore:{localBase,cost,effect:'storageInformation',information:true},
          why:['需要確認已知收納處的食物資訊'],
          decisionContributors:[{kind:'need',key:'hunger',value:n.hunger,role:'motivation'},
            {kind:'observation',key:'containerKnowledgeUnknownOrStale',sourceId:t.id,observedTick:st.tick,role:'evidence'},
            {kind:'spatial',key:'storageTraversalCost',value:t.cost,role:'cost'}]};
      });
      if(choices[0].score<=0)noteFoodCandidateRejection('supply.inspectionNonpositiveScore');
      return enumerate?choices:choices[0].score>0?choices[0]:null;
    }
    const empty=inspected.filter(x=>!x.items.some(item=>item.ingredientTypeId||item.meal));
    if(!empty.length)return rejectFoodCandidate('supply.noFreshObservedShortage');
    const options=[];
    for(const sourceId of [...a.knownOffMapIngredientSourceIds].sort()){
      if(a.offMapIngredientExperiences.some(x=>x.sourceId===sourceId&&x.status==='exhausted')){noteFoodCandidateRejection('supply.knownSourceExhausted');continue;}
      const source=st.offMapIngredientSources?.[sourceId];
      if(!source)throw new Error('Unresolved known physical supply source: '+sourceId);
      const exit=SP.getExit(st,source.exitId);
      if(!exit||!SP.exitStructurallyAvailable(st,exit)){noteFoodCandidateRejection('supply.exitUnavailable');continue;}
      const exitCost=SP.traversalCost(st,a,exit.access);
      if(!Number.isFinite(exitCost)){noteFoodCandidateRejection('supply.exitRouteUnavailable');continue;}
      // The current Cooking consumer requires one whole Ingredient per batch.
      const knownUnits=records.reduce((sum,x)=>sum+x.recentItems.filter(item=>item.ingredientTypeId===source.ingredientTypeId).length,0);
      const unitLimit=Math.max(0,1-knownUnits);
      if(unitLimit===0){noteFoodCandidateRejection('supply.noBatchDeficit');continue;}
      const sample=I.createIngredientObject({id:'replenishment-sample',typeId:source.ingredientTypeId,containedBy:'sample'});
      const unitVolume=S.physicalVolumeCubicMeters(sample);
      for(const carrier of Object.values(st.objects||{})){
        if(carrier.portable!==true||carrier.objectContainment!==true||carrier.resourceContainer===true||carrier.cookingEligible===true||carrier.canEatFrom
          ||!O.canHoldObject(st,a,carrier))continue;
        const target=containerInspectionTarget(st,a,carrier.id);
        if(!target){noteFoodCandidateRejection('supply.carrierNotKnownReachable');continue;}
        const memory=K.readContainer(st,a,carrier.id),capacity=S.storageOf(carrier).capacityCubicMeters;
        const knownVolume=memory?.fresh?memory.items.reduce((sum,item)=>sum+item.volumeCubicMeters,0):0;
        if(capacity-knownVolume+1e-12<unitVolume*unitLimit){noteFoodCandidateRejection('supply.observedCapacityInsufficient');continue;}
        const hands=O.handlingForObject(carrier).handsRequired;
        const cost=target.cost+exitCost,localBase=.85*h,scoreCost=Math.min(18,cost*1.2)+n.fatigue*.18+n.sleepNeed*.12+Math.max(0,hands-1)*4,score=Math.max(0,localBase-Math.min(18,cost*1.2)-n.fatigue*.18-n.sleepNeed*.12-Math.max(0,hands-1)*4);
        if(score<=0){noteFoodCandidateRejection('supply.nonpositiveScore');if(!enumerate)continue;}
        options.push({id:'externalSupply',mode:'physicalIngredient',autonomous:true,sourceId,carrierId:carrier.id,unitLimit,observedTick:st.tick,score,needChainScore:{localBase,cost:scoreCost,effect:'carriedIngredient',information:false,recipeInputs:C.acceptsIngredientType(source.ingredientTypeId)?[{typeId:source.ingredientTypeId,volume:unitVolume}]:[]},
          why:['依自己的容器檢視記憶判斷缺少食材','選擇已知外部來源及可用搬運容器'],
          decisionContributors:[{kind:'need',key:'hunger',value:n.hunger,role:'motivation'},
            {kind:'need',key:'fatigue',value:n.fatigue,role:'modifier'},{kind:'need',key:'sleepNeed',value:n.sleepNeed,role:'modifier'},
            ...empty.map(x=>({kind:'observation',key:'containerFoodShortage',role:'evidence',sourceId:x.containerId,observedTick:x.observedTick,sourceEventId:x.sourceEventId,lastChangedTick:x.lastChangedTick??null})),
            {kind:'observation',key:'knownOffMapSource',role:'evidence',sourceId,ingredientTypeId:source.ingredientTypeId},
            {kind:'observation',key:'carrierAvailability',role:'evidence',objectId:carrier.id,observedTick:st.tick,handsRequired:hands,capacityKnown:!!memory?.fresh},
            {kind:'spatial',key:'replenishmentTraversalCost',value:cost,role:'cost'},
            {kind:'goal',key:'ingredientBatchShortfall',value:unitLimit,role:'targetSelection'}]});
      }
    }
    options.sort((x,y)=>y.score-x.score||x.sourceId.localeCompare(y.sourceId)||x.carrierId.localeCompare(y.carrierId));
    return legalOptions(options,enumerate,'supply.noOption');
  }
  function validatePhysicalReplenishmentChoice(st,a,choice){
    if(choice.observedTick!==st.tick)return null;
    return (physicalReplenishmentOption(st,a,null,{enumerate:true})||[]).find(current=>
      current.id==='externalSupply'&&['sourceId','carrierId','unitLimit','mode','autonomous'].every(key=>current[key]===choice[key]))||null;
  }
  // Query-local downstream evidence, not a projected future World. A
  // compatible recipe type sample is used only for intrinsic footprint/fit.
  // Container capacity/emptiness comes from real contact or fresh own memory.
  function observedMealOutputReach(st,a,pot){
    return F.isExposedCookingMealContainer(pot)&&Number.isFinite(SP.bestInteractionPositionResult(st,a,{kind:'object',id:pot.id},'eatFrom')?.traversalCost);
  }
  function downstreamCookingEvidenceQuery(st,a){
    const K=window.SimContainerKnowledge,I=window.SimIngredient,S=window.SimObjectStorageVolume,T=window.SimTidyingState;
    if(!K||!I||!S||!T)throw new Error('Food need-chain requires existing knowledge, Ingredient, volume and assignment owners');
    const snapshots=new Map(),storageTargets=new Map(),prepCosts=new Map();
    const furniture=Object.values(st.furniture||{}).sort((x,y)=>x.id.localeCompare(y.id));
    function ownContents(id){
      if(!snapshots.has(id)){
        const contact=E.inspectContainedObjects(a,id),memory=K.readContainer(st,a,id);
        const snapshot=contact?{count:contact.objectIds.length,volume:contact.objectIds.reduce((sum,itemId)=>sum+S.physicalVolumeCubicMeters(st.objects[itemId]),0),
          evidence:{kind:'observation',key:'downstreamContainerContact',sourceId:id,observedTick:st.tick}}:
          memory?.fresh?{count:memory.items.length,volume:memory.items.reduce((sum,item)=>sum+item.volumeCubicMeters,0),
            evidence:{kind:'observation',key:'downstreamContainerObservation',sourceId:id,observedTick:memory.observedTick,sourceEventId:memory.sourceEventId}}:null;
        snapshots.set(id,snapshot);
      }
      return snapshots.get(id);
    }
    const recipeSamples=Object.keys(I.TYPES).filter(C.acceptsIngredientType).sort().map(typeId=>{
      const sample=I.createIngredientObject({id:'need-chain-type-sample',typeId,containedBy:'sample'});
      return {typeId,volume:S.physicalVolumeCubicMeters(sample)};
    });
    let contexts=null;
    function knownCookingContexts(){
      if(contexts)return contexts;
      contexts=[];
      const supports=furniture.filter(f=>f.supportsObjects===true&&f.cookingStation!==true&&available(st,a,'furniture:'+f.id)&&furnitureKnown(st,a,f));
      if(!supports.length)return contexts;
      for(const station of furniture.filter(f=>f.cookingStation===true&&available(st,a,'furniture:'+f.id))){
        let stationReachable;
        for(const pot of C.potsOnStation(st,station.id)){
          if(!available(st,a,'object:'+pot.id)||P.classifyObjectPointVisualAvailability(st,a,pot)?.visualAvailable!==true)continue;
          const empty=ownContents(pot.id);
          if(!empty||empty.count!==0||!observedMealOutputReach(st,a,pot))continue;
          stationReachable??=Number.isFinite(SP.bestInteractionPositionResult(st,a,{kind:'furniture',id:station.id},'default')?.traversalCost);
          if(!stationReachable||!Number.isFinite(SP.bestInteractionPositionResult(st,a,{kind:'object',id:pot.id},'receive')?.traversalCost))continue;
          contexts.push({station,pot,empty,supports});
        }
      }
      return contexts;
    }
    function storageTarget(id){
      if(!storageTargets.has(id))storageTargets.set(id,containerInspectionTarget(st,a,id));
      return storageTargets.get(id);
    }
    function evaluate(storageId,inputs,{requireCapacity=false,plan=null}={}){
      if(st!==E.getState()||a.held||P.lacksVisualPoseEnvelopeForSupportedLocomotion(a))return {availability:'unknown'};
      const storage=st.furniture?.[storageId],target=storageTarget(storageId);
      if(!storage||target?.kind!=='furniture')return {availability:'unknown'};
      const capacity=S.storageOf(storage).capacityCubicMeters,tolerance=Math.max(1e-12,capacity*1e-9);
      const snapshot=requireCapacity?ownContents(storageId):null;
      if(requireCapacity&&!snapshot)return {availability:'unknown'};
      const compatible=(inputs||recipeSamples).filter(x=>C.acceptsIngredientType(x.typeId)&&Number.isFinite(x.volume)&&x.volume>0);
      if(!compatible.length)return {availability:'blocked'};
      const possible=compatible.filter(x=>x.volume+(snapshot?.volume||0)<=capacity+tolerance);
      if(!possible.length)return {availability:'blocked'};
      for(const input of possible){
        const sample=I.createIngredientObject({id:'need-chain-type-sample',typeId:input.typeId,containedBy:'sample'});
        if(!O.canHoldObject(st,a,sample))continue;
        for(const {station,pot,empty,supports} of knownCookingContexts()){
          if(plan&&(station.id!==plan.stationId||pot.id!==plan.potId))continue;
          if(!C.cookwareAcceptsInputVolume(station,pot,input.typeId,input.volume))continue;
          for(const prep of supports){
            if(prep.id===storageId||(plan&&prep.id!==plan.sourceId))continue;
            if(!SP.supportPlacementCells(st,sample,prep.id,{intrinsicOnly:true}).length)continue;
            if(!prepCosts.has(prep.id))prepCosts.set(prep.id,supportCost(st,a,prep));
            if(!Number.isFinite(prepCosts.get(prep.id)))continue;
            return {availability:'satisfied',evidenceRefs:[
              {kind:'observation',key:'downstreamStorageAvailability',sourceId:storageId,observedTick:st.tick},
              ...(snapshot?[snapshot.evidence]:[]),
              {kind:'observation',key:'downstreamCookwareAvailability',objectId:pot.id,stationId:station.id,observedTick:st.tick},
              empty.evidence,
              {kind:'observation',key:'downstreamPrepSupport',sourceId:prep.id,observedTick:st.tick},
              {kind:'goal',key:'compatibleRecipeInput',recipeId:C.RECIPE_ID,ingredientTypeId:input.typeId,volumeCubicMeters:input.volume}
            ]};
          }
        }
      }
      // Unseen equipment or lack of observed empty cookware is unknown, not a
      // World-wide claim that no equipment exists.
      return {availability:'unknown'};
    }
    function assigned(inputs,assignmentId=null,destinationId=null){
      const assignments=T.knownAssignments(st,a).filter(x=>x.objectClass==='ingredient'&&
        (!assignmentId||x.id===assignmentId)&&(!destinationId||x.target.id===destinationId)).sort((x,y)=>x.id.localeCompare(y.id));
      let unknown=!assignments.length;
      for(const assignment of assignments){
        const result=evaluate(assignment.target.id,inputs,{requireCapacity:true});
        if(result.availability==='satisfied')return {...result,evidenceRefs:[{kind:'knownStorageAssignment',key:assignment.id,assignmentId:assignment.id},...result.evidenceRefs]};
        if(result.availability==='unknown')unknown=true;
      }
      return {availability:unknown?'unknown':'blocked'};
    }
    function forOption(option,component){
      switch(component.effect){
        case'meal':{
          if(!component.information){
            const pot=st.objects?.[option.potId];
            // Local/exposed Cooking already proves the actual ingredient and
            // cookware eligibility. Hunger also requires an exposed reachable output.
            return observedMealOutputReach(st,a,pot)?
              {availability:'satisfied',evidenceRefs:[{kind:'observation',key:'downstreamCookwareMealExposure',objectId:pot.id,observedTick:st.tick}]}:
              {availability:'unknown'};
          }
          const memory=K.readContainer(st,a,option.storageSourceId);
          return evaluate(option.storageSourceId,memory?.fresh?observedRecipeInputs(memory.items):null,{plan:option});
        }
        case'storedIngredient':return assigned(component.recipeInputs||[],option.storageAssignmentId,option.destinationId);
        case'carriedIngredient':case'cargoInformation':return assigned(component.recipeInputs||[]);
        case'storageInformation':return evaluate(option.sourceId,null);
        default:throw new Error('Unknown Food need-chain effect: '+component.effect);
      }
    }
    return forOption;
  }
  function foodNeedChain(st,a,options){
    if(a.kind!=='human'||!(a.needs?.hunger>0)||options.some(x=>x.id==='eat'))return null;
    const rootId='hunger:satisfyHunger',nodes=[],rootAlternatives=[],stored=[],carried=[],storageInfo=[];
    const branch=(id,alternatives)=>({id,availability:'unmet',alternatives});
    let downstream;
    for(let candidateRef=0;candidateRef<options.length;candidateRef++){
      const option=options[candidateRef],component=option.needChainScore;
      if(!component||!String(option.decisionProviderId||'').startsWith('food.'))continue;
      const id='food:candidate:'+JSON.stringify([option.decisionProviderId,option.id,component.effect,...['ingredientId','stationId','potId','storageSourceId','sourceId','destinationId','carrierId','storageAssignmentId'].map(k=>option[k]??null)]);
      nodes.push({id,candidateRef,availability:component.information?'information':'supported'});
      const alternative=[id];
      downstream??=downstreamCookingEvidenceQuery(st,a);
      const proof=downstream(option,component),proofId='food:downstream:'+id;
      nodes.push({id:proofId,...proof});
      // Visit evidence before the candidate so unsupported branches cannot
      // transfer motive and do not spend an edge visiting a rejected leaf.
      alternative.unshift(proofId);
      switch(component.effect){
        case'meal':rootAlternatives.push(alternative);break;
        case'storedIngredient':stored.push(alternative);break;
        case'carriedIngredient':case'cargoInformation':carried.push(alternative);break;
        case'storageInformation':storageInfo.push(alternative);break;
        default:throw new Error('Unknown Food need-chain effect: '+component.effect);
      }
    }
    if(storageInfo.length){nodes.push(branch('food:storageInformation',storageInfo));stored.push(['food:storageInformation']);}
    if(carried.length){nodes.push(branch('food:carriedIngredient',carried));stored.push(['food:carriedIngredient']);}
    if(stored.length){nodes.push(branch('food:storedIngredient',stored));rootAlternatives.push(['food:storedIngredient']);}
    if(!rootAlternatives.length)return null;
    nodes.push(branch(rootId,rootAlternatives));
    return {rootId,rootMotive:E.baseUtilityForAction(a,'eat'),pressure:a.needs.hunger,nodes};
  }
  E.registerNeedDrivenIntentChainProvider('food.hungerRecovery',foodNeedChain);
  E.containerInspectionTarget=containerInspectionTarget;
  E.PHYSICAL_REPLENISHMENT_VERSION='physical-replenishment-v4';
  E.physicalUnloadingOption=physicalUnloadingOption;
  E.validatePhysicalUnloadingChoice=validatePhysicalUnloadingChoice;
  E.registerDecisionOptionProvider('food.physicalUnloading',traceFoodProvider('food.physicalUnloading',(st,a)=>initialGroup('food.physicalUnloading',physicalUnloadingOption(st,a,{enumerate:true}),true)),490.5);
  E.registerActionLabelResolver('food.physicalUnloading',(st,a)=>a.action?.kind==='transferContainedObjects'&&a.action.autonomous?'卸貨入庫・'+(st.furniture[a.action.destinationId]?.name||a.action.destinationId)+'・'+({toSource:'前往搬運籃',takeSource:'拿起搬運籃',toDestination:'搬往收納處',placeSource:'合法放下搬運籃',inspectHeld:'檢視籃內食材',inspectPlaced:'檢視已放下的籃子',transferHeld:'逐件卸貨',takePlaced:'取出食材',carryChild:'搬運食材',storeChild:'存入收納處'}[a.action.phase]||'準備入庫'):null,491);
  E.physicalReplenishmentOption=physicalReplenishmentOption;
  E.validatePhysicalReplenishmentChoice=validatePhysicalReplenishmentChoice;
  E.registerDecisionOptionProvider('food.physicalReplenishment',traceFoodProvider('food.physicalReplenishment',(st,a,prior)=>initialGroup('food.physicalReplenishment',physicalReplenishmentOption(st,a,prior,{enumerate:true}),true)),491);
  E.EMERGENCY_PREEMPTIBLE?.add('inspectContainer');
  E.registerDecisionOptionProvider('food.cooking',traceFoodProvider('food.cooking',(st,a)=>initialGroup('food.cooking',decisionOptionFor(st,a,{enumerate:true})||pantryDecisionOptionFor(st,a,{enumerate:true}))),490);
  E.pantryCookingDecisionOption=pantryDecisionOptionFor;
  E.validatePantryCookingChoice=validatePantryCookingChoice;
  E.stagingIngredientEligible=stagingIngredientEligible;
  E.registerActionLabelResolver('food.cooking',(st,a)=>a.action?.kind==='cookMeal'?'料理・'+(a.action.phase==='cooking'?'持續加熱中':a.action.phase==='toPot'?'將食材放入鍋具':a.action.phase==='toStorage'?'前往收納處檢視食材':a.action.phase==='stageIngredient'?'搬運食材至指定檯面':a.action.phase==='prepareWorkspace'?'確認／清理備料檯面':a.action.phase==='returnForIngredient'?'返回收納處拿取食材':'準備料理'):null,490);
  E.EMERGENCY_PREEMPTIBLE?.add('cookMeal');
  E.COOKING_VERSION=C.VERSION;
  E.COOKING_PREPARATION_VERSION='cooking-preparation-v1-workspace-clearing';
  E.cookingDecisionOption=decisionOptionFor;
})();
