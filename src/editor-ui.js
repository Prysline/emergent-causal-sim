(() => {
  const A=window.SimWorldAuthoring;
  const C=window.SimEmbodimentCapabilities;
  const I=window.SimWorldInitializer;
  const M=window.SimEditorAuthoringMutations;
  const P=window.SimEditorPreviewBridge;
  if(!A?.DEFAULT_WORLD_AUTHORING||!A?.validateAuthoring||!A?.serializeAuthoring||!C?.postureLabel||!I?.analyzeRuntimeCompatibility||!M?.setCellTerrain||!M?.setBoundary||!M?.setDoorState||!M?.setCellMaterial||!M?.moveFurniture||!M?.rotateFurniture||!M?.moveObject||!P?.storePreview){
    throw new Error('World authoring helpers, embodiment capabilities, compatibility initializer, preview bridge, and editor mutation owner must load before editor-ui.js.');
  }

  const $=id=>document.getElementById(id);
  $('authoringVersion').textContent=A.VERSION;
  const cloneUi=value=>value==null?value:JSON.parse(JSON.stringify(value));
  const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const terrainLabel=value=>({floor:'地板',void:'空白'}[value]||value||'空白');
  const materialDisplay=value=>{const labels={wood:'木材',stone:'石材'};return value?(labels[value]?`${labels[value]}（${value}）`:String(value)):'未設定';};
  const mutationIssueText=issue=>({
    cell_terrain_target_invalid:'格子編輯需要有效的座標。',
    cell_terrain_layer_missing:'找不到目標 Z 層。',
    cell_terrain_value_invalid:'目前格子 terrain 只支援 floor；牆與開口請編輯邊界。',
    boundary_target_invalid:'邊界編輯需要有效的 Z 層與 boundary ID。',
    boundary_layer_missing:'找不到邊界所在的 Z 層。',
    boundary_kind_invalid:'邊界類型必須是牆、開口或清除。',
    door_missing:'找不到指定的門。',
    door_state_invalid:'門狀態必須是 open 或 closed。',
    cell_material_target_invalid:'材質編輯需要有效的格子座標。',
    cell_material_cell_missing:'只能編輯已建立格子的材質。',
    cell_material_value_invalid:'材質識別字必須是文字或空值。',
    furniture_missing:'找不到指定的家具。',
    furniture_move_target_invalid:'家具的新位置無效。',
    furniture_orientation_invalid:'家具方向必須是 north / east / south / west。',
    object_missing:'找不到指定的物件。',
    object_move_target_invalid:'物件的新位置無效。',
    support_choice_invalid:'承載關係選擇無效。',
    support_choice_required:'此位置有不只一種放法，請選擇要放在哪裡。',
    furniture_create_target_invalid:'新家具的位置無效。',
    furniture_duplicate_target_invalid:'家具副本的位置無效。',
    resident_missing:'找不到指定的居民。',
    resident_move_target_invalid:'居民的新位置無效。',
    resident_free_posture_unsupported:'此居民無法以所選姿勢自由放置。',
    resident_posture_invalid:'居民姿勢無效。',
    resident_slot_missing_or_ambiguous:'找不到唯一的目標家具位置。',
    resident_slot_kind_mismatch:'此家具位置不適用於這類居民。',
    resident_slot_posture_unsupported:'此居民無法在該家具位置使用所選姿勢。'
  }[issue?.code]||issue?.message||'操作被拒絕。');
  const authoringIssueText=issue=>{
    const code=issue?.code||'';
    if(code==='authoring_schema_unsupported')return '建構資料版本不受目前編輯器支援。';
    if(code==='authoring_furniture_catalog_unsupported')return '家具目錄版本不受目前編輯器支援。';
    if(code.includes('width')||code.includes('height'))return '地圖尺寸必須是正整數。';
    if(code.includes('layer'))return 'Z 層資料無效、重複或缺失。';
    if(code.includes('cell'))return '格子資料無效、超出地圖範圍或包含舊版牆／開口 terrain。';
    if(code.includes('boundary'))return '牆／開口邊界資料無效、超出格線範圍或引用不一致。';
    if(code.includes('door'))return '門資料或其開口邊界參照無效。';
    if(code.includes('exit'))return '世界出口資料、邊界參照或內側接入位置無效。';
    if(code.includes('position'))return '位置資料無效、超出地圖範圍或指向不存在的 Z 層。';
    if(code.includes('furniture'))return '家具資料、定義參照或實例欄位不符合目前建構資料契約。';
    if(code.includes('slot'))return '家具位置識別或參照不唯一／不存在。';
    if(code.includes('container'))return '容器資料或識別不符合目前建構資料契約。';
    if(code.includes('source'))return '資源源頭資料或識別不符合目前建構資料契約。';
    if(code.includes('support'))return '物件承載參照不存在或位置不一致。';
    if(code.includes('resident'))return '居民資料或識別不符合目前建構資料契約。';
    if(code.includes('anchor')||code.includes('posture'))return '居民的家具位置綁定或姿勢參照無效。';
    return '建構資料驗證失敗；請依錯誤代碼與路徑檢查。';
  };
  const previewIssueText=issue=>`目前模擬器無法接受這份建構資料（${issue?.code||'runtime_authoring_incompatible'}）。`;
  let authored=A.canonicalizeAuthoring(A.cloneAuthoring(A.DEFAULT_WORLD_AUTHORING));
  let baselineFingerprint=A.semanticFingerprint(authored);
  let currentZ=authored.map.layers.some(layer=>layer.z===0)?0:authored.map.layers[0].z;
  let selectedTool='select';
  let selectedFurnitureId=Object.keys(authored.furniture||{})[0]||null;
  let selection=null;
  let pendingOperation=null;
  let operationIssues=[];
  let lastOperationMeta=null;
  let transientMessage='';
  let previewIssues=[];
  let previewIssuesFingerprint=null;
  let allowPreviewNavigation=false;
  const DRAG_THRESHOLD_PX=6;
  let dragState=null;
  let suppressMapClick=false;

  function layers(){return [...(authored.map.layers||[])].sort((a,b)=>a.z-b.z);}
  function layerAt(z){return (authored.map.layers||[]).find(layer=>layer.z===z)||null;}
  function fingerprint(){return A.semanticFingerprint(authored);}
  function isDirty(){return fingerprint()!==baselineFingerprint;}
  function report(){return A.validateAuthoring(authored);}
  function derivedTopology(z=currentZ){return A.deriveHorizontalTopology(authored,{z});}
  function zLabel(z){return z===0?'Z 0・地面':z>0?`Z +${z}`:`Z ${z}`;}
  function cellId(x,y){return `${x},${y}`;}
  function cellAt(layer,x,y){return layer?.cells?.[cellId(x,y)]||null;}
  function boundaryIdForCellEdge(x,y,edge){
    if(edge==='north')return 'h:'+x+','+y;
    if(edge==='south')return 'h:'+x+','+(y+1);
    if(edge==='west')return 'v:'+x+','+y;
    if(edge==='east')return 'v:'+(x+1)+','+y;
    return null;
  }
  function boundaryInfo(z,boundaryId){
    const layer=layerAt(z),boundary=layer?.boundaries?.[boundaryId]||null;
    const door=Object.values(authored.doors||{}).find(item=>item?.boundary?.z===z&&item?.boundary?.id===boundaryId)||null;
    const exits=Object.values(authored.exits||{}).filter(item=>item?.boundary?.z===z&&item?.boundary?.id===boundaryId);
    return {boundary,door,exits};
  }
  function doorScenePosition(door){
    const ref=door?.boundary;if(!ref)return null;
    return Object.values(authored.exits||{}).find(exit=>exit?.boundary?.z===ref.z&&exit?.boundary?.id===ref.id)?.access||null;
  }
  function setMessage(message=''){transientMessage=message;}

  function clearDragPreviewDom(){
    const host=$('editorMap');
    if(!host)return;
    host.classList.remove('drag-active','drag-valid','drag-invalid');
    delete host.dataset.dragFurnitureId;
    delete host.dataset.dragState;
    for(const cell of host.querySelectorAll('.drag-ghost-cell,.drag-follower-cell,.drag-drop-target')){
      cell.classList.remove('drag-ghost-cell','drag-follower-cell','drag-drop-target','drag-valid','drag-invalid');
    }
    for(const marker of host.querySelectorAll('.furniture-mark.drag-source'))marker.classList.remove('drag-source');
    for(const marker of host.querySelectorAll('.drag-orientation-marker'))marker.remove();
  }

  function dragCellAt(position){
    if(!position||(position.z??0)!==currentZ)return null;
    return $('editorMap')?.querySelector(`[data-cell="${position.x},${position.y}"]`)||null;
  }

  function applyDragPreviewDom(){
    clearDragPreviewDom();
    if(!dragState?.active)return;
    const host=$('editorMap');
    if(!host)return;
    const validity=dragState.valid?'drag-valid':'drag-invalid';
    host.classList.add('drag-active',validity);
    host.dataset.dragFurnitureId=dragState.furnitureId;
    host.dataset.dragState=dragState.valid?'valid':'invalid';
    const targetCell=dragCellAt(dragState.target);
    if(targetCell){
      targetCell.classList.add('drag-drop-target',validity);
      const orientation=authored.furniture?.[dragState.furnitureId]?.orientation;
      if(orientation&&furnitureHasFacing(dragState.furnitureId))targetCell.insertAdjacentHTML('beforeend',`<span class="furniture-orientation-marker drag-orientation-marker" data-orientation="${esc(orientation)}">${esc(orientationGlyph(orientation))}</span>`);
    }
    for(const position of dragState.preview?.footprint||[]){
      const cell=dragCellAt(position);
      if(cell)cell.classList.add('drag-ghost-cell',validity);
    }
    for(const follower of dragState.preview?.followerPositions||[]){
      const cell=dragCellAt(follower.position);
      if(cell)cell.classList.add('drag-follower-cell',validity);
    }
    for(const marker of host.querySelectorAll('.furniture-mark')){
      if(marker.dataset.entityId===dragState.furnitureId)marker.classList.add('drag-source');
    }
  }

  function dragTargetFromPoint(clientX,clientY){
    const hit=document.elementFromPoint(clientX,clientY);
    const cell=hit?.closest?.('[data-cell]');
    if(!cell||!$('editorMap')?.contains(cell))return null;
    const [x,y]=cell.dataset.cell.split(',').map(Number);
    return {x,y,z:currentZ};
  }

  function updateFurnitureDragPreview(event){
    if(!dragState?.active)return;
    const target=dragTargetFromPoint(event.clientX,event.clientY);
    dragState.target=target;
    if(!target){
      dragState.valid=false;
      dragState.preview=null;
      dragState.issues=[];
      dragState.meta=null;
      applyDragPreviewDom();
      return;
    }
    const result=M.moveFurniture(authored,{furnitureId:dragState.furnitureId,target});
    dragState.valid=!!result.ok;
    dragState.preview=cloneUi(result?.meta?.preview||null);
    dragState.issues=cloneUi(result?.issues||[]);
    dragState.meta=cloneUi(result?.meta||null);
    applyDragPreviewDom();
  }

  function beginFurnitureDrag(event){
    if(event.button!==0||event.pointerType!=='mouse'||pendingOperation)return;
    const marker=event.target.closest('.furniture-mark[data-entity-id]');
    if(!marker)return;
    dragState={
      pointerId:event.pointerId,
      furnitureId:marker.dataset.entityId,
      startX:event.clientX,
      startY:event.clientY,
      active:false,
      target:null,
      valid:null,
      preview:null,
      issues:[],
      meta:null
    };
    marker.setPointerCapture?.(event.pointerId);
  }

  function continueFurnitureDrag(event){
    if(!dragState||event.pointerId!==dragState.pointerId)return;
    if(!dragState.active){
      const distance=Math.hypot(event.clientX-dragState.startX,event.clientY-dragState.startY);
      if(distance<DRAG_THRESHOLD_PX)return;
      dragState.active=true;
      operationIssues=[];
      lastOperationMeta=null;
    }
    event.preventDefault();
    updateFurnitureDragPreview(event);
  }

  function finishFurnitureDrag(event){
    if(!dragState||event.pointerId!==dragState.pointerId)return;
    const completed=dragState;
    const wasActive=completed.active;
    if(wasActive)event.preventDefault();
    clearDragPreviewDom();
    dragState=null;
    if(!wasActive)return;
    suppressMapClick=true;
    setTimeout(()=>{suppressMapClick=false;},0);
    if(!completed.target){
      setMessage('拖曳取消：請在目前 Z-level 的 map cell 上放開。');
      render();
      return;
    }
    const furniture=resolvedFurniture(completed.furnitureId);
    const result=M.moveFurniture(authored,{furnitureId:completed.furnitureId,target:completed.target});
    commitMutation(result,{
      message:result.ok?`已拖曳 ${furniture?.name||completed.furnitureId}；drop 與 click placement 共用同一 mutation owner。`:'',
      select:result.ok?{type:'furniture',id:completed.furnitureId}:null
    });
  }

  function cancelFurnitureDrag(event){
    if(!dragState||(event&&event.pointerId!==dragState.pointerId))return;
    const wasActive=dragState.active;
    clearDragPreviewDom();
    dragState=null;
    if(wasActive){
      setMessage('家具拖曳已取消。');
      render();
    }
  }

  function clearOperationState({clearIssues=true}={}){
    pendingOperation=null;
    if(clearIssues)operationIssues=[];
  }
  function beginOperation(operation,message=''){
    pendingOperation=cloneUi(operation);
    operationIssues=[];
    lastOperationMeta=null;
    setMessage(message);
    render();
  }
  function commitMutation(result,{message='',select=null,keepPendingOnFailure=true}={}){
    lastOperationMeta=cloneUi(result?.meta||null);
    if(!result?.ok){
      operationIssues=cloneUi(result?.issues||[]);
      if(!keepPendingOnFailure)pendingOperation=null;
      setMessage(mutationIssueText(result?.issues?.[0]));
      render();
      return false;
    }
    authored=result.candidate;
    operationIssues=[];
    pendingOperation=null;
    if(select){
      selection={kind:'entity',type:select.type,id:select.id};
      if(select.type==='furniture')selectedFurnitureId=select.id;
    }
    setMessage(message);
    render();
    return true;
  }

  function resolvedFurniture(id){
    const instance=authored.furniture?.[id];
    return instance?A.resolveFurnitureInstance(instance):null;
  }

  function residentPosition(resident){
    const placement=resident?.initial?.placement;
    if(placement?.mode==='exact')return placement.node||null;
    if(placement?.mode==='anchor'&&placement.anchor?.kind==='furnitureSlot'){
      const matches=[];
      for(const id of Object.keys(authored.furniture||{})){
        const furniture=resolvedFurniture(id);
        for(const slot of furniture?.slots||[])if(slot.id===placement.anchor.id)matches.push(slot.position);
      }
      return matches.length===1?matches[0]:null;
    }
    return null;
  }

  function furniturePosition(furniture){
    return furniture?.displayAt||furniture?.footprint?.[0]||furniture?.slots?.[0]?.position||null;
  }

  function sceneEntries(){
    const out=[];
    const push=(type,id,entity,position,icon,label,{mapVisible=true}={})=>out.push({type,id,entity,position:position||null,icon:icon||'•',label,mapVisible});
    for(const id of Object.keys(authored.furniture||{})){
      const furniture=resolvedFurniture(id);
      if(furniture)push('furniture',id,furniture,furniturePosition(furniture),furniture.icon||'▰','家具');
    }
    for(const [id,structure] of Object.entries(authored.structures||{})){
      const position=(structure.lower?.z??0)===currentZ?structure.lower:(structure.upper?.z??0)===currentZ?structure.upper:structure.lower;
      push('structure',id,structure,position,'↕','結構 · 樓梯');
    }
    for(const [id,door] of Object.entries(authored.doors||{}))push('door',id,door,doorScenePosition(door),'🚪','結構 · 門');
    for(const [id,exit] of Object.entries(authored.exits||{}))push('exit',id,exit,exit.access,'↗','世界出口');
    for(const [id,object] of Object.entries(authored.entities?.objects||{})){
      const container=object.containedBy&&resolvedFurniture(object.containedBy),position=object.position||furniturePosition(container)||authored.entities.objects[object.containedBy]?.position;
      push('object',id,object,position,object.icon||'◈',object.resourceContainer===true?'物件 · Resource Container':'物件',{mapVisible:!object.containedBy});
    }
    for(const [id,source] of Object.entries(authored.entities?.sources||{}))push('source',id,source,source.position,source.icon||'◆','物件 · 資源源頭');
    for(const [id,resident] of Object.entries(authored.residents||{}))push('resident',id,resident,residentPosition(resident),resident.icon||(resident.kind==='cat'?'🐈':'👤'),'居民');
    return out;
  }

  function sceneEntry(type,id){return sceneEntries().find(entry=>entry.type===type&&entry.id===id)||null;}

  function selectionPosition(){
    if(!selection)return null;
    if(selection.kind==='cell')return {x:selection.x,y:selection.y,z:selection.z};
    if(selection.kind==='entity')return sceneEntry(selection.type,selection.id)?.position||null;
    return null;
  }

  function selectSceneEntity(type,id){
    const entry=sceneEntry(type,id);
    if(!entry)return;
    clearOperationState();
    lastOperationMeta=null;
    selection={kind:'entity',type,id};
    if(type==='furniture')selectedFurnitureId=id;
    if(entry.position&&layerAt(entry.position.z??0))currentZ=entry.position.z??0;
    setMessage('');
    render();
  }

  function allAuthoredPositions(){
    const out=[];
    const push=(position,label)=>{if(position&&Number.isInteger(position.z))out.push({position,label});};
    for(const id of Object.keys(authored.furniture||{})){
      const furniture=resolvedFurniture(id);
      for(const p of furniture?.footprint||[])push(p,`furniture:${id}`);
      if(furniture?.displayAt)push(furniture.displayAt,`furniture-display:${id}`);
      for(const slot of furniture?.slots||[])push(slot.position,`slot:${slot.id}`);
    }
    for(const [id,object] of Object.entries(authored.entities?.objects||{})){
      push(object.position,`object:${id}`);
      for(const port of object.interactionPorts||[])push(port.position,`object-port:${id}`);
    }
    for(const [id,source] of Object.entries(authored.entities?.sources||{})){
      push(source.position,`source:${id}`);
      for(const port of source.interactionPorts||[])push(port.position,`source-port:${id}`);
    }
    for(const [id,resident] of Object.entries(authored.residents||{})){
      const position=residentPosition(resident);
      if(position)push(position,`resident:${id}`);
    }
    for(const [id,structure] of Object.entries(authored.structures||{})){
      push(structure.lower,`structure-lower:${id}`);push(structure.upper,`structure-upper:${id}`);
    }
    for(const [id,exit] of Object.entries(authored.exits||{}))push(exit.access,`exit:${id}`);
    return out;
  }

  function layerReferenceCount(z){
    return allAuthoredPositions().filter(entry=>entry.position.z===z).length;
  }

  function furnitureKindLabel(furniture){
    const labels={chair:'餐椅',table:'餐桌',sofa:'沙發',bed:'床'};
    return labels[furniture?.kind]||furniture?.kind||'Furniture';
  }
  const ORIENTATION_GLYPHS=Object.freeze({north:'↑',east:'→',south:'↓',west:'←'});
  const ORIENTATION_LABELS=Object.freeze({north:'北',east:'東',south:'南',west:'西'});
  const FRAME_ROTATION_LABELS=Object.freeze({south:'0°',west:'90°',north:'180°',east:'270°'});
  function orientationGlyph(orientation){return ORIENTATION_GLYPHS[orientation]||'◇';}
  function furnitureHasFacing(id){return resolvedFurniture(id)?.orientationSemantics==='facing';}
  function definitionHasFacing(definitionId){
    const definition=A.listFurnitureDefinitions().find(item=>item.id===definitionId);
    return (definition?.orientationSemantics||'facing')==='facing';
  }
  function contextualFurnitureOrientationIds(){
    const ids=new Set();
    if(selection?.kind==='entity'&&selection.type==='furniture'&&furnitureHasFacing(selection.id))ids.add(selection.id);
    if(selectedTool==='furniture'&&selectedFurnitureId&&furnitureHasFacing(selectedFurnitureId))ids.add(selectedFurnitureId);
    return ids;
  }
  function furnitureOrientationMarkersAtCell(x,y,z){
    const out=[];
    for(const id of contextualFurnitureOrientationIds()){
      const instance=authored.furniture?.[id];
      if(instance?.origin?.x===x&&instance.origin?.y===y&&(instance.origin?.z??0)===z)out.push({id,orientation:instance.orientation});
    }
    return out;
  }
  function clearPlacementOrientationPreviewDom(){
    for(const marker of $('editorMap')?.querySelectorAll('.placement-orientation-marker')||[])marker.remove();
  }
  function applyPlacementOrientationPreviewDom(event){
    clearPlacementOrientationPreviewDom();
    if(dragState?.active)return;
    const target=dragTargetFromPoint(event.clientX,event.clientY);
    if(!target)return;
    let orientation=null,hasFacing=false;
    if(pendingOperation?.kind==='create-furniture'){
      orientation='south';
      hasFacing=definitionHasFacing(pendingOperation.definitionId);
    }else if(pendingOperation?.kind==='duplicate-furniture'){
      orientation=authored.furniture?.[pendingOperation.furnitureId]?.orientation||null;
      hasFacing=furnitureHasFacing(pendingOperation.furnitureId);
    }else if(selectedTool==='furniture'&&selectedFurnitureId){
      orientation=authored.furniture?.[selectedFurnitureId]?.orientation||null;
      hasFacing=furnitureHasFacing(selectedFurnitureId);
    }
    if(!orientation||!hasFacing)return;
    const cell=dragCellAt(target);
    if(cell)cell.insertAdjacentHTML('beforeend',`<span class="furniture-orientation-marker placement-orientation-marker" data-orientation="${esc(orientation)}">${esc(orientationGlyph(orientation))}</span>`);
  }

  function terrainForTool(tool){return tool==='floor'?'floor':null;}

  function setTerrain(x,y,tool){
    const terrain=tool==='erase'?null:terrainForTool(tool);
    if(tool!=='erase'&&!terrain)return;
    const result=M.setCellTerrain(authored,{x,y,z:currentZ,terrain});
    if(result.ok)selection={kind:'cell',x,y,z:currentZ};
    commitMutation(result,{message:result.ok?(terrain?'格子 '+cellId(x,y)+' → 地板':'已清除格子 '+cellId(x,y)):''});
  }

  function handleFurniturePlacement(target){
    if(!selectedFurnitureId){setMessage('請先選擇家具實例。');render();return;}
    const furniture=resolvedFurniture(selectedFurnitureId);
    const result=M.moveFurniture(authored,{furnitureId:selectedFurnitureId,target});
    commitMutation(result,{message:result.ok?`已移動 ${furniture?.name||selectedFurnitureId}；明確綁定在此家具上的容器已同步平移。`:'',select:result.ok?{type:'furniture',id:selectedFurnitureId}:null});
  }

  function handlePendingCellClick(x,y){
    if(!pendingOperation)return false;
    const target={x,y,z:currentZ};
    const operation=cloneUi(pendingOperation);
    if(operation.kind==='create-furniture'){
      const result=M.createFurnitureFromDefinition(authored,{definitionId:operation.definitionId,target});
      const newId=result?.meta?.newId;
      commitMutation(result,{message:result.ok?`已建立家具實例 ${newId}。`:'',select:result.ok?{type:'furniture',id:newId}:null});
      return true;
    }
    if(operation.kind==='duplicate-furniture'){
      const result=M.duplicateFurniture(authored,{sourceId:operation.furnitureId,target});
      const newId=result?.meta?.newId;
      commitMutation(result,{message:result.ok?`已建立家具副本 ${newId}。`:'',select:result.ok?{type:'furniture',id:newId}:null});
      return true;
    }
    if(operation.kind==='move-object'){
      const result=M.moveObject(authored,{entityType:operation.entityType,entityId:operation.entityId,target});
      if(!result.ok&&result.issues?.some(item=>item.code==='support_choice_required')){
        pendingOperation={kind:'resolve-object-support',entityType:operation.entityType,entityId:operation.entityId,target:cloneUi(target),candidates:cloneUi(result.meta?.candidates||[]),containers:cloneUi(result.meta?.containers||[]),nestingUnsupported:result.meta?.nestingUnsupported===true};
        operationIssues=cloneUi(result.issues||[]);
        lastOperationMeta=cloneUi(result.meta||null);
        setMessage('此位置有不只一種放法；請選擇要放在哪裡。');
        render();
        return true;
      }
      commitMutation(result,{message:result.ok?(result.meta?.nestingUnsupported?`已移動物件。${NESTING_NOTE}`:'已移動物件。'):'',select:result.ok?{type:operation.entityType,id:operation.entityId}:null});
      return true;
    }
    if(operation.kind==='move-resident'){
      const result=M.moveResidentToExact(authored,{residentId:operation.residentId,target,postureKind:operation.postureKind});
      const posture=C.postureLabel(operation.postureKind);
      commitMutation(result,{message:result.ok?`已移動居民到自由位置（${posture}）。`:'',select:result.ok?{type:'resident',id:operation.residentId}:null});
      return true;
    }
    return false;
  }

  function resolvePendingSupport(supportChoice){
    const operation=pendingOperation;
    if(operation?.kind!=='resolve-object-support')return;
    const result=M.moveObject(authored,{entityType:operation.entityType,entityId:operation.entityId,target:operation.target,supportChoice});
    commitMutation(result,{message:result.ok?(supportChoice.kind==='floor'?'已移到地面。':supportChoice.kind==='container'?`已放進 ${ownerName(supportChoice.containerId)}。`:`已移到家具承載面 ${supportChoice.furnitureId}。`):'',select:result.ok?{type:operation.entityType,id:operation.entityId}:null});
  }

  const NESTING_NOTE='能裝東西的物品（例如杯子、盤子、籃子）不能再放進其他收納處。';
  function ownerName(id){return resolvedFurniture(id)?.name||authored.entities?.objects?.[id]?.name||id;}
  // Deleting something that still holds Objects waits for an explicit choice.
  function askContentsChoice(ownerType,ownerId,result){
    const contents=result.meta?.contentsChoice||[];
    if(result.ok||!contents.length)return false;
    pendingOperation={kind:'resolve-delete-contents',ownerType,ownerId,contents:cloneUi(contents)};
    operationIssues=result.issues?.[0]?.code==='contents_release_no_room'?cloneUi(result.issues):[];
    setMessage(`${ownerName(ownerId)}還有 ${contents.length} 件物品；請選擇怎麼處理。`);
    render();
    return true;
  }
  function deleteSelectedObject(objectId,contents=null){
    const name=ownerName(objectId),result=M.deleteOrdinaryObject(authored,{objectId,contents});
    lastOperationMeta=cloneUi(result?.meta||null);
    if(askContentsChoice('object',objectId,result))return;
    commitMutation(result,{message:result.ok?`已移除物件 ${name}。`:''});
  }
  function deleteSelectedFurniture(furnitureId,contents=null){
    const result=M.deleteFurniture(authored,{furnitureId,contents});
    lastOperationMeta=cloneUi(result?.meta||null);
    if(askContentsChoice('furniture',furnitureId,result))return;
    if(!result.ok){
      operationIssues=cloneUi(result.issues||[]);
      setMessage(result.issues?.[0]?.message||'刪除被拒絕。');
      render();
      return;
    }
    authored=result.candidate;
    operationIssues=[];
    pendingOperation=null;
    selection=null;
    if(selectedFurnitureId===furnitureId)selectedFurnitureId=Object.keys(authored.furniture||{})[0]||null;
    const released=result.meta?.removedStorageAssignments||0;
    setMessage(`已刪除家具 ${furnitureId}。${released?`指定放在這裡的 ${released} 筆收納關係也已移除。`:''}`);
    render();
  }

  function confirmResidentRebind(){
    const operation=pendingOperation;
    if(operation?.kind!=='rebind-resident-slot')return;
    if(!operation.slotId||!operation.postureKind){
      operationIssues=[{code:'resident_rebind_selection_required',message:'請明確選擇 furnitureSlot 與 posture。'}];
      setMessage(operationIssues[0].message);
      render();
      return;
    }
    const result=M.rebindResidentToSlot(authored,{residentId:operation.residentId,slotId:operation.slotId,postureKind:operation.postureKind});
    commitMutation(result,{message:result.ok?'已重新綁定居民的家具位置與姿勢。':'',select:result.ok?{type:'resident',id:operation.residentId}:null});
  }

  function handleCellClick(x,y){
    if(selectedTool==='select'){selection={kind:'cell',x,y,z:currentZ};setMessage('');render();return;}
    if(selectedTool==='furniture'){
      handleFurniturePlacement({x,y,z:currentZ});
      return;
    }
    setTerrain(x,y,selectedTool);
  }

  function addLayer(){
    const z=Number($('newLayerZ').value);
    if(!Number.isInteger(z)){setMessage('Z-level 必須是整數。');render();return;}
    if(layerAt(z)){setMessage(`Z ${z} 已存在。`);render();return;}
    authored.map.layers.push({z,cells:{},boundaries:{}});
    authored.map.layers.sort((a,b)=>a.z-b.z);
    currentZ=z;
    selection=null;
    setMessage(`已新增 Z ${z} 空層。`);
    render();
  }

  function deleteCurrentLayer(){
    const layer=layerAt(currentZ);
    if(!layer)return;
    if(layers().length<=1){setMessage('至少必須保留一個 Z-level。');render();return;}
    const cellCount=Object.keys(layer.cells||{}).length,boundaryCount=Object.keys(layer.boundaries||{}).length,refs=layerReferenceCount(currentZ);
    if(cellCount||boundaryCount||refs){setMessage(`Z ${currentZ} 仍有 ${cellCount} 個已建構格、${boundaryCount} 條邊界、${refs} 個位置參照；不會自動刪除或搬移。`);render();return;}
    const oldZ=currentZ;
    authored.map.layers=authored.map.layers.filter(item=>item!==layer);
    const list=layers();
    currentZ=list.reduce((best,item)=>Math.abs(item.z-oldZ)<Math.abs(best.z-oldZ)?item:best,list[0]).z;
    selection=null;
    setMessage(`已刪除層 Z ${oldZ}。`);
    render();
  }

  function navigateLayer(delta){
    const list=layers(),index=list.findIndex(layer=>layer.z===currentZ),target=list[index+delta];
    if(!target)return;
    currentZ=target.z;
    selection=null;
    setMessage('');
    render();
  }

  function setCurrentLayer(z){
    if(!layerAt(z))return;
    currentZ=z;
    selection=null;
    setMessage('');
    render();
  }

  function loadDocument(next,{clean=true,message='已載入建構資料文件。'}={}){
    A.assertValidAuthoring(next);
    authored=A.canonicalizeAuthoring(A.cloneAuthoring(next));
    if(clean)baselineFingerprint=A.semanticFingerprint(authored);
    const list=layers();
    currentZ=list.some(layer=>layer.z===0)?0:list[0].z;
    selectedFurnitureId=Object.keys(authored.furniture||{})[0]||null;
    selection=null;
    pendingOperation=null;
    operationIssues=[];
    lastOperationMeta=null;
    previewIssues=[];
    previewIssuesFingerprint=null;
    cancelFurnitureDrag();
    setMessage(message);
    render();
  }

  async function importFile(file){
    if(!file)return;
    try{
      const text=await file.text();
      loadDocument(A.parseAuthoringJSON(text),{clean:true,message:`已匯入 ${file.name}。`});
    }catch(error){
      setMessage(`匯入失敗：${error.message}`);
      render();
    }finally{
      $('importWorld').value='';
    }
  }

  function exportWorld(){
    try{
      const json=A.serializeAuthoring(authored);
      const blob=new Blob([json+'\n'],{type:'application/json'});
      const url=URL.createObjectURL(blob),link=document.createElement('a');
      const safeId=String(authored.id||'world').replace(/[^a-zA-Z0-9._-]+/g,'-');
      link.href=url;
      link.download=`${safeId}.world.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(()=>URL.revokeObjectURL(url),0);
      baselineFingerprint=fingerprint();
      setMessage('已匯出正式建構資料 JSON。');
      render();
    }catch(error){
      setMessage(`無法匯出：${error.message}`);
      render();
    }
  }

  function furnitureAtCell(x,y,z){
    const out=[];
    for(const id of Object.keys(authored.furniture||{})){
      const furniture=resolvedFurniture(id);
      if((furniture?.footprint||[]).some(p=>p.x===x&&p.y===y&&(p.z??0)===z))out.push([id,furniture]);
    }
    return out;
  }

  function nonFurnitureEntitiesAtCell(x,y,z){
    return sceneEntries().filter(entry=>entry.mapVisible!==false&&entry.type!=='furniture'&&entry.type!=='structure'&&entry.position?.x===x&&entry.position?.y===y&&(entry.position?.z??0)===z);
  }

  function structureEndpointsAtCell(x,y,z){
    const out=[];
    for(const [id,structure] of Object.entries(authored.structures||{})){
      for(const endpoint of ['lower','upper']){
        const position=structure?.[endpoint];
        if(position?.x===x&&position?.y===y&&(position.z??0)===z)out.push({id,structure,endpoint,position});
      }
    }
    return out;
  }

  function sourceInteractionPortsAtCell(x,y,z){
    const out=[];
    for(const [sourceId,source] of Object.entries(authored.entities?.sources||{})){
      for(const port of source.interactionPorts||[]){
        if(port?.position?.x===x&&port.position?.y===y&&(port.position?.z??0)===z)out.push({sourceId,source,port});
      }
    }
    return out;
  }

  function sourcePortDirectionGlyph(source,port){
    const sourcePos=source?.position,portPos=port?.position;
    if(!sourcePos||!portPos)return '◇';
    const dx=sourcePos.x-portPos.x,dy=sourcePos.y-portPos.y;
    if(dx===1&&dy===0)return '→';
    if(dx===-1&&dy===0)return '←';
    if(dx===0&&dy===1)return '↓';
    if(dx===0&&dy===-1)return '↑';
    return '◇';
  }

  function renderMap(){
    const host=$('editorMap'),layer=layerAt(currentZ),width=authored.map.width,height=authored.map.height;
    host.style.setProperty('--grid-w',width);
    host.style.setProperty('--grid-h',height);
    const selectedPosition=selectionPosition();
    let html='';
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      const cell=cellAt(layer,x,y),terrain=cell?.terrain||'void',furniture=furnitureAtCell(x,y,currentZ),entities=nonFurnitureEntitiesAtCell(x,y,currentZ),structures=structureEndpointsAtCell(x,y,currentZ),interactionPorts=sourceInteractionPortsAtCell(x,y,currentZ);
      const selected=selectedPosition?.x===x&&selectedPosition?.y===y&&(selectedPosition?.z??0)===currentZ;
      const furnitureName=furniture.map(([id,item])=>item.name||id).join('、');
      const entityName=entities.map(entry=>entry.entity.name||entry.id).join('、');
      const furnitureMarkup=furniture.length?furniture.map(([id,item])=>{
        const isSelected=selection?.kind==='entity'&&selection.type==='furniture'&&selection.id===id;
        const isTarget=id===selectedFurnitureId;
        return `<span class="furniture-mark ${isSelected?'selected':''} ${isTarget?'placement-target':''} ${furniture.length>1?'multi':''}" data-entity-type="furniture" data-entity-id="${esc(id)}" title="家具：${esc(item.name||id)}${isTarget?' · 放置目標':''}">${esc(item.icon||'▰')}</span>`;
      }).join(''):'';
      const entityMarkup=entities.length?`<span class="entity-markers">${entities.slice(0,3).map(entry=>{
        const isSelected=selection?.kind==='entity'&&selection.type===entry.type&&selection.id===entry.id;
        return `<span class="entity-marker marker-${esc(entry.type)} ${isSelected?'selected':''}" data-entity-type="${esc(entry.type)}" data-entity-id="${esc(entry.id)}" title="${esc(entry.label)}：${esc(entry.entity.name||entry.id)}">${esc(entry.icon)}</span>`;
      }).join('')}${entities.length>3?`<span class="entity-overflow">+${entities.length-3}</span>`:''}</span>`:'';
      const structureMarkup=structures.length?`<span class="entity-markers structure-endpoints">${structures.map(({id,structure,endpoint})=>{
        const isSelected=selection?.kind==='entity'&&selection.type==='structure'&&selection.id===id;
        const endpointLabel=endpoint==='lower'?'下端':'上端';
        return `<span class="entity-marker marker-structure ${isSelected?'selected':''}" data-entity-type="structure" data-entity-id="${esc(id)}" data-structure-endpoint="${endpoint}" title="樓梯${endpointLabel}：${esc(id)}">↕</span>`;
      }).join('')}</span>`:'';
      const interactionPortMarkup=interactionPorts.length?`<span class="interaction-port-markers">${interactionPorts.map(({sourceId,source,port})=>{
        const isSelected=selection?.kind==='entity'&&selection.type==='source'&&selection.id===sourceId;
        const affordanceLabel=(port.affordances||[]).includes('fill')&&source.resource==='water'?'取水位置':'互動位置';
        return `<span class="interaction-port-marker ${isSelected?'selected':''}" data-entity-type="source" data-entity-id="${esc(sourceId)}" data-interaction-port-source-id="${esc(sourceId)}" data-interaction-port-id="${esc(port.id||'')}" title="${esc(affordanceLabel)}：${esc(port.label||port.id||source.name||sourceId)}">${esc(sourcePortDirectionGlyph(source,port))}</span>`;
      }).join('')}</span>`:'';
      const orientationMarkup=furnitureOrientationMarkersAtCell(x,y,currentZ).map(({id,orientation})=>`<span class="furniture-orientation-marker" data-orientation-furniture-id="${esc(id)}" data-orientation="${esc(orientation)}" title="方向：${esc(ORIENTATION_LABELS[orientation]||orientation)}（${esc(orientation)}）">${esc(orientationGlyph(orientation))}</span>`).join('');
      const terrainText=terrainLabel(terrain);
      const edgeMarkup=['north','east','south','west'].map(edge=>{
        const boundaryId=boundaryIdForCellEdge(x,y,edge),info=boundaryInfo(currentZ,boundaryId);
        if(!info.boundary)return '';
        const closed=info.door?.state==='closed',kind=closed?'closed-door':info.boundary.kind;
        const title=info.door?`${info.door.name||info.door.id}・${info.door.state}`:(info.boundary.kind==='wall'?'牆壁':'結構開口');
        return `<i class="boundary-edge edge-${edge} boundary-${kind}" title="${esc(boundaryId)}・${esc(title)}"></i>`;
      }).join('');
      html+=`<button class="author-cell terrain-${esc(terrain)} ${selected?'selected-cell':''}" type="button" data-cell="${x},${y}" aria-label="座標 ${x},${y},${currentZ}，${esc(terrainText)}" title="(${x}, ${y}, ${currentZ})・${esc(terrainText)}（${esc(terrain)}）${furnitureName?'・家具：'+esc(furnitureName):''}${entityName?'・物件：'+esc(entityName):''}"><span class="cell-coord">${x},${y}</span>${edgeMarkup}${furnitureMarkup}${structureMarkup}${entityMarkup}${interactionPortMarkup}${orientationMarkup}</button>`;
    }
    host.innerHTML=html;
    applyDragPreviewDom();
  }

  function renderLayers(){
    const list=layers(),select=$('layerSelect');
    select.innerHTML=list.map(layer=>`<option value="${layer.z}" ${layer.z===currentZ?'selected':''}>${esc(zLabel(layer.z))}</option>`).join('');
    const index=list.findIndex(layer=>layer.z===currentZ);
    $('layerPrev').disabled=index<=0;
    $('layerNext').disabled=index<0||index>=list.length-1;
    $('layerTitle').textContent=`Z = ${currentZ}`;
    const layer=layerAt(currentZ),cellCount=Object.keys(layer?.cells||{}).length,refs=layerReferenceCount(currentZ);
    $('layerSummary').textContent=`${cellCount} 個已建構格・${refs} 個位置參照`;
    const proposed=Math.max(...list.map(layer=>layer.z))+1;
    if(document.activeElement!==$('newLayerZ'))$('newLayerZ').value=String(proposed);
  }

  function renderTools(){
    document.querySelectorAll('[data-tool]').forEach(button=>button.classList.toggle('active',button.dataset.tool===selectedTool));
  }

  function renderFurnitureCatalog(){
    const host=$('furnitureCatalog');
    if(!host)return;
    const definitions=A.listFurnitureDefinitions();
    host.innerHTML=`<div class="scene-group"><div class="scene-group-head"><span>家具定義</span><span>${definitions.length}</span></div><div class="scene-items">${definitions.map(definition=>`<button class="scene-item" type="button" data-furniture-definition-id="${esc(definition.id)}"><span class="scene-icon">${esc(definition.icon||'▰')}</span><span class="scene-copy"><b>${esc(definition.name||definition.id)}</b><small>${esc(furnitureKindLabel(definition))} · <code>${esc(definition.id)}</code></small></span></button>`).join('')}</div></div>`;
  }

  function renderSceneList(){
    const host=$('sceneList'),entries=sceneEntries();
    const groups=[
      ['家具',entries.filter(entry=>entry.type==='furniture')],
      ['結構／出口',entries.filter(entry=>entry.type==='structure'||entry.type==='door'||entry.type==='exit')],
      ['物件',entries.filter(entry=>entry.type==='object'||entry.type==='source')],
      ['居民',entries.filter(entry=>entry.type==='resident')]
    ];
    host.innerHTML=groups.map(([label,items])=>`<div class="scene-group"><div class="scene-group-head"><span>${esc(label)}</span><span>${items.length}</span></div><div class="scene-items">${items.length?items.map(entry=>{
      const selected=selection?.kind==='entity'&&selection.type===entry.type&&selection.id===entry.id;
      const placementTarget=entry.type==='furniture'&&entry.id===selectedFurnitureId;
      const position=entry.position?`(${entry.position.x}, ${entry.position.y}, ${entry.position.z??0})`:'位置未解析';
      const typeLabel=entry.type==='furniture'?furnitureKindLabel(entry.entity):entry.label;
      return `<button class="scene-item ${selected?'selected':''} ${placementTarget?'placement-target':''}" type="button" data-scene-type="${esc(entry.type)}" data-scene-id="${esc(entry.id)}"><span class="scene-icon">${esc(entry.icon)}</span><span class="scene-copy"><b>${esc(entry.entity.name||entry.id)}</b><small>${esc(typeLabel)} · ${esc(position)}${placementTarget?' · 放置目標':''}</small></span></button>`;
    }).join(''):'<div class="scene-empty">目前沒有項目</div>'}</div></div>`).join('');
  }

  function renderSummary(validation,topology){
    const layerList=layers(),furnitureCount=Object.keys(authored.furniture||{}).length,residentCount=Object.keys(authored.residents||{}).length,structureCount=Object.keys(authored.structures||{}).length,boundaryCount=layerList.reduce((sum,layer)=>sum+Object.keys(layer.boundaries||{}).length,0),doorCount=Object.keys(authored.doors||{}).length,exitCount=Object.keys(authored.exits||{}).length;
    $('documentSummary').innerHTML=[
      ['世界 ID',authored.id||'—'],
      ['建構資料版本',authored.authoringSchema],
      ['地圖尺寸',`${authored.map.width} × ${authored.map.height} · ${authored.map.cellSizeMeters}m / 格`],
      ['牆／開口邊界',boundaryCount],
      ['垂直結構／門／世界出口',`${structureCount} / ${doorCount} / ${exitCount}`],
      ['Z 層',layerList.map(layer=>layer.z).join(', ')],
      ['家具',furnitureCount],
      ['居民',residentCount],
      ['基礎水平連通區',topology?topology.components.length:'—'],
      ['驗證',validation.ok?'通過':`${validation.errors.length} 個錯誤`]
    ].map(([key,value])=>`<div class="key">${esc(key)}</div><div>${esc(value)}</div>`).join('');

    const position=selectionPosition();
    let heading='',details='';
    if(selection?.kind==='entity'){
      const entry=sceneEntry(selection.type,selection.id);
      if(entry){
        heading=`${esc(entry.icon)} ${esc(entry.entity.name||entry.id)}`;
        details=`<br>${esc(entry.label)} · ID：<code>${esc(entry.id)}</code>`;
        if(entry.type==='furniture'){const orientationText=entry.entity.orientationSemantics==='facing'?`方向：${esc(orientationGlyph(entry.entity.orientation))} <code>${esc(entry.entity.orientation)}</code>`:`局部框架旋轉：${esc(FRAME_ROTATION_LABELS[entry.entity.orientation]||entry.entity.orientation)} <code>${esc(entry.entity.orientation)}</code>`;details+=`<br>占地：${(entry.entity.footprint||[]).length} 格<br>${orientationText}`;}
        if(entry.type==='door')details+=`<br>邊界：<code>${esc(entry.entity.boundary?.z)} / ${esc(entry.entity.boundary?.id)}</code><br>狀態：<code>${esc(entry.entity.state)}</code>`;
        if(entry.type==='structure')details+=`<br>類型：<code>${esc(entry.entity.kind)}</code><br>下端：<code>(${esc(entry.entity.lower?.x)}, ${esc(entry.entity.lower?.y)}, ${esc(entry.entity.lower?.z)})</code><br>上端：<code>(${esc(entry.entity.upper?.x)}, ${esc(entry.entity.upper?.y)}, ${esc(entry.entity.upper?.z)})</code>${entry.entity.clearanceWidth!==undefined?`<br>淨寬：${esc(entry.entity.clearanceWidth)}m`:''}${entry.entity.clearanceHeight!==undefined?`<br>淨高：${esc(entry.entity.clearanceHeight)}m`:''}`;
        if(entry.type==='exit')details+=`<br>類型：<code>${esc(entry.entity.kind)}</code><br>邊界：<code>${esc(entry.entity.boundary?.z)} / ${esc(entry.entity.boundary?.id)}</code>`;
        if((entry.type==='object'||entry.type==='source')&&entry.entity.supportId)details+=`<br>承載家具：<code>${esc(entry.entity.supportId)}</code>`;
        if(entry.type==='object'&&entry.entity.containedBy)details+=`<br>收納於：<code>${esc(entry.entity.containedBy)}</code>`;
        if(entry.type==='source'){
          const ports=(entry.entity.interactionPorts||[]).filter(port=>port?.position&&Array.isArray(port.affordances)&&port.affordances.includes('fill'));
          if(ports.length){
            const label=entry.entity.resource==='water'?'取水位置':'取用位置';
            details+=`<br>${label}：${ports.map(port=>`${esc(port.label||port.id||'互動位置')} · <code>(${esc(port.position.x)}, ${esc(port.position.y)}, ${esc(port.position.z??0)})</code>`).join('、')}`;
          }
        }
        if(entry.type==='resident'){
          const placement=entry.entity.initial?.placement;
          const placementLabel=placement?.mode==='exact'?'自由座標（exact）':placement?.mode==='anchor'?'家具位置綁定（anchor）':placement?.mode||'—';
          details+=`<br>位置模式：${esc(placementLabel)}`;
          if(placement?.mode==='anchor')details+=` · <code>${esc(placement.anchor?.id||'—')}</code>`;
          if(validation.ok){
            const compatibility=I.analyzeRuntimeCompatibility(authored),reachability=compatibility.reachabilityByResident?.[entry.id]||null;
            if(reachability){
              const labels={exit:'出口',food:'食物',water:'飲水',sleep:'可睡眠位置'};
              const targets=Object.entries(reachability.targets||{}).map(([type,status])=>`${labels[type]||type}：${status.reachable===null?'無 target':status.reachable?'可達':'不可達'}`).join('、');
              details+=`<br>居民初始可達性：<code>${esc(reachability.kind)} / default-walk</code> · ${reachability.reachableKeys.length} 格${targets?`<br>default-walk targets：${esc(targets)}`:''}`;
            }
          }
        }
      }
    }else if(selection?.kind==='cell'){
      heading=`格 (${selection.x}, ${selection.y}, ${selection.z})`;
    }

    if(position){
      const z=position.z??0,layer=layerAt(z),cell=cellAt(layer,position.x,position.y),furniture=furnitureAtCell(position.x,position.y,z);
      const derived=z===currentZ?topology?.cells?.[cellId(position.x,position.y)]:null;
      const terrain=cell?.terrain||'void';
      details+=`<br>位置：<code>(${position.x}, ${position.y}, ${z})</code><br>地形：${esc(terrainLabel(terrain))} <code>${esc(terrain)}</code>`;
      details+=`<br>材質：${esc(materialDisplay(cell?.material))}`;
      if(furniture.length)details+=`<br>此格家具：${furniture.map(([id,item])=>esc(item.name||id)).join('、')}`;
      if(derived)details+=spatialDiagnosticsMarkup(derived,topology,position);
    }
    if(heading)$('selectionSummary').innerHTML=`<b>${heading}</b>${details}${transientMessage?`<br><br><span>${esc(transientMessage)}</span>`:''}`;
    else $('selectionSummary').textContent=transientMessage||'尚未選取。';
  }

  const EDGE_LABELS={north:'北',east:'東',south:'南',west:'西'};
  const HORIZONTAL_DIRECTION_LABELS={'0,-1':'北','1,-1':'東北','1,0':'東','1,1':'東南','0,1':'南','-1,1':'西南','-1,0':'西','-1,-1':'西北'};
  const HORIZONTAL_DIRECTION_GLYPHS={'0,-1':'↑','1,-1':'↗','1,0':'→','1,1':'↘','0,1':'↓','-1,1':'↙','-1,0':'←','-1,-1':'↖'};
  const HORIZONTAL_DIRECTION_ORDER={'0,-1':0,'1,-1':1,'1,0':2,'1,1':3,'0,1':4,'-1,1':5,'-1,0':6,'-1,-1':7};
  const HORIZONTAL_STATUS_LABELS={candidate:'幾何候選',blocked:'阻擋',unsupported:'保守不支援'};
  function horizontalConnectionDiagnostics(topology,position){
    if(!topology||!position)return[];
    const out=[];
    for(const connection of topology.horizontalConnections||[]){
      let other=null;
      if(connection.from?.x===position.x&&connection.from?.y===position.y&&(connection.from?.z??0)===(position.z??0))other=connection.to;
      else if(connection.to?.x===position.x&&connection.to?.y===position.y&&(connection.to?.z??0)===(position.z??0))other=connection.from;
      if(!other)continue;
      const dx=other.x-position.x,dy=other.y-position.y,directionKey=`${dx},${dy}`;
      const constrained=connection.constrainedBy||{},constraints=[];
      for(const boundary of [constrained.boundary,...(constrained.boundaries||[])])if(boundary&&!constraints.includes('boundary '+boundary))constraints.push('boundary '+boundary);
      for(const door of constrained.doors||[])constraints.push('door '+door);
      for(const solid of constrained.solids||[])constraints.push('solid '+solid);
      if(constrained.explicitPassage)constraints.push('explicit passage');
      out.push({
        directionKey,
        direction:HORIZONTAL_DIRECTION_LABELS[directionKey]||directionKey,
        glyph:HORIZONTAL_DIRECTION_GLYPHS[directionKey]||'•',
        order:HORIZONTAL_DIRECTION_ORDER[directionKey]??99,
        kind:connection.kind,
        status:connection.status,
        statusLabel:HORIZONTAL_STATUS_LABELS[connection.status]||connection.status,
        constraints
      });
    }
    return out.sort((a,b)=>a.order-b.order||a.direction.localeCompare(b.direction));
  }
  function horizontalGeometryMarkup(connections){
    if(!connections.length)return'';
    const counts={candidate:0,blocked:0,unsupported:0};
    for(const connection of connections)if(Object.hasOwn(counts,connection.status))counts[connection.status]++;
    const summary=Object.entries(counts).filter(([,count])=>count>0).map(([status,count])=>`${HORIZONTAL_STATUS_LABELS[status]} ${count}`).join(' · ');
    const rows=connections.map(connection=>`<div class="selection-geometry-row"><div class="selection-geometry-head"><b>${esc(connection.glyph)} ${esc(connection.direction)}</b><span><code>${esc(connection.kind)}</code> · ${esc(connection.statusLabel)}</span></div><small>${connection.constraints.length?`約束來源：${connection.constraints.map(esc).join('、')}`:'約束來源：無'}</small></div>`).join('');
    return `<details class="selection-diagnostics selection-geometry" data-selection-diagnostics="geometry"><summary>八方向幾何${summary?` · ${esc(summary)}`:''}</summary><div class="selection-diagnostics-body selection-geometry-list">${rows}</div></details>`;
  }
  function spatialDiagnosticsMarkup(derived,topology,position){
    const rows=[];
    rows.push(`<div><span>推導狀態</span><strong><code>${derived.structuralOpen?'structural-open':'structural-closed'}</code> · <code>${derived.open?'connected-open':'blocked'}</code></strong></div>`);
    if(derived.componentId)rows.push(`<div><span>基礎水平連通區</span><strong><code>${esc(derived.componentId)}</code></strong><small>cardinal compatibility coarse topology</small></div>`);
    if(derived.blockedBy.length)rows.push(`<div><span>阻擋來源</span><strong>${derived.blockedBy.map(esc).join('、')}</strong></div>`);
    const floorGeometry=derived.floorGeometry;
    if(floorGeometry){
      const freeEdges=['north','east','south','west'].filter(edge=>(floorGeometry.edgeIntervals?.[edge]||[]).length);
      rows.push(`<div><span>格內 free-space</span><strong><code>${floorGeometry.regionCount} region</code></strong>${freeEdges.length?`<small>可連通邊：${freeEdges.map(edge=>esc(EDGE_LABELS[edge]||edge)).join('、')}</small>`:''}</div>`);
    }
    const connections=horizontalConnectionDiagnostics(topology,position);
    return `<details class="selection-diagnostics selection-space" data-selection-diagnostics="space"><summary>空間詳情</summary><div class="selection-diagnostics-body"><div class="selection-diagnostics-grid">${rows.join('')}</div>${horizontalGeometryMarkup(connections)}</div></details>`;
  }
  function boundaryEditorMarkup(x,y,z){
    const rows=['north','east','south','west'].map(edge=>{
      const boundaryId=boundaryIdForCellEdge(x,y,edge),info=boundaryInfo(z,boundaryId),kind=info.boundary?.kind||'';
      const state=info.door?`門：${info.door.name||info.door.id}（${info.door.state}）`:kind==='wall'?'牆壁':kind==='opening'?'結構開口':'無明確邊界';
      const exitText=info.exits.length?` · 出口：${info.exits.map(exit=>exit.name||exit.id).join('、')}`:'';
      const doorButton=info.door?`<button type="button" data-editor-action="toggle-door-state" data-door-id="${esc(info.door.id)}">${info.door.state==='open'?'關門':'開門'}</button>`:'';
      return `<div class="boundary-row"><div class="boundary-copy"><b>${EDGE_LABELS[edge]}側</b><small><code>${esc(boundaryId)}</code> · ${esc(state)}${esc(exitText)}</small></div><div class="action-row boundary-actions"><button type="button" class="${kind==='wall'?'active-boundary':''}" data-editor-action="set-boundary" data-boundary-id="${esc(boundaryId)}" data-boundary-kind="wall">牆</button><button type="button" class="${kind==='opening'?'active-boundary':''}" data-editor-action="set-boundary" data-boundary-id="${esc(boundaryId)}" data-boundary-kind="opening">開口</button><button type="button" class="ghost-action" data-editor-action="set-boundary" data-boundary-id="${esc(boundaryId)}" data-boundary-kind="">清除</button>${doorButton}</div></div>`;
    }).join('');
    return `<div class="boundary-editor"><div class="cell-editor-head"><b>牆／開口邊界</b><small>正式欄位 <code>boundaries</code></small></div>${rows}<small>牆與開口位於格線邊界，不會把整個格子改成 wall / doorway。若邊界已被 Door 或世界出口引用，改成牆或清除會由原子驗證拒絕。</small></div>`;
  }

  function renderSelectionActions(){
    const host=$('selectionActions');
    if(!host)return;
    const entry=selection?.kind==='entity'?sceneEntry(selection.type,selection.id):null;
    const selectedCell=selection?.kind==='cell'?cellAt(layerAt(selection.z),selection.x,selection.y):null;
    const issueMarkup=operationIssues.length?`<div class="operation-issues">${operationIssues.map(item=>{
      const blockers=Array.isArray(item.blockers)?item.blockers:[];
      return `<div class="operation-issue"><b>${esc(item.code||'mutation_rejected')}</b><span>${esc(mutationIssueText(item))}</span>${blockers.map(blocker=>`<small>${esc(blocker.ownerType)} · ${esc(blocker.ownerName||blocker.ownerId)} (<code>${esc(blocker.ownerId)}</code>) → ${esc(blocker.referenceKind)} = <code>${esc(blocker.referenceValue)}</code></small>`).join('')}</div>`;
    }).join('')}</div>`:'';
    let pendingMarkup='';
    if(pendingOperation){
      const operation=pendingOperation;
      const labels={'create-furniture':'下一次點擊：建立家具','duplicate-furniture':'下一次點擊：放置家具副本','move-object':'下一次點擊：移動物件','resolve-object-support':'選擇要放在哪裡','resolve-delete-contents':'選擇如何處理裡面的物品','move-resident':'移動居民到自由位置','rebind-resident-slot':'重新綁定家具位置'};
      pendingMarkup+=`<div class="pending-operation"><b>${esc(labels[operation.kind]||operation.kind)}</b>`;
      if(operation.kind==='resolve-object-support'){
        pendingMarkup+=`<small>目標：<code>(${operation.target.x}, ${operation.target.y}, ${operation.target.z})</code></small><div class="action-row"><button type="button" data-editor-action="resolve-support" data-support-kind="floor">地面</button>${(operation.candidates||[]).map(candidate=>`<button type="button" data-editor-action="resolve-support" data-support-kind="furniture" data-support-id="${esc(candidate.id)}">家具承載：${esc(candidate.name||candidate.id)}</button>`).join('')}${(operation.containers||[]).map(container=>`<button type="button" data-editor-action="resolve-support" data-support-kind="container" data-support-id="${esc(container.id)}" ${container.available?'':'disabled'}>放進：${esc(container.name)}${container.available?'':`（${esc(container.reason)}）`}</button>`).join('')}</div>${operation.nestingUnsupported?`<small>${esc(NESTING_NOTE)}</small>`:''}`;
      }else if(operation.kind==='resolve-delete-contents'){
        pendingMarkup+=`<small>${operation.contents.map(item=>`${esc(item.icon)} ${esc(item.name)}`).join('、')}</small><div class="action-row"><button type="button" data-editor-action="resolve-delete-contents" data-contents-choice="release">物品留在原位置</button><button type="button" class="danger-action" data-editor-action="resolve-delete-contents" data-contents-choice="delete">物品一起刪除</button></div><small>一起刪除時，物品裡面裝的東西也會刪除。</small>`;
      }else if(operation.kind==='move-resident'){
        const postures=M.listResidentFreePostures(authored,operation.residentId);
        const binding=M.residentBinding(authored,operation.residentId);
        pendingMarkup+=`<label class="operation-field">自由姿勢<select data-operation-field="postureKind">${postures.map(item=>`<option value="${esc(item.kind)}" ${operation.postureKind===item.kind?'selected':''}>${esc(item.label)}（${esc(item.kind)}）</option>`).join('')}</select></label>`;
        if(binding?.bound)pendingMarkup+='<small><strong>注意：</strong>點擊新位置後會解除目前的家具／座位綁定。</small>';
        pendingMarkup+='<small>選好姿勢後點擊地圖格；移動與解除綁定會由同一次原子操作完成。</small>';
      }else if(operation.kind==='rebind-resident-slot'){
        const slots=M.listResidentSlots(authored,operation.residentId).filter(slot=>slot.compatible);
        const postures=operation.slotId?M.listResidentSlotPostures(authored,operation.residentId,operation.slotId):[];
        pendingMarkup+=`<label class="operation-field">家具位置（slot）<select data-operation-field="slotId"><option value="">請選擇…</option>${slots.map(slot=>`<option value="${esc(slot.id)}" ${operation.slotId===slot.id?'selected':''}>${esc(slot.furnitureName)} · ${esc(slot.label)} (${slot.position.x},${slot.position.y},${slot.position.z??0})</option>`).join('')}</select></label>`;
        pendingMarkup+=`<label class="operation-field">姿勢<select data-operation-field="postureKind" ${operation.slotId?'':'disabled'}><option value="">請選擇…</option>${postures.map(item=>`<option value="${esc(item.kind)}" ${operation.postureKind===item.kind?'selected':''}>${esc(item.label)}（${esc(item.kind)}）</option>`).join('')}</select></label><button type="button" data-editor-action="confirm-resident-rebind" ${!operation.slotId||!operation.postureKind?'disabled':''}>套用家具位置綁定</button>`;
      }else{
        const previewOrientation=operation.kind==='create-furniture'?'north':operation.kind==='duplicate-furniture'?authored.furniture?.[operation.furnitureId]?.orientation:null;
        if(previewOrientation)pendingMarkup+=`<small class="operation-orientation-preview">方向預覽：<b>${esc(orientationGlyph(previewOrientation))}</b> <code>${esc(previewOrientation)}</code>；移到地圖格上可看到 placement marker。</small>`;
        pendingMarkup+='<small>點擊地圖格執行；失敗時正式建構資料不會改變。</small>';
      }
      pendingMarkup+='<button type="button" class="ghost-action" data-editor-action="cancel-operation">取消目前操作</button></div>';
    }
    let cellMarkup='';
    if(selection?.kind==='cell'){
      if(selectedCell){
        const currentMaterial=selectedCell.material||'';
        cellMarkup=`<div class="cell-editor"><div class="cell-editor-head"><b>格子材質</b><small>正式欄位 <code>material</code></small></div><label class="operation-field">材質識別字<input data-cell-material-input list="cellMaterialSuggestions" value="${esc(currentMaterial)}" placeholder="例如 wood"></label><datalist id="cellMaterialSuggestions"><option value="wood" label="木材"></option><option value="stone" label="石材"></option></datalist><div class="action-row"><button type="button" data-editor-action="apply-cell-material">套用材質</button><button type="button" class="ghost-action" data-editor-action="clear-cell-material" ${currentMaterial?'':'disabled'}>清除材質</button></div><small>常用值只是輸入提示，不是封閉選項清單。清除只移除 <code>material</code>，不會刪除格子或改變 <code>terrain</code>。</small></div>`;
      }else{
        cellMarkup='<div class="cell-editor disabled"><b>格子材質</b><small>此座標目前是空白，尚未建立正式 Cell。請先使用地板工具建立格子；牆／開口邊界仍可獨立編輯。</small></div>';
      }
    }
    if(selection?.kind==='cell')cellMarkup+=boundaryEditorMarkup(selection.x,selection.y,selection.z);
    let entityMarkup='';
    if(entry?.type==='furniture'){
      const placementActive=selectedTool==='furniture'&&selectedFurnitureId===entry.id;
      const orientation=authored.furniture?.[entry.id]?.orientation||entry.entity.orientation;
      const hasFacing=entry.entity.orientationSemantics==='facing';
      const orientationButtons=A.FURNITURE_ORIENTATIONS.map(value=>{
        const label=hasFacing?orientationGlyph(value):(FRAME_ROTATION_LABELS[value]||value);
        const title=hasFacing?(ORIENTATION_LABELS[value]||value):`局部框架旋轉 ${FRAME_ROTATION_LABELS[value]||value}（${value}）`;
        return `<button type="button" class="${orientation===value?'active-orientation':''}" data-editor-action="rotate-furniture" data-orientation="${esc(value)}" title="${esc(title)}">${esc(label)}</button>`;
      }).join('');
      const orientationSummary=hasFacing?`方向：<b>${esc(orientationGlyph(orientation))}</b> <code>${esc(orientation)}</code>`:`局部框架旋轉：<b>${esc(FRAME_ROTATION_LABELS[orientation]||orientation)}</b> <code>${esc(orientation)}</code>`;
      entityMarkup=`<div class="action-row"><button type="button" data-editor-action="arm-furniture-placement">${placementActive?'停止家具放置':'啟用家具放置'}</button><button type="button" data-editor-action="duplicate-furniture">複製家具</button><button type="button" class="danger-action" data-editor-action="delete-furniture">刪除家具</button></div><div class="orientation-control"><span>${orientationSummary}</span><div class="action-row">${orientationButtons}</div></div><small class="operation-note">類型：${esc(furnitureKindLabel(entry.entity))} · 實例 ID：<code>${esc(entry.id)}</code></small>`;
    }else if(entry?.type==='object'){
      entityMarkup=`<div class="action-row"><button type="button" data-editor-action="move-object">移動物件</button><button type="button" class="danger-action" data-editor-action="delete-object">移除物件</button></div>`;
    }else if(entry?.type==='source'){
      entityMarkup=`<div class="action-row"><button type="button" data-editor-action="move-object">移動物件</button></div>`;
    }else if(entry?.type==='resident'){
      const binding=M.residentBinding(authored,entry.id);
      const bindingLabel=binding?.bound?'家具／座位綁定':binding?.placementMode==='exact'?'自由座標':'其他';
      entityMarkup=`<div class="action-row"><button type="button" data-editor-action="move-resident">移動居民</button><button type="button" data-editor-action="rebind-resident-slot">綁定到家具位置</button></div><small class="operation-note">位置模式：${esc(bindingLabel)} · 姿勢：${esc(C.postureLabel(binding?.postureKind))}${binding?.bound?' · 移到自由位置時會先明確解除目前綁定':''}</small>`;
    }
    else if(entry?.type==='door'){
      entityMarkup=`<div class="action-row"><button type="button" data-editor-action="toggle-door-state" data-door-id="${esc(entry.id)}">${entry.entity.state==='open'?'關門':'開門'}</button></div><small class="operation-note">邊界：<code>${esc(entry.entity.boundary?.id||'—')}</code> · 狀態：<code>${esc(entry.entity.state)}</code></small>`;
    }else if(entry?.type==='exit'){
      entityMarkup=`<small class="operation-note">世界出口是獨立 endpoint；邊界：<code>${esc(entry.entity.boundary?.id||'—')}</code> · 內側接入：<code>(${esc(entry.entity.access?.x)}, ${esc(entry.entity.access?.y)}, ${esc(entry.entity.access?.z??0)})</code></small>`;
    }
    const owned=entry&&(entry.type==='furniture'||entry.type==='object')?M.listOwnedObjects(authored,entry.id):[];
    if(owned.length)entityMarkup+=`<div class="owned-objects" data-owned-objects><b>裡面與檯面上的物品</b><div class="action-row">${owned.map(item=>`<button type="button" data-editor-action="select-owned-object" data-object-id="${esc(item.id)}">${esc(item.icon)} ${esc(item.name)}</button>`).join('')}</div><small class="operation-note">點選物品後，可用「移動物件」移出，或直接移除。</small></div>`;
    const metaMarkup=lastOperationMeta?`<div class="operation-meta">最近操作：<code>${esc(lastOperationMeta.operation||lastOperationMeta.phase||'result')}</code></div>`:'';
    host.innerHTML=pendingMarkup+cellMarkup+entityMarkup+issueMarkup+metaMarkup;
  }

  function renderValidation(validation){
    const dirty=isDirty();
    const currentPreviewIssues=previewIssuesFingerprint===fingerprint()?previewIssues:[];
    $('dirtyStatus').textContent=dirty?'有未匯出修改':'未修改';
    $('dirtyStatus').className=`status-pill ${dirty?'dirty':'clean'}`;
    $('validationStatus').textContent=validation.ok?(currentPreviewIssues.length?`模擬器預覽無法啟動 · ${currentPreviewIssues.length}`:'建構資料有效'):`建構資料錯誤 · ${validation.errors.length}`;
    $('validationStatus').className=`status-pill ${validation.ok&&!currentPreviewIssues.length?'clean':'invalid'}`;
    $('exportWorld').disabled=!validation.ok;
    $('testWorld').disabled=!validation.ok;
    const schemaMarkup=validation.ok?'<div class="validation-ok">✓ 正式建構資料驗證通過</div>':validation.errors.slice(0,12).map(issue=>`<div class="validation-item"><b>${esc(issue.code)}</b><br><code>${esc(issue.path)}</code><br>${esc(authoringIssueText(issue))}</div>`).join('');
    const previewMarkup=currentPreviewIssues.length?`<div class="validation-item"><b>編輯器預覽相容性</b><br>${currentPreviewIssues.slice(0,12).map(issue=>`<code>${esc(issue.code||'runtime_authoring_incompatible')}</code> ${esc(previewIssueText(issue))}`).join('<br>')}</div>`:'';
    $('validationList').innerHTML=schemaMarkup+previewMarkup;
  }

  function testInSimulator(){
    previewIssues=[];
    previewIssuesFingerprint=null;
    const result=P.storePreview(authored);
    if(!result.ok){
      previewIssues=cloneUi(result.issues||[]);
      previewIssuesFingerprint=fingerprint();
      setMessage('無法啟動模擬器預覽；請先處理執行期相容性問題。');
      render();
      return;
    }
    allowPreviewNavigation=true;
    window.location.assign(P.previewUrl);
  }

  function render(){
    const validation=report(),topology=validation.ok?derivedTopology():null;
    renderLayers();
    renderTools();
    renderFurnitureCatalog();
    renderSceneList();
    renderMap();
    renderSummary(validation,topology);
    renderSelectionActions();
    renderValidation(validation);
  }

  $('editorMap').addEventListener('pointerdown',beginFurnitureDrag);
  $('editorMap').addEventListener('pointermove',continueFurnitureDrag);
  $('editorMap').addEventListener('pointermove',applyPlacementOrientationPreviewDom);
  $('editorMap').addEventListener('pointerleave',clearPlacementOrientationPreviewDom);
  $('editorMap').addEventListener('pointerup',finishFurnitureDrag);
  $('editorMap').addEventListener('pointercancel',cancelFurnitureDrag);

  $('editorMap').addEventListener('click',event=>{
    if(suppressMapClick){event.preventDefault();return;}
    const cell=event.target.closest('[data-cell]');
    if(cell&&pendingOperation){
      const [x,y]=cell.dataset.cell.split(',').map(Number);
      if(handlePendingCellClick(x,y))return;
    }
    const entity=event.target.closest('[data-entity-type][data-entity-id]');
    if(entity){
      selectSceneEntity(entity.dataset.entityType,entity.dataset.entityId);
      return;
    }
    if(!cell)return;
    const [x,y]=cell.dataset.cell.split(',').map(Number);
    handleCellClick(x,y);
  });
  document.querySelectorAll('[data-tool]').forEach(button=>button.addEventListener('click',()=>{
    selectedTool=button.dataset.tool;
    clearOperationState();
    lastOperationMeta=null;
    setMessage('');
    render();
  }));
  $('furnitureCatalog').addEventListener('click',event=>{
    const item=event.target.closest('[data-furniture-definition-id]');
    if(!item)return;
    selectedTool='select';
    beginOperation({kind:'create-furniture',definitionId:item.dataset.furnitureDefinitionId},'新增家具：下一次點擊決定新家具實例的原點。');
  });
  $('sceneList').addEventListener('click',event=>{
    const item=event.target.closest('[data-scene-type][data-scene-id]');
    if(!item)return;
    selectSceneEntity(item.dataset.sceneType,item.dataset.sceneId);
  });
  $('selectionActions').addEventListener('click',event=>{
    const button=event.target.closest('[data-editor-action]');
    if(!button)return;
    const action=button.dataset.editorAction;
    const entry=selection?.kind==='entity'?sceneEntry(selection.type,selection.id):null;
    if(action==='cancel-operation'){clearOperationState();lastOperationMeta=null;setMessage('');render();return;}
    if(action==='resolve-support'){resolvePendingSupport(button.dataset.supportKind==='floor'?{kind:'floor'}:button.dataset.supportKind==='container'?{kind:'container',containerId:button.dataset.supportId}:{kind:'furniture',furnitureId:button.dataset.supportId});return;}
    if(action==='resolve-delete-contents'&&pendingOperation?.kind==='resolve-delete-contents'){
      const {ownerType,ownerId}=pendingOperation,contents=button.dataset.contentsChoice;
      if(ownerType==='furniture')deleteSelectedFurniture(ownerId,contents);else deleteSelectedObject(ownerId,contents);
      return;
    }
    if(action==='select-owned-object'){selectSceneEntity('object',button.dataset.objectId);return;}
    if(action==='confirm-resident-rebind'){confirmResidentRebind();return;}
    if(action==='set-boundary'&&selection?.kind==='cell'){
      const kind=button.dataset.boundaryKind||null,boundaryId=button.dataset.boundaryId;
      const result=M.setBoundary(authored,{z:selection.z,boundaryId,kind});
      const label=kind==='wall'?'牆壁':kind==='opening'?'結構開口':'無明確邊界';
      commitMutation(result,{message:result.ok?`邊界 ${boundaryId} → ${label}。`:''});
      return;
    }
    if(action==='toggle-door-state'){
      const doorId=button.dataset.doorId||((entry?.type==='door')?entry.id:null),door=authored.doors?.[doorId];
      if(!door)return;
      const state=door.state==='open'?'closed':'open',result=M.setDoorState(authored,{doorId,state});
      commitMutation(result,{message:result.ok?`${door.name||doorId} → ${state==='open'?'開啟':'關閉'}。`:''});
      return;
    }
    if((action==='apply-cell-material'||action==='clear-cell-material')&&selection?.kind==='cell'){
      const input=$('selectionActions').querySelector('[data-cell-material-input]');
      const material=action==='clear-cell-material'?'':(input?.value??'');
      const result=M.setCellMaterial(authored,{x:selection.x,y:selection.y,z:selection.z,material});
      const display=typeof material==='string'&&material.trim()?materialDisplay(material.trim()):'未設定';
      commitMutation(result,{message:result.ok?`材質已更新為：${display}。`:''});
      return;
    }
    if(!entry)return;
    if(action==='rotate-furniture'&&entry.type==='furniture'){
      const orientation=button.dataset.orientation;
      const result=M.rotateFurniture(authored,{furnitureId:entry.id,orientation});
      commitMutation(result,{message:result.ok?`已將 ${entry.entity.name||entry.id} 旋轉為 ${ORIENTATION_LABELS[orientation]||orientation}（${orientation}）。`:'',select:result.ok?{type:'furniture',id:entry.id}:null});
      return;
    }
    if(action==='arm-furniture-placement'&&entry.type==='furniture'){const active=selectedTool==='furniture'&&selectedFurnitureId===entry.id;selectedFurnitureId=entry.id;selectedTool=active?'select':'furniture';clearOperationState();setMessage(active?'家具放置已停止。':'家具放置已啟用；點擊地圖決定新位置。');render();return;}
    if(action==='duplicate-furniture'&&entry.type==='furniture'){beginOperation({kind:'duplicate-furniture',furnitureId:entry.id},'複製家具：下一次點擊決定新副本位置。');return;}
    if(action==='delete-furniture'&&entry.type==='furniture'){deleteSelectedFurniture(entry.id);return;}
    if(action==='move-object'&&(entry.type==='object'||entry.type==='source')){beginOperation({kind:'move-object',entityType:entry.type,entityId:entry.id},'移動物件：下一次點擊決定新位置。');return;}
    if(action==='delete-object'&&entry.type==='object'&&typeof M.deleteOrdinaryObject==='function'){deleteSelectedObject(entry.id);return;}
    if(action==='move-resident'&&entry.type==='resident'){
      const options=M.listResidentFreePostures(authored,entry.id);
      const current=entry.entity.initial?.posture?.kind;
      const postureKind=options.some(item=>item.kind===current)?current:(options[0]?.kind||'');
      const binding=M.residentBinding(authored,entry.id);
      beginOperation({kind:'move-resident',residentId:entry.id,postureKind},binding?.bound?'移動居民：請選擇自由姿勢；點擊新位置時會解除目前家具／座位綁定。':'移動居民：請選擇自由姿勢後點擊新位置。');
      return;
    }
    if(action==='rebind-resident-slot'&&entry.type==='resident'){beginOperation({kind:'rebind-resident-slot',residentId:entry.id,slotId:'',postureKind:''},'請明確選擇家具位置與姿勢。');return;}
  });
  $('selectionActions').addEventListener('change',event=>{
    const field=event.target.closest('[data-operation-field]');
    if(!field||!['move-resident','rebind-resident-slot'].includes(pendingOperation?.kind))return;
    if(pendingOperation.kind==='rebind-resident-slot'&&field.dataset.operationField==='slotId'){
      pendingOperation={...pendingOperation,slotId:field.value,postureKind:''};
      setMessage('請選擇此家具位置允許的姿勢後套用。');
    }else{
      pendingOperation={...pendingOperation,[field.dataset.operationField]:field.value};
      setMessage(pendingOperation.kind==='move-resident'?'請點擊地圖選擇新的自由位置。':'請確認家具位置與姿勢後套用。');
    }
    operationIssues=[];
    render();
  });
  $('layerPrev').addEventListener('click',()=>navigateLayer(-1));
  $('layerNext').addEventListener('click',()=>navigateLayer(1));
  $('layerSelect').addEventListener('change',event=>setCurrentLayer(Number(event.target.value)));
  $('addLayer').addEventListener('click',addLayer);
  $('deleteLayer').addEventListener('click',deleteCurrentLayer);
  $('importWorld').addEventListener('change',event=>importFile(event.target.files?.[0]));
  $('testWorld').addEventListener('click',testInSimulator);
  $('exportWorld').addEventListener('click',exportWorld);
  $('resetWorld').addEventListener('click',()=>{
    if(isDirty()&&!confirm('放棄尚未匯出的修改並載入預設世界？'))return;
    loadDocument(A.DEFAULT_WORLD_AUTHORING,{clean:true,message:'已重新載入預設世界。'});
  });
  addEventListener('beforeunload',event=>{
    if(allowPreviewNavigation||!isDirty())return;
    event.preventDefault();
    event.returnValue='';
  });

  window.SimWorldEditor={
    getDocument:()=>A.cloneAuthoring(authored),
    getSession:()=>({currentZ,selectedTool,selectedFurnitureId,selection:selection?{...selection}:null,selectedCell:selectionPosition()?{...selectionPosition()}:null,pendingOperation:cloneUi(pendingOperation),operationIssues:cloneUi(operationIssues),lastOperationMeta:cloneUi(lastOperationMeta),dragState:dragState?{furnitureId:dragState.furnitureId,active:dragState.active,target:cloneUi(dragState.target),valid:dragState.valid,preview:cloneUi(dragState.preview),issues:cloneUi(dragState.issues)}:null,dirty:isDirty(),validation:report()}),
    loadDocument:next=>loadDocument(next,{clean:true,message:'測試／API 文件已載入。'}),
    semanticFingerprint:fingerprint,
    getDerivedTopology:(z=currentZ)=>derivedTopology(z),
    selectEntity:(type,id)=>selectSceneEntity(type,id)
  };

  const restorePreview=P.getRestorePreview?.();
  if(restorePreview?.requested){
    if(restorePreview.ok&&restorePreview.authoring){
      loadDocument(restorePreview.authoring,{clean:false,message:'已從編輯器預覽恢復工作稿；這份快照仍視為未匯出修改。'});
    }else{
      const reason=(restorePreview.issues||[]).map(issue=>issue.message||issue.code).join('；')||'找不到可恢復的預覽快照。';
      setMessage(`無法恢復編輯器預覽：${reason}`);
      render();
    }
  }else render();
})();