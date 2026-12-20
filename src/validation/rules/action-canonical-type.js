(() => {
  const V=window.SimValidator,E=window.SimEngine;if(!V||!E?.actionKind)return;

  const validPlacement=x=>(x.supportId===null||typeof x.supportId==='string')&&(x.targetPosition===null||['x','y','z'].every(k=>Number.isFinite(x.targetPosition?.[k])));
  const validFailure=x=>x?.mode==='container'
    ?x.purpose===E.CONTAINER_INSPECTION_PURPOSE&&typeof x.sourceId==='string'&&!!x.sourceId&&typeof x.atContact==='boolean'&&validPlacement(x)
    :typeof x?.purpose==='string'&&E.hasObservationPurpose(x.purpose)&&['local','anchor'].includes(x.mode)&&(x.mode==='local'?x.sourceId===null:typeof x.sourceId==='string'&&!!x.sourceId);
  function validateLayer(st,base){
    const issues=[...base.issues],add=(code,message,data={})=>issues.push({code,message,...data});
    if(Object.prototype.hasOwnProperty.call(st,'observationFailures'))add('world_observation_failures','Observation retry state must be Agent-private.');
    for(const a of Object.values(st?.agents||{})){
      const failures=a.observationFailures;
      if(failures!==undefined&&(!Array.isArray(failures)||failures.length>32||new Set(failures.map(x=>JSON.stringify([x?.purpose,x?.mode,x?.sourceId]))).size!==failures.length||failures.some(x=>!validFailure(x)||!Number.isInteger(x.endedTick)||x.endedTick<0||x.endedTick>st.tick)))add('observation_retry_invalid',a.name+' 的觀測重試紀錄不合法。',{agentId:a.id});
      const action=a.action;if(!action)continue;
      if(action.kind==='observeArea'&&(!['approach','observe'].includes(action.phase)||!['local','anchor'].includes(action.mode)||!E.hasObservationPurpose(action.observationPurpose)||!action.sourceId||!action.targetTile||!Number.isInteger(action.deadline)||action.deadline<=action.started||!Number.isInteger(action.wait)||action.wait<0||action.wait>=6))add('observation_action_invalid',a.name+' 的觀測行動不合法。',{agentId:a.id});
      if(action.kind==='inspectContainer'&&(action.phase!=='approach'||!action.sourceId||!validPlacement(action)||!Number.isInteger(action.deadline)||action.deadline<=action.started||!Number.isInteger(action.wait)||action.wait<0||action.wait>=6))add('container_inspection_action_invalid',a.name+' 的容器檢視行動不合法。',{agentId:a.id});
      if(!action.kind)add('action_kind_missing',`${a.name} 的 action 缺少 canonical kind。`,{agentId:a.id});
      if(Object.prototype.hasOwnProperty.call(action,'intent'))add('legacy_action_intent_present',`${a.name} 的 action 仍含有已廢除的 intent 欄位；Action type 只能使用 kind。`,{agentId:a.id});
    }
    return {...base,issueCount:issues.length,issues,ok:issues.length===0};
  }

  V.registerValidationLayer('action.canonical-type',validateLayer,300);
})();
