(() => {
  const SP=window.SimSpatial,I=window.SimIngredient;if(!SP)return;
  const T=window.SimCharacterTraits;if(!T?.validateTraits)throw new Error('Validator requires Character Traits contract.');

  function validateBaseState(st){
    const issues=[],add=(code,message,data={})=>issues.push({code,message,...data}),byTile=new Map(),bySlot=new Map(),heldByObject=new Map();
    if(!st)return {tick:null,issueCount:1,issues:[{code:'state_missing',message:'沒有可驗證的 simulation state。'}],crowdingTiles:[],ok:false};
    if(st.zones)add('legacy_zones_present','v11 state 不應再含有舊 zones。');
    if(st.surfaces)add('legacy_surfaces_present','v11 state 不應再含有舊 zone surfaces。');
    if(st.interactionModel)add('legacy_interaction_model','Interaction Geometry 已是 core contract，不應另存 interactionModel 版本欄位。');
    if(Object.prototype.hasOwnProperty.call(st.supply||{},'workerId'))add('duplicate_supply_owner','supply.workerId 是重複 truth；補給者應由 Agent.action 推導。');
    if(st.debug?.validation)add('validator_state_mutation','Validator 結果不應寫回 simulation state。');

    for(const [id,t] of Object.entries(st.map?.tiles||{})){
      if(t.terrain==='floor'&&!t.roomId)add('room_missing',`Floor Tile ${id} 沒有由拓撲推導出的 roomId。`,{position:id});
      if(!['floor','doorway'].includes(t.terrain)&&t.walkable)add('non_open_base_walkable',`${id} 的 terrain=${t.terrain} 卻把 base walkable 標成 true。`,{position:id});
      if(Object.prototype.hasOwnProperty.call(t,'staticBlockedBy'))add('cached_blocker_present',`${id} 仍保存 staticBlockedBy；阻擋應由目前實體推導。`,{position:id});
    }

    for(const c of Object.values(st.objects||{})){
      if(SP.hasRole(c,'logisticsContainer')){
        if(!c.portable)add('logistics_container_not_portable',`${c.name}是 logisticsContainer 卻不可攜帶。`,{containerId:c.id});
        if(!Number.isFinite(c.capacity)||c.capacity<=0)add('logistics_container_capacity_invalid',`${c.name}沒有合法容量。`,{containerId:c.id});
      }
    }

    for(const [id,source] of Object.entries(st.offMapIngredientSources||{})){
      if(!source||source.id!==id||st.exits?.[source.exitId]?.kind!=='offMap'
        ||!Object.prototype.hasOwnProperty.call(I?.TYPES||{},source.ingredientTypeId)
        ||!Number.isSafeInteger(source.availableUnits)||source.availableUnits<0
        ||!Number.isSafeInteger(source.workTicksPerUnit)||source.workTicksPerUnit<1
        ||(source.dailyRestockUnits!==undefined&&(!Number.isSafeInteger(source.dailyRestockUnits)||source.dailyRestockUnits<1))
        ||!Number.isSafeInteger(source.nextSerial)||source.nextSerial<1)
        add('offmap_ingredient_source_invalid','場景外食材來源缺少合法身份、出口、存量或 serial。',{sourceId:id});
    }
    for(const a of Object.values(st.agents||{})){
      if(a.containerObservations!==undefined||a.knownOffMapIngredientSourceIds!==undefined||a.offMapIngredientExperiences!==undefined){
        const records=a.containerObservations,known=a.knownOffMapIngredientSourceIds,experiences=a.offMapIngredientExperiences;
        const validTick=t=>Number.isSafeInteger(t)&&t>=0&&t<=st.tick;
        const unique=(xs,key)=>new Set(xs.map(x=>x?.[key])).size===xs.length;
        if(!Array.isArray(records)||!unique(records,'containerId')||records.some(x=>!x||typeof x.containerId!=='string'||!['object','furniture'].includes(x.containerKind)
          ||(x.observedTick!==null&&(!validTick(x.observedTick)||st.causes?.[x.sourceEventId]?.tick!==x.observedTick||st.causes?.[x.sourceEventId]?.data?.actor!==a.id||st.causes?.[x.sourceEventId]?.data?.sourceId!==x.containerId||st.causes?.[x.sourceEventId]?.data?.action!=='inspectContainer'))||(x.observedTick===null&&x.sourceEventId!==null)||(x.lastChangedTick!==undefined&&!validTick(x.lastChangedTick))||!Array.isArray(x.items)||!unique(x.items,'objectId')
          ||x.items.some(item=>!item||typeof item.objectId!=='string'||!validTick(item.observedTick)||typeof item.meal!=='boolean'
            ||(item.ingredientTypeId!==null&&!Object.prototype.hasOwnProperty.call(I?.TYPES||{},item.ingredientTypeId))
            ||!Number.isFinite(item.volumeCubicMeters)||item.volumeCubicMeters<=0)))
          add('container_knowledge_invalid','Container observation 必須保存合法歷史證據。',{agentId:a.id});
        if(!Array.isArray(known)||new Set(known).size!==known.length||known.some(id=>!Object.prototype.hasOwnProperty.call(st.offMapIngredientSources||{},id))||(known.length&&a.kind!=='human'))
          add('offmap_source_knowledge_invalid','來源知識必須引用合法已知來源。',{agentId:a.id});
        if(!Array.isArray(experiences)||!unique(experiences,'sourceId')||experiences.some(x=>!x||!Array.isArray(known)||!known.includes(x.sourceId)||!validTick(x.observedTick)||!['acquired','exhausted'].includes(x.status)
          ||st.causes?.[x.sourceEventId]?.tick!==x.observedTick||st.causes?.[x.sourceEventId]?.data?.actor!==a.id||st.causes?.[x.sourceEventId]?.data?.sourceId!==x.sourceId||st.causes?.[x.sourceEventId]?.data?.action!==(x.status==='acquired'?'physicalIngredientAcquired':'physicalIngredientSourceExhausted')))
          add('offmap_source_experience_invalid','來源經驗必須有本人的實際證據。',{agentId:a.id});
      }
      const carryRelation=window.SimAgentCarry?.relationForCarried?.(st,a)||null;
      for(const legacy of ['location','plan','seatSlot','seatedOn','__slotTarget','__eatAfterSeat','__restAfterSlot','carrying'])if(Object.prototype.hasOwnProperty.call(a,legacy))add('legacy_agent_state',`${a.name}仍含舊欄位 ${legacy}。`,{agentId:a.id,field:legacy});
      if(!Number.isFinite(a.needs?.sleepNeed)||a.needs.sleepNeed<0||a.needs.sleepNeed>100)add('sleep_need_invalid',`${a.name}的 sleepNeed 必須是 0–100 的有限數值。`,{agentId:a.id,value:a.needs?.sleepNeed});
      for(const problem of T.validateTraits(a.traits,{path:'agents.'+a.id+'.traits'}).errors)add(problem.code,problem.message,{agentId:a.id,path:problem.path});
      if(!a.offMap){
        if(carryRelation){if(a.position)add('carried_agent_persisted_position',`${a.name}被抱持時不應保留 ordinary position truth。`,{agentId:a.id,carrierId:carryRelation.carrierId});}
        else if(!a.position)add('agent_position_missing',`${a.name}沒有 Tile 座標。`,{agentId:a.id});
        else if(!SP.walkable(st,a.position))add('agent_on_blocked_tile',`${a.name}位於不可通行 Tile ${SP.key(a.position)}。`,{agentId:a.id,position:SP.key(a.position),blocker:SP.blockerAt(st,a.position)});
        else{const list=byTile.get(SP.key(a.position))||[];list.push(a.id);byTile.set(SP.key(a.position),list);}
      }
      if(!a.posture||!['standing','sitting','lying','kneeling','prone','carried'].includes(a.posture.kind))add('invalid_posture',`${a.name}的 posture 無效。`,{agentId:a.id});
      if(a.posture?.kind==='carried'&&!carryRelation)add('carried_posture_without_relation',`${a.name}標記 carried posture，卻沒有 canonical Agent carry relation。`,{agentId:a.id});
      if(carryRelation&&a.posture?.kind!=='carried')add('carry_relation_posture_mismatch',`${a.name}有 Agent carry relation，posture 卻不是 carried。`,{agentId:a.id,carrierId:carryRelation.carrierId});
      const usesSlot=!!a.posture?.slotId;
      if(usesSlot){
        const slot=SP.getSlot(st,a.posture.slotId);
        if(!slot)add('posture_slot_missing',`${a.name}使用不存在的 slot ${a.posture.slotId}。`,{agentId:a.id,slotId:a.posture.slotId});
        else{
          if(!SP.same(a.position,slot.position))add('posture_position_mismatch',`${a.name}標記使用 ${slot.id}，但位置是 ${SP.key(a.position)}。`,{agentId:a.id,slotId:slot.id});
          if(a.posture.furnitureId!==slot.furnitureId)add('posture_furniture_mismatch',`${a.name}的 posture furniture 與 slot 不一致。`,{agentId:a.id,slotId:slot.id});
          if(!SP.slotAllows(slot,a))add('posture_slot_kind_mismatch',`${a.name}不能使用 ${slot.id}。`,{agentId:a.id,slotId:slot.id});
          if(a.posture.kind==='lying'&&!slot.canRest&&!slot.canSleep)add('lying_slot_unusable',`${a.name}躺在不能休息或睡眠的 slot ${slot.id}。`,{agentId:a.id,slotId:slot.id});
          const list=bySlot.get(slot.id)||[];list.push(a.id);bySlot.set(slot.id,list);
        }
      }else if(a.posture?.kind==='sitting')add('sitting_without_slot',`${a.name}標記 sitting 卻沒有 slot。`,{agentId:a.id});
      if(a.action?.kind==='sleep'&&a.action.phase==='sleeping'&&!carryRelation){
        const slot=usesSlot?SP.getSlot(st,a.posture.slotId):null;
        if(a.posture?.kind!=='lying'||!slot?.canSleep)add('sleep_posture_invalid',`${a.name}正在 sleeping，但沒有躺在可睡眠 slot。`,{agentId:a.id,slotId:a.posture?.slotId||null});
      }
      if(a.held){
        if(!st.objects[a.held])add('held_missing_object',`${a.name}持有不存在的物件 ${a.held}。`,{agentId:a.id,objectId:a.held});
        const owners=heldByObject.get(a.held)||[];owners.push(a.id);heldByObject.set(a.held,owners);
        const effective=SP.objectPosition(st,a.held);if(effective&&!a.offMap&&!SP.same(effective,a.position))add('held_position_mismatch',`${a.name}持有的 ${a.held} 有效位置與角色不一致。`,{agentId:a.id,objectId:a.held});
      }
      if(a.action&&(!a.action.kind||!a.action.phase))add('invalid_action',`${a.name}的 action 缺少 kind / phase。`,{agentId:a.id});
      if(a.action?.kind==='transferContainedObjects'&&a.action.autonomous){
        const p=a.action,assignment=(st.objectStorageAssignments||[]).find(x=>x.id===p.storageAssignmentId);
        if(a.offMap||a.kind!=='human'||p.objectClass!=='ingredient'||assignment?.objectClass!==p.objectClass
          ||assignment?.target?.id!==p.destinationId||assignment?.target?.kind!=='furniture'
          ||!a.knownObjectStorageAssignmentIds?.includes(p.storageAssignmentId))
          add('autonomous_unloading_assignment_invalid','自主入庫必須引用本人的合法類別收納指定。',{agentId:a.id});
        if(['toDestination','placeSource','inspectHeld','transferHeld'].includes(p.phase)&&a.held!==p.sourceId)
          add('autonomous_unloading_carrier_invalid','自主卸貨階段必須持有原搬運容器。',{agentId:a.id});
        if(['carryChild','storeChild'].includes(p.phase)&&(!p.itemId||a.held!==p.itemId))
          add('autonomous_unloading_child_invalid','逐件卸貨階段必須持有實際取出的物件。',{agentId:a.id});
      }
      if(a.action?.kind==='externalSupply'||(a.action?.kind==='restockContainer'&&a.action.strategy==='logisticsContainer')){
        const carrier=a.action.carrierId&&st.objects[a.action.carrierId];
        if(!carrier||(a.action.kind==='externalSupply'&&a.action.mode==='physicalIngredient'
          ? carrier.portable!==true||carrier.resourceContainer===true||carrier.objectContainment!==true
          : !SP.hasRole(carrier,'logisticsContainer')))add('logistics_action_carrier_invalid',`${a.name}的物流行動沒有合法 logisticsContainer。`,{agentId:a.id,carrierId:a.action.carrierId||null});
        const physical=a.action.kind==='externalSupply'&&a.action.mode==='physicalIngredient';
        if(physical){
          const source=st.offMapIngredientSources?.[a.action.sourceId];
          if(!source||source.exitId!==a.action.exitId)add('physical_supply_source_invalid','外出實體食材行動沒有合法供應來源。',{agentId:a.id});
          if(a.offMap!==['work','return'].includes(a.action.phase))add('physical_supply_offmap_phase_invalid','場景外角色與取得階段不一致。',{agentId:a.id});
          if(!Array.isArray(a.action.acquiredIds)||new Set(a.action.acquiredIds).size!==a.action.acquiredIds.length
            ||a.action.acquiredIds.some(id=>!I?.validIngredient?.(st.objects[id])||st.objects[id].containedBy!==a.action.carrierId))
            add('physical_supply_cargo_invalid','已取得的食材必須是籃子中的獨立合法 Object。',{agentId:a.id});
        }
        const mustHold=['toExit','exit','work','return','toSource','loadCarrier','toDestination','deposit'].includes(a.action.phase);
        if(mustHold&&carrier&&a.held!==carrier.id)add('logistics_action_not_holding_carrier',`${a.name}進入 ${a.action.phase} 階段卻沒有持有物流容器。`,{agentId:a.id,carrierId:carrier.id,phase:a.action.phase});
      }
    }

    for(const [slot,ids] of bySlot)if(ids.length>1)add('slot_double_occupied',`${slot} 同時被 ${ids.join('、')} 使用。`,{slotId:slot,agentIds:ids});
    for(const [objectId,ids] of heldByObject)if(ids.length>1)add('object_double_held',`${objectId} 同時被 ${ids.join('、')} 持有。`,{objectId,agentIds:ids});
    for(const [rkey,aid] of Object.entries(st.reservations||{})){
      const a=st.agents[aid];if(!a)add('reservation_owner_missing',`${rkey} 的 reservation 指向不存在的 Agent ${aid}。`,{reservation:rkey});
      if(rkey.startsWith('slot:')){const sid=rkey.slice(5);if(!SP.getSlot(st,sid))add('reservation_slot_missing',`${rkey} 指向不存在的 slot。`,{slotId:sid});}
      if(rkey.startsWith('object:')){const oid=rkey.slice(7);if(!st.objects[oid]&&!st.sources[oid])add('reservation_object_missing',`${rkey} 指向不存在的物件。`,{objectId:oid});}
    }

    const supplyActors=Object.values(st.agents||{}).filter(a=>a.action?.kind==='externalSupply'&&a.action.mode===undefined);
    if(supplyActors.length>1)add('multiple_supply_workers','同時存在多名外出補給者。',{agentIds:supplyActors.map(a=>a.id)});
    const crowdingTiles=[];for(const [position,ids] of byTile)if(ids.length>1)crowdingTiles.push({position,agentIds:[...ids],count:ids.length});
    return {tick:st.tick,issueCount:issues.length,issues,crowdingTiles,ok:issues.length===0};
  }

  const validationLayers=new Map();
  let finalizedExpectedIds=null;

  function sortedValidationLayers(){return [...validationLayers.values()].sort((a,b)=>a.order-b.order||a.id.localeCompare(b.id));}
  function registerValidationLayer(id,handler,order){
    if(finalizedExpectedIds)throw new Error(`Validator registry is finalized; cannot register ${id}.`);
    if(typeof id!=='string'||!id)throw new Error('Validator layer id must be a non-empty string.');
    if(typeof handler!=='function')throw new Error(`Validator layer ${id} must provide a handler.`);
    if(!Number.isFinite(order))throw new Error(`Validator layer ${id} must provide a finite order.`);
    if(validationLayers.has(id))throw new Error(`Duplicate validator layer id: ${id}`);
    const orderOwner=sortedValidationLayers().find(layer=>layer.order===order);
    if(orderOwner)throw new Error(`Duplicate validator layer order ${order}: ${orderOwner.id} / ${id}`);
    validationLayers.set(id,{id,handler,order});
  }
  function listValidationLayers(){return sortedValidationLayers().map(({id,order})=>({id,order}));}
  function assertValidationLayers(expectedIds){
    if(!Array.isArray(expectedIds)||!expectedIds.length)throw new Error('Expected validator layer manifest must be a non-empty array.');
    const expected=[...expectedIds],expectedSet=new Set(expected);
    if(expectedSet.size!==expected.length)throw new Error('Expected validator layer manifest contains duplicate ids.');
    const actual=listValidationLayers().map(layer=>layer.id),actualSet=new Set(actual);
    const missing=expected.filter(id=>!actualSet.has(id)),unexpected=actual.filter(id=>!expectedSet.has(id));
    if(missing.length||unexpected.length)throw new Error(`Validator layer manifest mismatch; missing=[${missing.join(', ')}], unexpected=[${unexpected.join(', ')}].`);
    return actual;
  }
  function finalizeValidationLayers(expectedIds){
    if(finalizedExpectedIds)throw new Error('Validator registry is already finalized.');
    assertValidationLayers(expectedIds);
    finalizedExpectedIds=Object.freeze([...expectedIds]);
    return listValidationLayers();
  }
  function validateState(st){
    let result=validateBaseState(st);
    for(const layer of sortedValidationLayers()){
      const next=layer.handler(st,result);
      if(!next||!Array.isArray(next.issues))throw new Error(`Validator layer ${layer.id} returned an invalid validation result.`);
      result=next;
    }
    return result;
  }

  window.SimValidator={validateState,validateBaseState,registerValidationLayer,listValidationLayers,assertValidationLayers,finalizeValidationLayers,isValidationRegistryFinalized:()=>!!finalizedExpectedIds};
})();