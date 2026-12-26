(() => {
  const E=window.SimEngine,C=window.SimFoodCooking,P=window.SimPerception,SP=window.SimSpatial,F=window.SimFood,TIME=window.SimWorld?.TIME;
  if(!TIME?.isToday||!E?.registerDecisionOptionProvider||C?.VERSION!=='food-cooking-v5-input-event'||!P?.classifyObjectPointVisualAvailability||!P?.lacksVisualPoseEnvelopeForSupportedLocomotion||!SP?.bestInteractionPositionResult||!F?.isExposedCookingMealContainer||!C?.cookwareAcceptsInputVolume)throw new Error('Cooking runtime requires canonical Engine, Food, Perception and Spatial contracts.');
  // Opt-in observation of actual initial-provider branches. No state, route or RNG query.
  let foodCandidateDiagnosticSink=null,activeFoodCandidateTrace=null;
  function setFoodCandidateDiagnosticSink(sink){
    if(sink!==null&&typeof sink!=='function')throw new Error('Food candidate diagnostic sink must be a function or null');
    foodCandidateDiagnosticSink=sink;
  }
  // All detail is projected from existing evaluated values, only inside initial choose().
  function noteFoodDetail(reason,detail={}){
    if(E.candidateFeasibilityTracing?.())E.noteCandidateFeasibility('foodEvidence',{reason,...detail});
  }
  function noteFoodCandidateRejection(reason,detail={}){
    if(activeFoodCandidateTrace)activeFoodCandidateTrace[reason]=(activeFoodCandidateTrace[reason]||0)+1;
    noteFoodDetail(reason,detail);
  }
  function rejectFoodCandidate(reason,detail){noteFoodCandidateRejection(reason,detail);return null;}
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
    if(!context||context.location!=='exposed')return rejectFoodCandidate('cooking.ingredientOrRecipeNotEligible',{ingredientId:ingredient.id,stationId:station.id,potId:pot.id,worldCheck:true});
    for(const key of ['object:'+ingredient.id,'object:'+pot.id,'furniture:'+station.id]){
      if(st.reservations?.[key]&&st.reservations[key]!==a.id)return rejectFoodCandidate('cooking.reserved',{targetKey:key,worldCheck:true});
    }
    const visible=P.classifyObjectPointVisualAvailability(st,a,ingredient);
    const potVisible=P.classifyObjectPointVisualAvailability(st,a,pot);
    if(visible?.visualAvailable!==true||potVisible?.visualAvailable!==true)return rejectFoodCandidate('cooking.visualUnavailable',{ingredientId:ingredient.id,potId:pot.id,ingredientVisible:visible?.visualAvailable===true,potVisible:potVisible?.visualAvailable===true,ingredientReason:visible?.unavailableReason??null,potReason:potVisible?.unavailableReason??null});
    const target=SP.bestInteractionPositionResult(st,a,{kind:'furniture',id:station.id},'default');
    const pickup=SP.bestInteractionPositionResult(st,a,{kind:'object',id:ingredient.id},'pickup');
    const receive=SP.bestInteractionPositionResult(st,a,{kind:'object',id:pot.id},'receive');
    if(![target,pickup,receive].every(result=>Number.isFinite(result?.traversalCost)))return rejectFoodCandidate('cooking.routeUnavailable',{ingredientId:ingredient.id,stationId:station.id,potId:pot.id,stationReachable:Number.isFinite(target?.traversalCost),pickupReachable:Number.isFinite(pickup?.traversalCost),receiveReachable:Number.isFinite(receive?.traversalCost)});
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
  // Private contents evidence for one pot: the actor's current legal contact, or a
  // still-fresh full inspection. A transfer-only record, another resident's
  // knowledge or a remote live query never proves what the pot holds.
  function cookwareContentsEvidence(st,a,potId){
    const contact=E.inspectContainedObjects(a,potId);
    if(contact)return {contact:true,items:contact.objectIds.map(id=>{const o=st.objects[id];
      return {objectId:id,ingredientTypeId:o.ingredient?.typeId||null,meal:o.meal!==undefined,volumeCubicMeters:window.SimObjectStorageVolume.physicalVolumeCubicMeters(o)};}),
      evidence:{kind:'observation',key:'loadedCookwareContact',role:'evidence',sourceId:potId,observedTick:st.tick}};
    const memory=window.SimContainerKnowledge?.readContainer(st,a,potId);
    return memory?.fresh?{contact:false,items:memory.items,
      evidence:{kind:'observation',key:'loadedCookwareObservation',role:'evidence',sourceId:potId,observedTick:memory.observedTick,sourceEventId:memory.sourceEventId}}:null;
  }
  // One compatible whole Ingredient, judged from the evidence items only.
  function soleCookableItem(pot,items){
    const item=items.length===1?items[0]:null,capacity=window.SimObjectStorageVolume.storageOf(pot)?.capacityCubicMeters;
    return item&&C.acceptsIngredientType(item.ingredientTypeId)&&item.volumeCubicMeters<=capacity+Math.max(1e-12,capacity*1e-9)?item:null;
  }
  function currentCookwareEvidence(st,a,pot){
    if(SP.isAtInteraction(st,a,{kind:'object',id:pot.id},'pickup'))return true;
    const at=SP.objectPosition(st,pot.id);
    if(!at||(at.x===a.position.x&&at.y===a.position.y))return false;
    return P.classifyObjectPointVisualAvailability(st,a,pot)?.visualAvailable===true;
  }
  // Shared admission of initial decision, Builder and replenishment judgement.
  function loadedCookingOptions(st,a){
    if(st!==E.getState()||a?.kind!=='human'||a.offMap||a.held||!window.SimObjectHandling||window.SimObjectHandling.availableSupportHands(st,a)<1||
      P.lacksVisualPoseEnvelopeForSupportedLocomotion(a))return [];
    const options=[];
    for(const station of Object.values(st.furniture||{}).filter(f=>f.cookingStation===true).sort((x,y)=>x.id.localeCompare(y.id)))for(const pot of C.potsOnStation(st,station.id)){
      const contents=cookwareContentsEvidence(st,a,pot.id),item=contents&&soleCookableItem(pot,contents.items);
      if(!item)continue;
      if(!currentCookwareEvidence(st,a,pot)){noteFoodDetail('loaded.cookwareNotObserved',{potId:pot.id});continue;}
      // Seeing that Ingredient elsewhere contradicts the remembered contents.
      const ingredient=st.objects[item.objectId];
      if(!contents.contact&&ingredient&&P.classifyObjectPointVisualAvailability(st,a,ingredient)?.visualAvailable===true){noteFoodDetail('loaded.contentsContradicted',{potId:pot.id});continue;}
      // Remote evidence does not query the hidden Ingredient's reservation; arrival does.
      if(['object:'+pot.id,'furniture:'+station.id,...(contents.contact?['object:'+item.objectId]:[])].some(key=>st.reservations?.[key]&&st.reservations[key]!==a.id)){noteFoodDetail('loaded.reserved',{potId:pot.id,worldCheck:true});continue;}
      const reach=SP.bestInteractionPositionResult(st,a,{kind:'object',id:pot.id},'pickup')?.traversalCost;
      const target=SP.bestInteractionPositionResult(st,a,{kind:'furniture',id:station.id},'default')?.traversalCost;
      if(![reach,target].every(Number.isFinite)){noteFoodDetail('loaded.routeUnavailable',{potId:pot.id,stationId:station.id});continue;}
      const traversal=Math.max(reach,target),localBase=24+Math.min(80,Number(a.needs?.hunger)||0)*.65,cost=Math.min(18,traversal*1.8);
      options.push({id:'cookMeal',inputMode:'confirmLoadedInput',ingredientId:item.objectId,stationId:station.id,potId:pot.id,
        observed:{ingredientId:item.objectId,potId:pot.id,observedTick:st.tick,contentsContact:contents.contact,contentsEventId:contents.evidence.sourceEventId??null},
        score:Math.max(0,localBase-cost),needChainScore:{localBase,cost,effect:'meal',information:false},
        why:['本人檢視得知鍋內已有完整食材','到場重新確認後接續單批料理'],
        decisionContributors:[
          contents.evidence,
          {kind:'observation',key:'cookwareVisualAvailability',role:'evidence',objectId:pot.id,observedTick:st.tick},
          {kind:'need',key:'hunger',role:'motivation',value:Number(a.needs?.hunger)||0},
          {kind:'spatial',key:'cookingStationTraversalCost',role:'cost',value:traversal}
        ]});
    }
    return options;
  }
  function validateLoadedCookingChoice(st,a,choice){
    const e=choice.observed;
    if(choice.inputMode!=='confirmLoadedInput'||e?.observedTick!==st.tick)return null;
    return loadedCookingOptions(st,a).find(current=>['ingredientId','stationId','potId'].every(key=>current[key]===choice[key])&&
      ['ingredientId','potId','contentsContact','contentsEventId'].every(key=>current.observed[key]===e[key]))||null;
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
    options.push(...loadedCookingOptions(st,a));
    options.sort((a,b)=>b.score-a.score||a.stationId.localeCompare(b.stationId)||a.ingredientId.localeCompare(b.ingredientId)||a.potId.localeCompare(b.potId));
    return legalOptions(options,enumerate,'cooking.noExposedOption');
  }
  const O=window.SimObjectHandling;
  function available(st,a,key){return !st.reservations?.[key]||st.reservations[key]===a.id;}
  function furnitureCurrentEvidence(st,a,f,contact=SP.isAtInteraction(st,a,{kind:'furniture',id:f.id},'default')){
    if(contact){noteFoodDetail('furniture.contact',{targetId:f.id,visual:'notEvaluated'});return 'contact';}
    if(!f.spatial?.solids?.length||!P.classifyFurnitureVisualSensoryAvailability){noteFoodDetail('furniture.visualGeometryUnavailable',{targetId:f.id,contact:false,visual:'notEvaluated'});return false;}
    const sample=P.deriveFurnitureSightSamples(f).targetSamples[0].position;
    if(sample.x===a.position.x&&sample.y===a.position.y){noteFoodDetail('furniture.coincidentPoint',{targetId:f.id,contact:false,visual:'notEvaluated'});return false;}
    const visual=P.classifyFurnitureVisualSensoryAvailability(st,a,f),known=visual?.visualAvailable===true;
    noteFoodDetail(known?'furniture.visible':'furniture.visualUnavailable',{targetId:f.id,contact:false,visualReason:visual?.unavailableReason??null});
    return known?'visual':null;
  }
  // A fixed preparation location can be recalled only from this actor's
  // retained successful operation, never from another observer or live cargo.
  function preparationSupportEvidence(st,a,f){
    const current=furnitureCurrentEvidence(st,a,f);
    if(current)return {kind:'observation',key:'downstreamPrepSupport',role:'evidence',sourceId:f.id,observedTick:st.tick};
    if(f.passageYielding||st.agents?.[a.id]!==a)return null;
    const memory=(a.episodicMemories||[]).filter(m=>{
      const e=st.causes?.[m.sourceEventId];
      return m.kind==='episodic'&&m.id===`memory:${a.id}:${m.sourceEventId}`&&m.observed?.action==='objectSupportPlacement'&&m.observed.actorId===a.id&&
        Number.isSafeInteger(m.observedTick)&&m.observedTick>=0&&m.observedTick<=st.tick&&e?.id===m.sourceEventId&&e.tick===m.observedTick&&
        e.type==='normal'&&e.data?.action==='objectSupportPlacement'&&e.data.actor===a.id&&e.data.supportId===f.id;
    }).sort((x,y)=>y.observedTick-x.observedTick||x.id.localeCompare(y.id))[0];
    if(!memory)return null;
    noteFoodDetail('prep.knownOperationHistory',{targetId:f.id,observedTick:memory.observedTick,sourceEventId:memory.sourceEventId});
    return {kind:'observation',key:'fixedPreparationOperationHistory',role:'evidence',sourceId:f.id,observedTick:memory.observedTick,sourceEventId:memory.sourceEventId};
  }
  function knownPreparationSupports(st,a,furniture){
    return furniture.flatMap(f=>{
      if(f.supportsObjects!==true||f.cookingStation===true)return [];
      if(!available(st,a,'furniture:'+f.id)){noteFoodDetail('prep.reserved',{targetId:f.id,worldCheck:true,visual:'notEvaluated'});return [];}
      const evidence=preparationSupportEvidence(st,a,f);
      if(!evidence)noteFoodDetail('prep.evidenceUnavailable',{targetId:f.id});
      return evidence?[{f,evidence}]:[];
    });
  }
  // Fixed storage only: existing private evidence authorizes an approach, not
  // current contents, reservation, accessibility or a movable object's location.
  function fixedStorageEvidence(st,a,f,contact){
    if(f?.objectContainment!==true)return null;
    const current=furnitureCurrentEvidence(st,a,f,contact);
    if(current)return {kind:'observation',key:'storageAvailability',role:'evidence',sourceId:f.id,observedTick:st.tick,locationEvidence:current};
    const K=window.SimContainerKnowledge,T=window.SimTidyingState;
    if((a.containerObservations!==undefined&&!K)||(a.knownObjectStorageAssignmentIds?.length&&!T))throw new Error('Fixed storage evidence requires existing knowledge owners');
    const record=K?.readContainer(st,a,f.id),event=record?.sourceEventId&&st.causes?.[record.sourceEventId];
    if(record?.containerKind==='furniture'&&Number.isSafeInteger(record.observedTick)&&record.observedTick>=0&&record.observedTick<=st.tick&&
      event?.tick===record.observedTick&&event.data?.actor===a.id&&event.data?.sourceId===f.id&&event.data?.action==='inspectContainer'){
      noteFoodDetail('furniture.knownInspectionHistory',{targetId:f.id,observedTick:record.observedTick,sourceEventId:record.sourceEventId});
      return {kind:'observation',key:'fixedStorageInspectionHistory',role:'evidence',sourceId:f.id,observedTick:record.observedTick,sourceEventId:record.sourceEventId};
    }
    // Only an ingredient storage place says anything about food; a bookcase that keeps one book does not.
    const assignment=T?.knownAssignments(st,a).filter(x=>x.objectClass==='ingredient'&&x.target?.kind==='furniture'&&x.target.id===f.id&&x.mode==='contain').sort((x,y)=>x.id.localeCompare(y.id))[0];
    if(!assignment)return null;
    noteFoodDetail('furniture.knownStorageAssignment',{targetId:f.id,assignmentId:assignment.id});
    return {kind:'knownStorageAssignment',key:assignment.id,role:'evidence',assignmentId:assignment.id,sourceId:f.id};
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
    const storage=furniture.flatMap(f=>{
      if(f.objectContainment!==true)return [];
      if(!available(st,a,'furniture:'+f.id)){noteFoodDetail('pantry.storageReserved',{targetId:f.id,worldCheck:true,visual:'notEvaluated'});return [];}
      const evidence=fixedStorageEvidence(st,a,f);
      if(!evidence){noteFoodDetail('pantry.storageEvidenceUnavailable',{targetId:f.id,contents:'notEvaluated'});return [];}
      return [{f,evidence,contact:E.inspectContainedObjects(a,f.id)}];
    })
      .filter(({f,contact})=>{
        if(contact){noteFoodDetail('pantry.storageContact',{targetId:f.id,contents:'contact'});return true;}
        const memory=window.SimContainerKnowledge?.readContainer(st,a,f.id);
        const eligible=!memory?.fresh||memory.items.some(item=>item.ingredientTypeId);
        noteFoodDetail(!memory?'pantry.storageObservationMissing':memory.fresh?'pantry.storageObservationFresh':memory.observedTick==null?'pantry.storageObservationPartial':'pantry.storageObservationStale',{targetId:f.id,observedTick:memory?.observedTick??null,sourceEventId:memory?.sourceEventId??null});
        if(!eligible)noteFoodCandidateRejection('pantry.observedNoIngredient',{targetId:f.id,observedTick:memory.observedTick,sourceEventId:memory.sourceEventId});return eligible;
      });
    if(!storage.length)return rejectFoodCandidate('pantry.noAvailableKnownStorage');
    const supports=knownPreparationSupports(st,a,furniture);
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
        if(!available(st,a,'object:'+pot.id)){noteFoodCandidateRejection('pantry.cookwareReservedOrNotEmpty',{potId:pot.id,detail:'reserved',worldCheck:true,visual:'notEvaluated'});continue;}
        if(!status.withinCapacity){noteFoodCandidateRejection('pantry.cookwareReservedOrNotEmpty',{potId:pot.id,detail:'outsideCapacity',worldCheck:true,visual:'notEvaluated'});continue;}
        if(status.count!==0){noteFoodCandidateRejection('pantry.cookwareReservedOrNotEmpty',{potId:pot.id,detail:'notEmpty',worldCheck:true,visual:'notEvaluated'});continue;}
        const pos=SP.objectPosition(st,pot.id);
        if(!pos||(pos.x===a.position.x&&pos.y===a.position.y)){noteFoodCandidateRejection('pantry.cookwareVisualUnavailable',{potId:pot.id,detail:!pos?'positionUnavailable':'coincidentPoint',visual:'notEvaluated'});continue;}
        const potVisual=P.classifyObjectPointVisualAvailability(st,a,pot);
        if(potVisual?.visualAvailable!==true){noteFoodCandidateRejection('pantry.cookwareVisualUnavailable',{potId:pot.id,detail:'visualUnavailable',visualReason:potVisual?.unavailableReason??null});continue;}
        target??=SP.bestInteractionPositionResult(st,a,{kind:'furniture',id:station.id},'default')||{traversalCost:Infinity};
        if(!Number.isFinite(target.traversalCost)){noteFoodCandidateRejection('pantry.stationRouteUnavailable',{stationId:station.id,potId:pot.id});continue;}
        if(!Number.isFinite(SP.bestInteractionPositionResult(st,a,{kind:'object',id:pot.id},'receive')?.traversalCost)){noteFoodCandidateRejection('pantry.receiveRouteUnavailable',{stationId:station.id,potId:pot.id});continue;}
        for(const source of storage)for(const prep of supports){
          if(source.f.id===prep.f.id)continue;
          // Only a real local inspection may use child identity. Remote selection is an
          // uncertain search for food, independent of the hidden inventory.
          if(source.contact&&!source.contact.objectIds.some(id=>stagingIngredientEligible(st,a,st.objects[id],source.f.id,station.id,pot.id,prep.f.id))){noteFoodCandidateRejection('pantry.contactNoEligibleIngredient',{targetId:source.f.id,potId:pot.id,prepId:prep.f.id});continue;}
          const sourceCost=costOnce(sourceCosts,source.f.id,()=>SP.bestInteractionPositionResult(st,a,{kind:'furniture',id:source.f.id},'default')?.traversalCost??Infinity);
          if(!Number.isFinite(sourceCost)){noteFoodCandidateRejection('pantry.storageRouteUnavailable',{targetId:source.f.id,potId:pot.id,prepId:prep.f.id});continue;}
          const prepCost=costOnce(supportCosts,prep.f.id,()=>supportCost(st,a,prep.f));
          if(!Number.isFinite(prepCost)){noteFoodCandidateRejection('pantry.prepRouteUnavailable',{targetId:prep.f.id,potId:pot.id,storageId:source.f.id});continue;}
          const distance=SP.manhattan(station.displayAt,prep.f.displayAt);
          const localBase=24+Math.min(80,Number(a.needs?.hunger)||0)*.65,cost=Math.min(18,(sourceCost+prepCost+target.traversalCost)*1.8)+(source.contact?0:4),score=Math.max(0,localBase-Math.min(18,(sourceCost+prepCost+target.traversalCost)*1.8)-(source.contact?0:4));
          options.push({id:'cookMeal',storageSourceId:source.f.id,sourceId:prep.f.id,stationId:station.id,potId:pot.id,
            observed:{storageSourceId:source.f.id,sourceId:prep.f.id,potId:pot.id,observedTick:st.tick,storageContact:!!source.contact,...(prep.evidence.sourceEventId?{prepHistoryEventId:prep.evidence.sourceEventId}:{})},
            score,needChainScore:{localBase,cost,effect:'meal',information:!source.contact},prepDistance:distance,why:['已知可到達的固定收納處及已觀察到的料理設備','到場檢視後才決定是否取出可料理食材'],
            decisionContributors:[
              source.evidence,
              ...(prep.evidence.sourceEventId?[prep.evidence]:[]),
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
      ['storageSourceId','sourceId','potId','storageContact','prepHistoryEventId'].every(key=>e[key]===current.observed[key]))||null;
  }
  // Generic inspection target, using the same current contact/visual and approach
  // authorities. Query-only: no observation or knowledge mutation during planning.
  function containerInspectionTarget(st,a,id){
    if(a?.kind!=='human'||a.offMap||a.held||P.lacksVisualPoseEnvelopeForSupportedLocomotion(a)){noteFoodDetail('inspect.actorHandsOrPoseUnavailable',{targetId:id});return null;}
    const target=SP.objectContainerTarget(st,id);
    if(!target||target.entity.objectContainment!==true){noteFoodDetail('inspect.targetUnavailable',{targetId:id,worldCheck:true});return null;}
    if(!available(st,a,target.kind+':'+id)){noteFoodDetail('inspect.reserved',{targetId:id,worldCheck:true,visual:'notEvaluated'});return null;}
    if(target.kind==='object'&&(target.entity.portable!==true||target.entity.resourceContainer===true||E.holderOf(id))){noteFoodDetail('inspect.objectIneligibleOrHeld',{targetId:id,worldCheck:true,visual:'notEvaluated'});return null;}
    const affordance=target.kind==='object'?'pickup':'default',contact=SP.isAtInteraction(st,a,{kind:target.kind,id},affordance);
    let evidence=null,known=contact;
    if(target.kind==='furniture'){
      evidence=fixedStorageEvidence(st,a,target.entity,contact);known=!!evidence;
    }else if(!known){
        // Ground pickup can require a different posture even on the same node.
        // Without legal contact, a coincident point has no defined visual bearing.
        // Do not manufacture visibility or relax Perception's strict geometry.
        const position=SP.objectPosition(st,id);
        if(!position||(Math.abs(position.x-a.position.x)<1e-12&&Math.abs(position.y-a.position.y)<1e-12)){noteFoodDetail(!position?'inspect.positionUnavailable':'inspect.coincidentPoint',{targetId:id,contact:false,visual:'notEvaluated',route:'notEvaluated'});return null;}
        const visual=P.classifyObjectPointVisualAvailability(st,a,target.entity);
        known=visual?.visualAvailable===true;
        noteFoodDetail(known?'inspect.objectVisible':'inspect.objectVisualUnavailable',{targetId:id,contact:false,visualReason:visual?.unavailableReason??null});
    }
    if(!known){noteFoodDetail('inspect.targetEvidenceUnavailable',{targetId:id,contact:false,route:'notEvaluated'});return null;}
    const cost=SP.bestInteractionPositionResult(st,a,{kind:target.kind,id},affordance)?.traversalCost;
    const reachable=Number.isFinite(cost);
    noteFoodDetail(reachable?'inspect.reachable':'inspect.routeUnavailable',{targetId:id,contact,affordance,route:reachable?'reachable':'unreachable',cost:reachable?cost:null});
    return reachable?{id,kind:target.kind,cost,...(evidence?{evidence}:{})}:null;
  }
  // Candidate filter only. Carrier pickup, supply and unloading share the target
  // query above and must stay available while an inspection retry is suspended.
  function inspectionRetryAllowed(st,a,target){
    const allowed=E.containerInspectionRetryAllowed(st,a,target);
    if(!allowed)noteFoodDetail('inspect.retrySuspended',{targetId:target.id});
    return allowed;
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
      if(!carrier?.portable||!carrier.objectContainment||carrier.resourceContainer||carrier.cookingEligible||carrier.canEatFrom||!O.canHoldObject(st,a,carrier)){noteFoodDetail('unload.carrierIneligible',{targetId:record.containerId,worldCheck:true});continue;}
      const held=a.held===carrier.id;
      if(!available(st,a,'object:'+carrier.id)||(!held&&E.holderOf(carrier.id))){noteFoodDetail('unload.carrierReservedOrHeld',{targetId:carrier.id,worldCheck:true});continue;}
      const opportunity=held?{cost:0}:containerInspectionTarget(st,a,carrier.id);
      if(!opportunity){noteFoodCandidateRejection('unload.carrierNotKnownReachable',{targetId:carrier.id});continue;}
      const known=K.readContainer(st,a,carrier.id),items=known.recentItems.filter(x=>x.ingredientTypeId);
      noteFoodDetail(items.length?'unload.recentCargo':'unload.noRecentCargo',{targetId:carrier.id,fresh:known.fresh,observedTick:known.observedTick,sourceEventId:known.sourceEventId});
      if(!items.length){
        if(!held&&!known.fresh&&inspectionRetryAllowed(st,a,opportunity)){
          const localBase=54,cost=Math.min(18,opportunity.cost*1.2),score=Math.max(0,localBase-cost);
          choices.push({id:'inspectContainer',sourceId:carrier.id,observedTick:st.tick,score,needChainScore:{localBase,cost,effect:'cargoInformation',information:true,recipeInputs:observedRecipeInputs(record.items)},
            why:['重新確認已知搬運籃內的食材'],
            decisionContributors:[{kind:'observation',key:'unloadingCargoStale',role:'evidence',sourceId:carrier.id,sourceEventId:known.sourceEventId}]});
        }
        continue;
      }
      for(const assignment of assignments){
        const dest=st.furniture?.[assignment.target.id];
        // A held carrier may be carried to a storage place that is busy now; the Action waits there.
        if(!dest?.objectContainment||(!held&&!available(st,a,'furniture:'+dest.id))){noteFoodCandidateRejection('unload.destinationUnavailable',{targetId:assignment.target.id,assignmentId:assignment.id,worldCheck:true});continue;}
        const memory=K.readContainer(st,a,dest.id);
        const capacity=S.storageOf(dest).capacityCubicMeters;
        const observedVolume=memory?.fresh?memory.items.reduce((sum,x)=>sum+x.volumeCubicMeters,0):0;
        if(!items.some(x=>x.volumeCubicMeters<=capacity-observedVolume+Math.max(1e-12,capacity*1e-9))){noteFoodCandidateRejection('unload.observedCapacityInsufficient',{targetId:dest.id,observedCapacity:memory?.fresh===true,observedTick:memory?.observedTick??null});continue;}
        const route=SP.bestInteractionPositionResult(st,a,{kind:'furniture',id:dest.id},'default');
        if(!Number.isFinite(route?.traversalCost)){noteFoodCandidateRejection('unload.destinationRouteUnavailable',{targetId:dest.id});continue;}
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
  function physicalSupplyCarrierEligible(st,a,carrier){
    return carrier.portable===true&&carrier.objectContainment===true&&carrier.resourceContainer!==true&&carrier.cookingEligible!==true&&!carrier.canEatFrom&&O.canHoldObject(st,a,carrier);
  }
  // One judgement of remembered food in currently observed cookware, shared by the
  // recent-food veto and the batch deficit. Everything not listed still blocks supply.
  //   'retained': stock exists but cannot be used now; no trip for more, while other
  //               legal storage inspection may proceed.
  //   'unusable': own contact or fresh full inspection proves no existing consumer.
  // Unknown, stale or partial evidence is never proof of an empty pot or a shortage.
  function cookwareFoodJudgement(st,a,records){
    const judged=new Map(),loaded=loadedCookingOptions(st,a),eatable=E.canSatisfyHunger(a);
    for(const record of records){
      const pot=record.containerKind==='object'?st.objects?.[record.containerId]:null;
      const foods=record.recentItems.filter(item=>item.ingredientTypeId||item.meal);
      if(!foods.length||!window.SimFoodCookwareEligibility.cookingEligible(pot)||E.holderOf(pot.id)||!currentCookwareEvidence(st,a,pot))continue;
      const contents=cookwareContentsEvidence(st,a,pot.id);
      for(const item of foods){
        if(item.meal?eatable:loaded.some(x=>x.potId===pot.id&&x.ingredientId===item.objectId))continue;
        const gone=contents?.contact&&!contents.items.some(x=>x.objectId===item.objectId);
        const unusable=!!contents&&(gone||(item.meal?!F.isExposedCookingMealContainer(pot):!soleCookableItem(pot,contents.items)));
        judged.set(item.objectId,unusable?'unusable':'retained');
        noteFoodDetail(unusable?'supply.cookwareFoodUnusable':'supply.cookwareFoodRetained',{targetId:pot.id,observedTick:contents?.evidence.observedTick??null});
      }
    }
    return judged;
  }
  // Whole Ingredients one autonomous trip restocks to (approved 2026-12-20). A fixed
  // calibration: not a household forecast, and never compared with live stock.
  const SUPPLY_TARGET_UNITS=6;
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
    if(E.candidateFeasibilityTracing?.())for(const record of records)noteFoodDetail(record.fresh?'supply.observationFresh':record.observedTick==null?'supply.observationPartial':'supply.observationStale',{targetId:record.containerId,observedTick:record.observedTick,sourceEventId:record.sourceEventId});
    const blockedFood=cookwareFoodJudgement(st,a,records);
    if(records.some(x=>{const hasFood=x.recentItems.some(item=>(item.ingredientTypeId||item.meal)&&!blockedFood.has(item.objectId));if(hasFood)noteFoodDetail('supply.recentFoodWitness',{targetId:x.containerId,observedTick:x.observedTick,sourceEventId:x.sourceEventId});return hasFood;}))return rejectFoodCandidate('supply.recentKnownFood');
    if(priorOptions?priorOptions.some(x=>x.id==='eat'||(x.id==='cookMeal'&&x.ingredientId)):(E.canSatisfyHunger(a)||decisionOptionFor(st,a)))return rejectFoodCandidate('supply.directEatOrExposedCookExists');
    const inspected=records.filter(x=>x.containerKind==='furniture'&&x.fresh);
    const unknown=Object.values(st.furniture||{}).filter(f=>{
      if(f.objectContainment!==true)return false;
      const fresh=inspected.some(x=>x.containerId===f.id);
      noteFoodDetail(fresh?'supply.freshInspectionExists':'supply.noFreshInspection',{targetId:f.id});
      return !fresh;
    })
      .map(f=>containerInspectionTarget(st,a,f.id)).filter(t=>t&&inspectionRetryAllowed(st,a,t))
      .sort((x,y)=>x.cost-y.cost||x.id.localeCompare(y.id));
    if(unknown.length){
      const choices=unknown.map(t=>{
        const localBase=.85*h,cost=Math.min(18,t.cost*1.2),score=Math.max(0,localBase-cost);
        return {id:'inspectContainer',sourceId:t.id,observedTick:st.tick,score,needChainScore:{localBase,cost,effect:'storageInformation',information:true},
          why:['需要確認已知收納處的食物資訊'],
          decisionContributors:[{kind:'need',key:'hunger',value:n.hunger,role:'motivation'},
            {kind:'observation',key:'containerKnowledgeUnknownOrStale',sourceId:t.id,role:'evidence'},
            t.evidence,
            {kind:'spatial',key:'storageTraversalCost',value:t.cost,role:'cost'}]};
      });
      if(choices[0].score<=0)noteFoodCandidateRejection('supply.inspectionNonpositiveScore');
      return enumerate?choices:choices[0].score>0?choices[0]:null;
    }
    if([...blockedFood.values()].includes('retained'))return rejectFoodCandidate('supply.knownFoodRetained');
    const empty=inspected.filter(x=>!x.items.some(item=>item.ingredientTypeId||item.meal));
    if(!empty.length)return rejectFoodCandidate('supply.noFreshObservedShortage',{freshInspectedCount:inspected.length});
    if(E.candidateFeasibilityTracing?.())noteFoodDetail('supply.shortageWitness',{targetIds:empty.map(x=>x.containerId)});
    const options=[];
    for(const sourceId of [...a.knownOffMapIngredientSourceIds].sort()){
      if(a.offMapIngredientExperiences.some(x=>x.sourceId===sourceId&&x.status==='exhausted'&&TIME.isToday(st,x.observedTick))){noteFoodCandidateRejection('supply.knownSourceExhausted');continue;}
      const source=st.offMapIngredientSources?.[sourceId];
      if(!source)throw new Error('Unresolved known physical supply source: '+sourceId);
      const exit=SP.getExit(st,source.exitId);
      if(!exit||!SP.exitStructurallyAvailable(st,exit)){noteFoodCandidateRejection('supply.exitUnavailable');continue;}
      const exitCost=SP.traversalCost(st,a,exit.access);
      if(!Number.isFinite(exitCost)){noteFoodCandidateRejection('supply.exitRouteUnavailable');continue;}
      // Restock towards the target using only this actor's own recent memory.
      const knownUnits=records.reduce((sum,x)=>sum+x.recentItems.filter(item=>item.ingredientTypeId===source.ingredientTypeId&&blockedFood.get(item.objectId)!=='unusable').length,0);
      const shortfall=Math.max(0,SUPPLY_TARGET_UNITS-knownUnits);
      if(shortfall===0){noteFoodCandidateRejection('supply.noBatchDeficit');continue;}
      const sample=I.createIngredientObject({id:'replenishment-sample',typeId:source.ingredientTypeId,containedBy:'sample'});
      const unitVolume=S.physicalVolumeCubicMeters(sample);
      for(const carrier of Object.values(st.objects||{})){
        if(!physicalSupplyCarrierEligible(st,a,carrier))continue;
        const target=containerInspectionTarget(st,a,carrier.id);
        if(!target){noteFoodCandidateRejection('supply.carrierNotKnownReachable',{targetId:carrier.id});continue;}
        const memory=K.readContainer(st,a,carrier.id),capacity=S.storageOf(carrier).capacityCubicMeters;
        const knownVolume=memory?.fresh?memory.items.reduce((sum,item)=>sum+item.volumeCubicMeters,0):0;
        // A smaller carrier brings back fewer units; it is rejected only when not even one fits.
        const unitLimit=Math.min(shortfall,Math.floor((capacity-knownVolume+1e-12)/unitVolume));
        if(unitLimit<1){noteFoodCandidateRejection('supply.observedCapacityInsufficient',{targetId:carrier.id,observedCapacity:memory?.fresh===true,observedTick:memory?.observedTick??null});continue;}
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
            {kind:'goal',key:'ingredientStockShortfall',value:unitLimit,role:'targetSelection'}]});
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
    if(!F.isExposedCookingMealContainer(pot)){noteFoodDetail('downstream.outputNotExposed',{potId:pot?.id??null,worldCheck:true,route:'notEvaluated'});return false;}
    const reachable=Number.isFinite(SP.bestInteractionPositionResult(st,a,{kind:'object',id:pot.id},'eatFrom')?.traversalCost);
    if(!reachable)noteFoodDetail('downstream.outputRouteUnavailable',{potId:pot.id});
    return reachable;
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
        noteFoodDetail(contact?'downstream.contentsContact':memory?.fresh?'downstream.contentsFresh':!memory?'downstream.contentsMissing':memory.observedTick==null?'downstream.contentsPartial':'downstream.contentsStale',{targetId:id,observedTick:contact?st.tick:memory?.observedTick??null,sourceEventId:contact?null:memory?.sourceEventId??null});
        snapshots.set(id,snapshot);
      }else noteFoodDetail('downstream.contentsReused',{targetId:id});
      return snapshots.get(id);
    }
    const recipeSamples=Object.keys(I.TYPES).filter(C.acceptsIngredientType).sort().map(typeId=>{
      const sample=I.createIngredientObject({id:'need-chain-type-sample',typeId,containedBy:'sample'});
      return {typeId,volume:S.physicalVolumeCubicMeters(sample)};
    });
    let contexts=null;
    function knownCookingContexts(){
      if(contexts){noteFoodDetail('downstream.contextsReused',{count:contexts.length});return contexts;}
      contexts=[];
      const supports=knownPreparationSupports(st,a,furniture);
      if(!supports.length){noteFoodDetail('downstream.noKnownPrepSupport');return contexts;}
      for(const station of furniture.filter(f=>f.cookingStation===true&&available(st,a,'furniture:'+f.id))){
        let stationReachable;
        for(const pot of C.potsOnStation(st,station.id)){
          if(!available(st,a,'object:'+pot.id)){noteFoodDetail('downstream.potReserved',{potId:pot.id,worldCheck:true,visual:'notEvaluated'});continue;}
          const visual=P.classifyObjectPointVisualAvailability(st,a,pot);
          if(visual?.visualAvailable!==true){noteFoodDetail('downstream.potVisualUnavailable',{potId:pot.id,visualReason:visual?.unavailableReason??null,contents:'notEvaluated'});continue;}
          const empty=ownContents(pot.id);
          if(!empty){noteFoodDetail('downstream.potOccupancyUnknown',{potId:pot.id,output:'notEvaluated'});continue;}
          if(empty.count!==0){noteFoodDetail('downstream.observedPotNotEmpty',{potId:pot.id,output:'notEvaluated'});continue;}
          if(!observedMealOutputReach(st,a,pot))continue;
          stationReachable??=Number.isFinite(SP.bestInteractionPositionResult(st,a,{kind:'furniture',id:station.id},'default')?.traversalCost);
          if(!stationReachable){noteFoodDetail('downstream.stationRouteUnavailable',{stationId:station.id,potId:pot.id,receive:'notEvaluated'});continue;}
          if(!Number.isFinite(SP.bestInteractionPositionResult(st,a,{kind:'object',id:pot.id},'receive')?.traversalCost)){noteFoodDetail('downstream.receiveRouteUnavailable',{stationId:station.id,potId:pot.id});continue;}
          contexts.push({station,pot,empty,supports});
        }
      }
      return contexts;
    }
    function storageTarget(id){
      if(!storageTargets.has(id))storageTargets.set(id,containerInspectionTarget(st,a,id));
      else noteFoodDetail('downstream.storageTargetReused',{targetId:id});
      return storageTargets.get(id);
    }
    function evaluate(storageId,inputs,{requireCapacity=false,plan=null}={}){
      if(st!==E.getState()||a.held||P.lacksVisualPoseEnvelopeForSupportedLocomotion(a)){noteFoodDetail('downstream.actorContextUnknown');return {availability:'unknown'};}
      const storage=st.furniture?.[storageId],target=storageTarget(storageId);
      if(!storage||target?.kind!=='furniture'){noteFoodDetail('downstream.storageTargetUnknown',{targetId:storageId});return {availability:'unknown'};}
      const capacity=S.storageOf(storage).capacityCubicMeters,tolerance=Math.max(1e-12,capacity*1e-9);
      const snapshot=requireCapacity?ownContents(storageId):null;
      if(requireCapacity&&!snapshot){noteFoodDetail('downstream.destinationCapacityUnknown',{targetId:storageId});return {availability:'unknown'};}
      const compatible=(inputs||recipeSamples).filter(x=>C.acceptsIngredientType(x.typeId)&&Number.isFinite(x.volume)&&x.volume>0);
      if(!compatible.length){noteFoodDetail('downstream.recipeInputIncompatible',{targetId:storageId});return {availability:'blocked'};}
      const possible=compatible.filter(x=>x.volume+(snapshot?.volume||0)<=capacity+tolerance);
      if(!possible.length){noteFoodDetail('downstream.storageVolumeInsufficient',{targetId:storageId,observedCapacity:requireCapacity});return {availability:'blocked'};}
      for(const input of possible){
        const sample=I.createIngredientObject({id:'need-chain-type-sample',typeId:input.typeId,containedBy:'sample'});
        if(!O.canHoldObject(st,a,sample)){noteFoodDetail('downstream.inputHandlingUnavailable',{typeId:input.typeId});continue;}
        for(const {station,pot,empty,supports} of knownCookingContexts()){
          if(plan&&(station.id!==plan.stationId||pot.id!==plan.potId))continue;
          if(!C.cookwareAcceptsInputVolume(station,pot,input.typeId,input.volume)){noteFoodDetail('downstream.cookwareInputIncompatible',{potId:pot.id,stationId:station.id,typeId:input.typeId});continue;}
          for(const {f:prep,evidence:prepEvidence} of supports){
            if(prep.id===storageId||(plan&&prep.id!==plan.sourceId))continue;
            if(!SP.supportPlacementCells(st,sample,prep.id,{intrinsicOnly:true}).length){noteFoodDetail('downstream.prepIntrinsicFitUnavailable',{prepId:prep.id,typeId:input.typeId});continue;}
            if(!prepCosts.has(prep.id))prepCosts.set(prep.id,supportCost(st,a,prep));
            if(!Number.isFinite(prepCosts.get(prep.id))){noteFoodDetail('downstream.prepRouteUnavailable',{prepId:prep.id});continue;}
            return {availability:'satisfied',evidenceRefs:[
              target.evidence.key==='storageAvailability'?{...target.evidence,key:'downstreamStorageAvailability'}:target.evidence,
              ...(snapshot?[snapshot.evidence]:[]),
              {kind:'observation',key:'downstreamCookwareAvailability',objectId:pot.id,stationId:station.id,observedTick:st.tick},
              empty.evidence,
              prepEvidence.sourceEventId?prepEvidence:{kind:'observation',key:'downstreamPrepSupport',sourceId:prep.id,observedTick:st.tick},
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
      if(unknown)noteFoodDetail('downstream.noKnownIngredientAssignment',{assignmentId,destinationId});
      for(const assignment of assignments){
        const result=evaluate(assignment.target.id,inputs,{requireCapacity:true});
        noteFoodDetail('downstream.assignmentResult',{assignmentId:assignment.id,targetId:assignment.target.id,availability:result.availability});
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
              {availability:'satisfied',evidenceRefs:[...option.decisionContributors.filter(x=>['loadedCookwareContact','loadedCookwareObservation'].includes(x.key)),{kind:'observation',key:'downstreamCookwareMealExposure',objectId:pot.id,observedTick:st.tick}]}:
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
  // Only positive current vision can close this information gap. Hidden pot
  // identity, contents, diagnostic reasons and counterfactual viewpoints are not inputs.
  function observedCookingEquipment(st,a){
    if(P.lacksVisualPoseEnvelopeForSupportedLocomotion(a))return false;
    return Object.values(st.furniture||{}).filter(f=>f.cookingStation===true).some(station=>C.potsOnStation(st,station.id).some(pot=>P.classifyObjectPointVisualAvailability(st,a,pot).visualAvailable===true));
  }
  function equipmentObservationOptions(st,a,prior=null){
    if(a.kind!=='human'||a.offMap||a.held||!(a.needs?.hunger>0)||P.lacksVisualPoseEnvelopeForSupportedLocomotion(a)||
      (prior?prior.some(x=>x.id==='eat'):E.canSatisfyHunger(a))||observedCookingEquipment(st,a))return [];
    // Missing cookware vision is not a blocker for an independently actionable
    // supply step. Protect a currently known reachable carrier opportunity also
    // while a legal storage inspection is pending; turning can lose that evidence.
    // The same independent opportunity protection applies to actual unloading.
    // Use all admitted leaves, not just the local winner (which may be inspection).
    const unloading=prior?prior.filter(x=>x.decisionProviderId==='food.physicalUnloading'):(physicalUnloadingOption(st,a,{enumerate:true})||[]);
    if(unloading.some(x=>x.id==='transferContainedObjects'&&x.autonomous===true&&x.score>0))return [];
    const supply=prior?prior.filter(x=>x.decisionProviderId==='food.physicalReplenishment'):[physicalReplenishmentOption(st,a)];
    const positive=supply.filter(x=>x?.score>0);
    if(positive.some(x=>x.id==='externalSupply'&&x.mode==='physicalIngredient'&&x.autonomous===true))return [];
    if(positive.some(x=>x.id==='inspectContainer')&&Object.values(st.objects||{}).some(carrier=>physicalSupplyCarrierEligible(st,a,carrier)&&containerInspectionTarget(st,a,carrier.id)))return [];
    const furniture=Object.values(st.furniture||{}).filter(f=>!f.passageYielding).sort((x,y)=>x.id.localeCompare(y.id));
    const anchors=[...knownPreparationSupports(st,a,furniture),...furniture.filter(f=>f.cookingStation===true).flatMap(f=>furnitureCurrentEvidence(st,a,f)?[{f,evidence:{kind:'observation',key:'currentCookingStation',role:'evidence',sourceId:f.id,observedTick:st.tick}}]:[])];
    anchors.sort((x,y)=>Number(!!y.evidence.sourceEventId)-Number(!!x.evidence.sourceEventId)||Number(!!y.f.cookingStation)-Number(!!x.f.cookingStation)||x.f.id.localeCompare(y.f.id));
    const here=SP.nodeForAgent(st,a);if(!here||!anchors.length)return [];
    const L=window.SimLocomotion,dirs=L.FACING_DIRECTIONS,reverse=dirs[(dirs.indexOf(a.facing)+4)%8],turnCost=L.angularCost(a.facing,reverse);
    function candidate({f,evidence},mode,node,distance,travelTime){
      const cost=turnCost+distance*1.8;
      return {id:'observeArea',observationPurpose:'food.currentEquipment',mode,sourceId:f.id,targetTile:{...node},observedTick:st.tick,travelTime,score:0,
        needChainScore:{localBase:0,cost,effect:'equipmentInformation',information:true},why:['目前缺少料理設備視覺資訊','依合法已知地點與實際視野觀察'],
        decisionContributors:[evidence,{kind:'spatial',key:'observationTraversalCost',role:'cost',value:distance},{kind:'locomotion',key:'observationAngularCost',role:'cost',value:turnCost}]};
    }
    const local=candidate(anchors[0],'local',here,0,0),out=[];
    if(E.observationRetryAllowed(st,a,local))out.push(local);
    let best=null;
    for(const anchor of anchors){
      // A failed local scan must not suppress an untried fixed-anchor approach.
      const identity={observationPurpose:'food.currentEquipment',mode:'anchor',sourceId:anchor.f.id,decisionContributors:[anchor.evidence]};
      if(!E.observationRetryAllowed(st,a,identity))continue;
      const nodes=(anchor.f.cookingStation?SP.interactionPositions(st,{kind:'furniture',id:anchor.f.id},a,'default'):SP.supportContactNodes(st,anchor.f.id,a))
        .filter(node=>node.surfaceId==='floor'&&!SP.nodeSame(st,node,here)&&SP.floorNodeFitsMode(st,node,a,'walk'));
      const result=SP.bestCandidateNodeResult(st,a,nodes,{mode:'auto'});
      if(!Number.isFinite(result?.objectiveCost)||!Number.isFinite(result.route?.travelTime))continue;
      const option=candidate(anchor,'anchor',result.node,result.objectiveCost,result.route.travelTime);
      if(!best||option.needChainScore.cost<best.needChainScore.cost)best=option;
    }
    if(best)out.push(best);
    noteFoodDetail('equipment.observationOpportunity',{local:out.some(x=>x.mode==='local'),anchor:!!best});
    return out;
  }
  E.registerObservationPurpose('food.currentEquipment',{options:equipmentObservationOptions,observed:observedCookingEquipment});
  E.equipmentObservationOptions=equipmentObservationOptions;
  E.registerDecisionOptionProvider('food.equipmentObservation',traceFoodProvider('food.equipmentObservation',(st,a,prior)=>initialGroup('food.equipmentObservation',equipmentObservationOptions(st,a,prior),true)),492);

  function foodNeedChain(st,a,options){
    if(a.kind!=='human'){noteFoodDetail('chain.actorIneligible');return null;}
    if(!(a.needs?.hunger>0)){noteFoodDetail('chain.noPositiveHunger');return null;}
    if(options.some(x=>x.id==='eat')){noteFoodDetail('chain.directEatAvailable');return null;}
    const rootMotive=E.baseUtilityForAction(a,'eat');
    if(!(rootMotive>0)){noteFoodDetail('chain.belowHungerStart');return null;}
    const rootId='hunger:satisfyHunger',nodes=[],rootAlternatives=[],stored=[],carried=[],storageInfo=[],equipmentInfo=[];
    const branch=(id,alternatives)=>({id,availability:'unmet',alternatives});
    let downstream;
    for(let candidateRef=0;candidateRef<options.length;candidateRef++){
      const option=options[candidateRef],component=option.needChainScore;
      if(!component||!String(option.decisionProviderId||'').startsWith('food.'))continue;
      const id='food:candidate:'+JSON.stringify([option.decisionProviderId,option.id,component.effect,...(component.effect==='equipmentInformation'?[option.mode]:[]),...(option.inputMode?[option.inputMode]:[]),...['ingredientId','stationId','potId','storageSourceId','sourceId','destinationId','carrierId','storageAssignmentId'].map(k=>option[k]??null)]);
      nodes.push({id,candidateRef,availability:component.information?'information':'supported'});
      const alternative=[id];
      if(E.candidateFeasibilityTracing?.())E.noteCandidateFeasibility('downstreamStart',{candidateRef});
      const equipment=component.effect==='equipmentInformation';
      if(!equipment)downstream??=downstreamCookingEvidenceQuery(st,a);
      const proof=equipment?{availability:'satisfied',evidenceRefs:option.decisionContributors.filter(x=>x.role==='evidence')}:downstream(option,component),proofId=(equipment?'food:observationOpportunity:':'food:downstream:')+id;
      if(E.candidateFeasibilityTracing?.())E.noteCandidateFeasibility('downstreamProof',{candidateRef,nodeId:proofId,availability:proof.availability,evidenceRefs:(proof.evidenceRefs||[]).map(x=>({...x}))});
      nodes.push({id:proofId,...proof});
      // Visit evidence before the candidate so unsupported branches cannot
      // transfer motive and do not spend an edge visiting a rejected leaf.
      alternative.unshift(proofId);
      switch(component.effect){
        case'meal':rootAlternatives.push(alternative);break;
        case'storedIngredient':stored.push(alternative);break;
        case'carriedIngredient':case'cargoInformation':carried.push(alternative);break;
        case'storageInformation':storageInfo.push(alternative);break;
        case'equipmentInformation':equipmentInfo.push(alternative);break;
        default:throw new Error('Unknown Food need-chain effect: '+component.effect);
      }
    }
    if(storageInfo.length){nodes.push(branch('food:storageInformation',storageInfo));stored.push(['food:storageInformation']);}
    if(carried.length){nodes.push(branch('food:carriedIngredient',carried));stored.push(['food:carriedIngredient']);}
    if(stored.length){nodes.push(branch('food:storedIngredient',stored));rootAlternatives.push(['food:storedIngredient']);}
    rootAlternatives.push(...equipmentInfo);
    if(!rootAlternatives.length){noteFoodDetail('chain.noFoodCandidate');return null;}
    nodes.push(branch(rootId,rootAlternatives));
    return {rootId,rootMotive,pressure:a.needs.hunger,nodes};
  }
  E.registerNeedDrivenIntentChainProvider('food.hungerRecovery',foodNeedChain);
  E.containerInspectionTarget=containerInspectionTarget;
  E.PHYSICAL_REPLENISHMENT_VERSION='physical-replenishment-v9';
  E.physicalUnloadingOption=physicalUnloadingOption;
  E.validatePhysicalUnloadingChoice=validatePhysicalUnloadingChoice;
  E.registerDecisionOptionProvider('food.physicalUnloading',traceFoodProvider('food.physicalUnloading',(st,a)=>initialGroup('food.physicalUnloading',physicalUnloadingOption(st,a,{enumerate:true}),true)),490.5);
  E.registerActionLabelResolver('food.physicalUnloading',(st,a)=>a.action?.kind==='transferContainedObjects'&&a.action.autonomous?'卸貨入庫・'+(st.furniture[a.action.destinationId]?.name||a.action.destinationId)+'・'+({toSource:'前往搬運籃',takeSource:'拿起搬運籃',toDestination:'搬往收納處',placeSource:'合法放下搬運籃',inspectHeld:'檢視籃內食材',inspectPlaced:'檢視已放下的籃子',transferHeld:'逐件卸貨',takePlaced:'取出食材',carryChild:'搬運食材',storeChild:'存入收納處'}[a.action.phase]||'準備入庫'):null,491);
  E.physicalReplenishmentOption=physicalReplenishmentOption;
  E.validatePhysicalReplenishmentChoice=validatePhysicalReplenishmentChoice;
  E.registerDecisionOptionProvider('food.physicalReplenishment',traceFoodProvider('food.physicalReplenishment',(st,a,prior)=>initialGroup('food.physicalReplenishment',physicalReplenishmentOption(st,a,prior,{enumerate:true}),true)),491);
  E.EMERGENCY_PREEMPTIBLE?.add('inspectContainer');
  E.registerDecisionOptionProvider('food.cooking',traceFoodProvider('food.cooking',(st,a)=>{
    const exposed=decisionOptionFor(st,a,{enumerate:true});
    if(exposed)noteFoodDetail('pantry.exposedCookingPriority',{pantry:'notEvaluated'});
    return initialGroup('food.cooking',exposed||pantryDecisionOptionFor(st,a,{enumerate:true}));
  }),490);
  E.pantryCookingDecisionOption=pantryDecisionOptionFor;
  E.validatePantryCookingChoice=validatePantryCookingChoice;
  E.validateLoadedCookingChoice=validateLoadedCookingChoice;
  E.stagingIngredientEligible=stagingIngredientEligible;
  E.registerActionLabelResolver('food.cooking',(st,a)=>a.action?.kind==='cookMeal'?'料理・'+(a.action.phase==='cooking'?'持續加熱中':a.action.phase==='toLoadedPot'?'前往確認鍋內食材':a.action.phase==='toPot'?'將食材放入鍋具':a.action.phase==='toStorage'?'前往收納處檢視食材':a.action.phase==='stageIngredient'?'搬運食材至指定檯面':a.action.phase==='prepareWorkspace'?'確認／清理備料檯面':a.action.phase==='returnForIngredient'?'返回收納處拿取食材':'準備料理'):null,490);
  E.EMERGENCY_PREEMPTIBLE?.add('cookMeal');
  E.COOKING_VERSION=C.VERSION;
  E.COOKING_PREPARATION_VERSION='cooking-preparation-v3-known-fixed-preparation';
  E.cookingDecisionOption=decisionOptionFor;
})();
