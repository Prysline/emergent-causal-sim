(() => {
  const V=window.SimValidator,I=window.SimIngredient;
  if(!V?.registerValidationLayer||I?.VERSION!=='food-ingredient-v1')throw new Error('Ingredient runtime validation requires registry and Ingredient v1.');
  function validateLayer(st,base){
    const issues=[...base.issues];
    for(const [id,object] of Object.entries(st?.objects||{})){
      if(I.hasIngredient(object)&&!I.validIngredient(object)){
        issues.push({code:'food_ingredient_invalid',message:'Ingredient requires canonical positive gram-precise Object mass, stable type and effective density, without duplicate Resource or Meal inventory.',objectId:id});
      }
      // Optional provenance: authored material has none; a recorded cause must be
      // a retained actual event about this same Object.
      const causeId=object?.materialCauseEventId;
      if(causeId!==undefined){
        const data=st.causes?.[causeId]?.data;
        if(!I.hasIngredient(object)||!data||!(data.objectId===id||data.ingredientId===id||data.ingredientIds?.includes(id)))
          issues.push({code:'food_ingredient_cause_invalid',message:'Ingredient material cause must reference its own retained World Event.',objectId:id});
      }
    }
    for(const agent of Object.values(st?.agents||{})){
      const action=agent.action;if(action?.kind!=='cookMeal')continue;
      const heating=['toCookingContact','cooking'].includes(action.phase),input=st.causes?.[action.inputEventId]?.data;
      if(!window.SimFoodCooking.INPUT_MODES.includes(action.inputMode)||(heating!==!!action.inputEventId)||
        (heating&&(input?.phase!==action.inputMode||input.actor!==agent.id||input.attemptStartedTick!==action.started||input.ingredientId!==action.ingredientId||input.potId!==action.potId)))
        issues.push({code:'food_cooking_input_invalid',message:'Cooking must cite the input event of its own attempt before heating.',agentId:agent.id});
    }
    return {...base,issues,issueCount:issues.length,ok:issues.length===0};
  }
  V.registerValidationLayer('food.ingredient',validateLayer,276);
})();
