(() => {
  // One deliberately bounded recipe; no generic recipe engine or second Food inventory.
  const I=window.SimIngredient,F=window.SimFood,O=window.SimObjectHandling,SP=window.SimSpatial,K=window.SimFoodCookwareEligibility;
  if(I?.VERSION!=='food-ingredient-v1'||F?.VERSION!=='food-v4-contained-meal'||!O?.objectStorageStatus||!SP?.objectPosition||K?.VERSION!=='food-cookware-eligibility-v1')throw new Error('Cooking requires Ingredient v1 and the canonical Meal F0 contract.');
  const VERSION='food-cooking-v5-input-event',RECIPE_ID='ingredient-A-equimass',REQUIRED_TICKS=4;
  const INPUT_MODES=Object.freeze(['loadPot','confirmLoadedInput']);
  function onStationFootprint(station,position){
    return !!position&&station?.footprint?.some(p=>p.x===position.x&&p.y===position.y&&(p.z||0)===(position.z||0));
  }
  function potsOnStation(st,stationId){
    return Object.values(st?.objects||{}).filter(item=>K.cookingEligible(item)
      &&item.portable===true&&item.objectContainment===true&&item.supportId===stationId
      &&!item.containedBy&&!!item.position&&!Object.values(st.agents||{}).some(agent=>agent.held===item.id))
      .sort((a,b)=>a.id.localeCompare(b.id));
  }
  // A whole Ingredient is either exposed on a real supporting Furniture surface,
  // carried by this Action's actor, or physically inside the pinned pot. No cargo mirror.
  function contextForPot(st,ingredient,station,pot,actorId){
    if(!onStationFootprint(station,pot.position))return null;
    const storage=O.objectStorageStatus(st,pot);
    if(!storage.withinCapacity)return null;
    const holder=SP.holderOf(st,ingredient.id),inPot=ingredient.containedBy===pot.id;
    const source=ingredient.supportId&&st?.furniture?.[ingredient.supportId];
    const exposed=!holder&&!ingredient.containedBy&&source?.supportsObjects===true
      &&onStationFootprint(source,ingredient.position);
    const carried=holder?.id===actorId&&!!actorId&&!ingredient.containedBy&&!ingredient.supportId;
    if(!exposed&&!carried&&!inPot)return null;
    if(inPot){
      if(holder||storage.count!==1||storage.items[0].id!==ingredient.id)return null;
    }else{
      if(storage.count!==0||!O.objectStorageLegality(st,pot.id,ingredient.id))return null;
    }
    return {ingredient,station,pot,location:inPot?'loaded':carried?'carried':'exposed',
      sourceId:exposed?source.id:null,inputMassGrams:I.massGrams(ingredient)};
  }
  // Explicit potId prevents silently switching to a second physical container.
  function acceptsIngredientType(typeId){return typeId==='A';}
  // Intrinsic capability only, independent of current or future hidden cargo.
  // Callers must separately establish observation, occupancy and approach.
  function cookwareAcceptsInputVolume(station,pot,typeId,volume){
    if(!acceptsIngredientType(typeId)||!Number.isFinite(volume)||volume<=0||
      station?.cookingStation!==true||station.supportsObjects!==true||
      pot?.supportId!==station.id||!K.cookingEligible(pot)||!F.isExposedCookingMealContainer(pot)||
      !onStationFootprint(station,pot.position))return false;
    const capacity=window.SimObjectStorageVolume.storageOf(pot).capacityCubicMeters;
    return volume<=capacity+Math.max(1e-12,capacity*1e-9);
  }
  function eligible(st,ingredientId,stationId,{actorId=null,potId=null}={}){
    const ingredient=st?.objects?.[ingredientId],station=st?.furniture?.[stationId];
    if(!ingredient||!station||station.cookingStation!==true||station.supportsObjects!==true)return null;
    if(!I.validIngredient(ingredient)||!acceptsIngredientType(ingredient.ingredient.typeId))return null;
    for(const pot of potsOnStation(st,stationId)){
      if(potId!==null&&pot.id!==potId)continue;
      const context=contextForPot(st,ingredient,station,pot,actorId);
      if(context)return context;
    }
    return null;
  }
  function complete(st,agent,action,emitEvent){
    if(!st||!agent||action?.kind!=='cookMeal'||action.phase!=='cooking'||action.progressTicks!==REQUIRED_TICKS||typeof emitEvent!=='function')return {completed:false,reason:'invalid-context'};
    if(agent.action!==action||st.reservations?.['object:'+action.ingredientId]!==agent.id||st.reservations?.['object:'+action.potId]!==agent.id||st.reservations?.['furniture:'+action.stationId]!==agent.id||!window.SimSpatial?.isAtInteraction?.(st,agent,{kind:'furniture',id:action.stationId},'default'))return {completed:false,reason:'execution-not-authorized'};
    const context=eligible(st,action.ingredientId,action.stationId,{actorId:agent.id,potId:action.potId});
    if(!context||context.location!=='loaded')return {completed:false,reason:'ingredient-not-in-pot'};
    // The input event must come from this very attempt and its own input mode:
    // either the actor's actual loading or the actor's contact confirmation.
    const input=st.causes?.[action.inputEventId]?.data;
    if(!input||!INPUT_MODES.includes(action.inputMode)||input.action!=='cookMeal'||input.phase!==action.inputMode
      ||input.actor!==agent.id||!Number.isInteger(action.started)||input.attemptStartedTick!==action.started
      ||st.objects?.[action.ingredientId]?.materialCauseEventId!==action.inputEventId
      ||input.ingredientId!==action.ingredientId||input.potId!==action.potId||input.stationId!==action.stationId)return {completed:false,reason:'missing-input-provenance'};
    if(action.potId!==context.pot.id)return {completed:false,reason:'pot-changed'};
    const {ingredient,station,pot,inputMassGrams}=context;
    const mealId='cooked:'+ingredient.id+':'+st.tick;
    if(st.objects[mealId])return {completed:false,reason:'meal-id-conflict'};
    const mealMassGrams=inputMassGrams,processOutflowMassGrams=0;
    if(inputMassGrams!==mealMassGrams+processOutflowMassGrams)throw new Error('Cooking material balance violated.');
    const meal={
      id:mealId,name:'料理餐點',icon:'🍲',portable:false,canEatFrom:true,
      containedBy:pot.id,
      interactions:{eatFrom:{mode:'supportReach'}},
      meal:{edibleMassGrams:mealMassGrams,standardServingMassGrams:Math.min(F.STANDARD_SERVING_MASS_GRAMS,mealMassGrams),densityKgPerM3:ingredient.ingredient.densityKgPerM3}
    };
    F.assertMeal(meal);
    if(!F.isCookingMealContainer(pot))return {completed:false,reason:'invalid-meal-container'};
    // Replace the loaded input in a pure view before committing the output.
    const projected={...st,objects:{...st.objects,[mealId]:meal}};
    delete projected.objects[ingredient.id];
    if(!O.objectStorageStatus(projected,pot.id).withinCapacity)return {completed:false,reason:'output-over-capacity'};
    // The sole material mutation happens after all executable preconditions pass.
    delete st.objects[ingredient.id];
    st.objects[mealId]=meal;
    const eventId=emitEvent(agent.name+'將完整食材料理成餐點。','good',[action.inputEventId],{
      actor:agent.id,action:'cookMeal',phase:'complete',recipeId:RECIPE_ID,
      stationId:station.id,potId:pot.id,ingredientId:ingredient.id,mealId,
      ingredientTypeId:ingredient.ingredient.typeId,inputMassGrams,mealMassGrams,
      processOutflowMassGrams,unit:'g',position:station.displayAt,
      entities:['object:'+ingredient.id,'object:'+mealId,'object:'+pot.id,'furniture:'+station.id]
    });
    meal.producedByEventId=eventId;
    return {completed:true,mealId,ingredientId:ingredient.id,eventId,inputMassGrams,mealMassGrams,processOutflowMassGrams};
  }
  window.SimFoodCooking=Object.freeze({VERSION,RECIPE_ID,REQUIRED_TICKS,INPUT_MODES,potsOnStation,acceptsIngredientType,cookwareAcceptsInputVolume,eligible,complete});
})();
