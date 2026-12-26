(() => {
  const D=window.SimFurnitureDefinitions,H=window.SimHorizontalGeometry,S=window.SimObjectStorageVolume;
  if(S?.VERSION!=='object-storage-volume-v1')throw new Error('World Authoring requires canonical Object Storage Volume.');
  if(!D?.VERSION||!D?.getDefinition||!D?.listDefinitions||!D?.resolveInstance){
    throw new Error('SimFurnitureDefinitions must load before world-authoring.js.');
  }
  if(!H?.deriveHorizontalGeometry)throw new Error('SimHorizontalGeometry must load before world-authoring.js.');
  const VERSION='world-authoring-v16';
  const FURNITURE_CATALOG_VERSION=D.VERSION;
  const CELL_SIZE_METERS=1;
  const pos=(x,y,z=0)=>({x,y,z});
  const boundaryRef=(z,id)=>({z,id});
  function authoredCargoMassKg(item){
    if(item&&Object.prototype.hasOwnProperty.call(item,'meal')){
      const grams=item.meal?.edibleMassGrams;
      return Number.isSafeInteger(grams)&&grams>0?grams/1000:null;
    }
    return Number.isFinite(item?.handling?.massKg)&&item.handling.massKg>0?item.handling.massKg:null;
  }

  function buildDefaultCells(){
    const cells={};
    for(let y=1;y<=6;y++)for(let x=1;x<=10;x++)cells[x+','+y]={terrain:'floor',material:'wood'};
    return cells;
  }

  function buildDefaultBoundaries(){
    const boundaries={};
    for(let x=1;x<=10;x++){
      boundaries['h:'+x+',1']={kind:'wall',material:'stone'};
      boundaries['h:'+x+',7']={kind:'wall',material:'stone'};
    }
    for(let y=1;y<=6;y++){
      boundaries['v:1,'+y]={kind:y===6?'opening':'wall',material:y===6?'wood':'stone'};
      boundaries['v:11,'+y]={kind:'wall',material:'stone'};
    }
    return boundaries;
  }

  function deepFreeze(value){
    if(!value||typeof value!=='object'||Object.isFrozen(value))return value;
    Object.freeze(value);
    for(const child of Object.values(value))deepFreeze(child);
    return value;
  }

  const DEFAULT_WORLD_AUTHORING={
    authoringSchema:VERSION,
    furnitureCatalogVersion:FURNITURE_CATALOG_VERSION,
    id:'mvp-default-house',
    label:'Current MVP Default World',
    scenario:{startDay:1,startMinute:12*60},
    map:{width:12,height:8,cellSizeMeters:CELL_SIZE_METERS,layers:[{z:0,cells:buildDefaultCells(),boundaries:buildDefaultBoundaries()}]},
    structures:{},
    usageAssignments:[],
    claimEligibility:[],
    resourceResponsibilityAssignments:[
      {id:'responsibility:zhen:restock:food',principal:{kind:'agent',id:'zhen'},responsibility:'restock',scope:{resource:'food'}}
    ],
    furniture:{
      diningTable:{id:'diningTable',definitionId:'dining-table',origin:pos(5,2),orientation:'south'},
      chairNW:{id:'chairNW',definitionId:'chair-basic',origin:pos(4,2),orientation:'east',name:'餐椅 A'},
      chairNE:{id:'chairNE',definitionId:'chair-basic',origin:pos(7,2),orientation:'west',name:'餐椅 B'},
      chairSW:{id:'chairSW',definitionId:'chair-basic',origin:pos(4,3),orientation:'east',name:'餐椅 C'},
      chairSE:{id:'chairSE',definitionId:'chair-basic',origin:pos(7,3),orientation:'west',name:'餐椅 D'},
      sofa:{id:'sofa',definitionId:'sofa-basic',origin:pos(9,2),orientation:'south'},
      bed:{id:'bed',definitionId:'double-bed',origin:pos(8,5),orientation:'north'}
    },
    doors:{
      frontDoor:{id:'frontDoor',name:'大門',boundary:boundaryRef(0,'v:1,6'),state:'open'}
    },
    exits:{
      frontExit:{id:'frontExit',name:'大門外',kind:'offMap',boundary:boundaryRef(0,'v:1,6'),access:pos(1,6)}
    },
    entities:{
      objects:{
        bookA:{id:'bookA',placementFootprint:{width:0.22,depth:0.3},name:'一本書',icon:'📖',affordances:['read'],portable:true,handling:{carryGeometry:{width:.22,height:.04,length:.30},handsRequired:1},position:pos(5,2),supportId:'diningTable',interactions:{read:{mode:'supportReach'}}},
        legacyResourceMealTray:{id:'legacyResourceMealTray',placementFootprint:{width:0.3,depth:0.3},resourceContainer:true,name:'舊式資源現成食物',icon:'🍲',roles:['readyFood'],capacity:100,emptyLoad:2.5,preferredResource:'food',contents:{food:68},portable:false,canEatFrom:true,access:1,position:pos(5,2),supportId:'diningTable',restock:{resource:'food',low:18,strategy:'logisticsContainer',sourceRole:'foodReserve'},interactions:{serve:{mode:'supportReach'},eatFrom:{mode:'reach'}}},
        legacyResourcePlateA:{id:'legacyResourcePlateA',placementFootprint:{width:0.3,depth:0.3},resourceContainer:true,name:'舊式資源餐盤 A',icon:'🍽️',roles:['servingDish'],capacity:12,emptyLoad:.35,contents:{},portable:true,handling:{carryGeometry:{width:.30,height:.05,length:.30},handsRequired:1,containment:'open',contentRetention:{tilt:{lowRiskExposure:.10,highRiskExposure:.48},impact:{lowRiskExposure:.16,highRiskExposure:.70},oscillation:{lowRiskExposure:.24,highRiskExposure:.95}}},servingDish:true,canEatFrom:true,position:pos(5,2),supportId:'diningTable',interactions:{eatFrom:{mode:'reach'}}},
        legacyResourcePlateB:{id:'legacyResourcePlateB',placementFootprint:{width:0.3,depth:0.3},resourceContainer:true,name:'舊式資源餐盤 B',icon:'🍽️',roles:['servingDish'],capacity:12,emptyLoad:.35,contents:{},portable:true,handling:{carryGeometry:{width:.30,height:.05,length:.30},handsRequired:1,containment:'open',contentRetention:{tilt:{lowRiskExposure:.10,highRiskExposure:.48},impact:{lowRiskExposure:.16,highRiskExposure:.70},oscillation:{lowRiskExposure:.24,highRiskExposure:.95}}},servingDish:true,canEatFrom:true,position:pos(6,3),supportId:'diningTable',interactions:{eatFrom:{mode:'reach'}}},
        legacyResourceFoodPantry:{id:'legacyResourceFoodPantry',resourceContainer:true,name:'舊式資源食物櫃',icon:'🗄️',roles:['foodReserve','externalSupplyDestination'],capacity:200,emptyLoad:8,preferredResource:'food',contents:{food:140},portable:false,access:1,position:pos(2,2)},
        legacyResourceBasket:{id:'legacyResourceBasket',placementFootprint:{width:0.55,depth:0.4},resourceContainer:true,name:'舊式資源搬運籃',icon:'🧺',roles:['logisticsContainer'],capacity:55,emptyLoad:.8,contents:{},portable:true,handling:{carryGeometry:{width:.55,height:.30,length:.40},handsRequired:2,containment:'open',contentRetention:{tilt:{lowRiskExposure:.24,highRiskExposure:.78},impact:{lowRiskExposure:.24,highRiskExposure:.82},oscillation:{lowRiskExposure:.36,highRiskExposure:1.25}}},transportResources:['food'],position:pos(3,2),interactions:{pickup:{mode:'occupy'},receive:{mode:'reach'},deposit:{mode:'reach'}}},
        waterBucket:{id:'waterBucket',placementFootprint:{width:0.32,depth:0.32},resourceContainer:true,name:'水桶',icon:'💧',roles:['waterReserve','refillable','drinkSource'],capacity:100,emptyLoad:1.3,preferredResource:'water',contents:{water:72},portable:true,handling:{carryGeometry:{width:.32,height:.35,length:.32},handsRequired:1,containment:'open',contentRetention:{tilt:{lowRiskExposure:.08,highRiskExposure:.44},impact:{lowRiskExposure:.14,highRiskExposure:.64},oscillation:{lowRiskExposure:.20,highRiskExposure:.82}}},canDrinkFrom:true,drinkPreference:.12,access:1,position:pos(5,5),restock:{resource:'water',low:24,strategy:'carryContainer',sourceRole:'resourceSource'},interactions:{pickup:{mode:'occupy'},drinkFrom:{mode:'reach'}}},
        cupA:{id:'cupA',placementFootprint:{width:0.1,depth:0.1},resourceContainer:true,name:'白色杯子',icon:'🥛',roles:['drinkVessel'],capacity:35,emptyLoad:.25,contents:{alcohol:20},portable:true,handling:{carryGeometry:{width:.10,height:.12,length:.10},handsRequired:1,containment:'open',contentRetention:{tilt:{lowRiskExposure:.06,highRiskExposure:.34},impact:{lowRiskExposure:.10,highRiskExposure:.52},oscillation:{lowRiskExposure:.14,highRiskExposure:.66}}},canDrinkFrom:true,drinkPreference:.95,position:pos(6,2),supportId:'diningTable'},
        cupB:{id:'cupB',placementFootprint:{width:0.1,depth:0.1},resourceContainer:true,name:'藍色杯子',icon:'🥛',roles:['drinkVessel'],capacity:35,emptyLoad:.25,contents:{},portable:true,handling:{carryGeometry:{width:.10,height:.12,length:.10},handsRequired:1,containment:'open',contentRetention:{tilt:{lowRiskExposure:.06,highRiskExposure:.34},impact:{lowRiskExposure:.10,highRiskExposure:.52},oscillation:{lowRiskExposure:.14,highRiskExposure:.66}}},canDrinkFrom:true,drinkPreference:.95,position:pos(6,3),supportId:'diningTable'},
        alcoholBottle:{id:'alcoholBottle',placementFootprint:{width:0.1,depth:0.1},resourceContainer:true,name:'酒瓶',icon:'🍾',roles:['drinkSource'],capacity:160,emptyLoad:.65,preferredResource:'alcohol',contents:{alcohol:120},portable:true,handling:{carryGeometry:{width:.10,height:.30,length:.10},handsRequired:1,containment:'sealed',contentRetention:{tilt:{lowRiskExposure:.06,highRiskExposure:.34},impact:{lowRiskExposure:.10,highRiskExposure:.52},oscillation:{lowRiskExposure:.14,highRiskExposure:.66}}},canDrinkFrom:true,drinkPreference:.28,position:pos(5,3),supportId:'diningTable'}
      },
      sources:{
        tap:{id:'tap',name:'水龍頭',icon:'🚰',roles:['resourceSource'],resource:'water',infinite:true,position:pos(6,5),interactions:{fill:{mode:'port'}},interactionPorts:[{id:'tap:west',label:'水龍頭左側',position:pos(5,5),edge:'east',affordances:['fill']}]}
      }
    },
    residents:{
      zhen:{id:'zhen',name:'阿真',kind:'human',traits:{alcoholLike:.25,social:.55,careful:.82,animalAffinity:.72,tidiness:.8,cleanliness:.8,readingInterest:.25,exertionSensitivity:.95,recoveryRate:1.05},initial:{facing:'south',needs:{hunger:34,thirst:29,fatigue:41,sleepNeed:34,social:38},wellbeing:{comfort:58,safety:80},status:{intoxication:0},placement:{mode:'exact',node:pos(9,3)},posture:{kind:'standing'}}},
      zhou:{id:'zhou',name:'老周',kind:'human',traits:{alcoholLike:.72,social:.32,careful:.48,animalAffinity:.46,tidiness:.3,cleanliness:.3,readingInterest:.5,exertionSensitivity:1.05,recoveryRate:.95},initial:{facing:'south',needs:{hunger:31,thirst:62,fatigue:46,sleepNeed:40,social:24},wellbeing:{comfort:55,safety:80},status:{intoxication:0},placement:{mode:'exact',node:pos(7,4)},posture:{kind:'standing'}}},
      orange:{id:'orange',name:'橘子',kind:'cat',traits:{curious:.7,careful:.62,social:.78,exertionSensitivity:.90,recoveryRate:1.10},initial:{facing:'south',needs:{hunger:26,thirst:22,fatigue:30,sleepNeed:44,social:28,groomingNeed:75},wellbeing:{comfort:70,safety:82},status:{intoxication:0},placement:{mode:'exact',node:pos(2,6)},posture:{kind:'standing'}}}
    }
  };

  const clone=value=>JSON.parse(JSON.stringify(value));
  const isRecord=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
  const derivedMapFields=new Set(['tiles','rooms','roomRevision']);
  const derivedCellFields=new Set(['walkable','crawlOnly','roomId','furnitureIds']);
  const STRUCTURALLY_OPEN_TERRAINS=new Set(['floor']);
  const furnitureInstanceFields=new Set(['id','definitionId','origin','orientation','name']);
  const FURNITURE_ORIENTATIONS=new Set(D.ORIENTATIONS||[]);
  const AGENT_FACING_DIRECTIONS=Object.freeze(['north','northEast','east','southEast','south','southWest','west','northWest']);
  const AGENT_FACING_DIRECTION_SET=new Set(AGENT_FACING_DIRECTIONS);
  const BOUNDARY_ID_PATTERN=/^([vh]):(-?\d+),(-?\d+)$/;
  const BOUNDARY_KINDS=new Set(['wall','opening']);
  const DOOR_STATES=new Set(['open','closed']);
  const CONTAINMENT_KINDS=new Set(['open','covered','sealed']);
  const RETENTION_DIMENSIONS=Object.freeze(['tilt','impact','oscillation']);
  const STRUCTURE_KINDS=new Set(['stair']);
  const structureFields=new Set(['id','kind','lower','upper','clearanceWidth','clearanceHeight']);

  function boundaryIdBetween(a,b){
    if(!a||!b||(a.z??0)!==(b.z??0)||Math.abs(a.x-b.x)+Math.abs(a.y-b.y)!==1)return null;
    if(a.y===b.y)return 'v:'+Math.max(a.x,b.x)+','+a.y;
    return 'h:'+a.x+','+Math.max(a.y,b.y);
  }
  function layerAt(authoring,z){return (authoring?.map?.layers||[]).find(layer=>layer.z===z)||null;}
  function boundaryAt(authoring,z,boundaryId){return layerAt(authoring,z)?.boundaries?.[boundaryId]||null;}
  function doorsForBoundary(authoring,z,boundaryId){return Object.values(authoring?.doors||{}).filter(door=>door?.boundary?.z===z&&door?.boundary?.id===boundaryId);}
  function boundaryPassable(authoring,z,boundaryId){
    const boundary=boundaryAt(authoring,z,boundaryId);
    if(!boundary)return true;
    if(boundary.kind==='wall')return false;
    if(boundary.kind!=='opening')return false;
    return doorsForBoundary(authoring,z,boundaryId).every(door=>door.state==='open');
  }
  function boundaryTouchesCell(boundaryId,position){
    const match=BOUNDARY_ID_PATTERN.exec(String(boundaryId||''));if(!match||!position)return false;
    const orientation=match[1],x=Number(match[2]),y=Number(match[3]);
    return orientation==='v'?position.y===y&&(position.x===x-1||position.x===x):position.x===x&&(position.y===y-1||position.y===y);
  }

  function resolveFurnitureInstance(instance){
    return D.resolveInstance(instance);
  }
  function listFurnitureDefinitions(){
    return D.listDefinitions();
  }
  function resolvedFurnitureMap(authoring){
    const out={};
    for(const [key,instance] of Object.entries(authoring?.furniture||{})){
      if(!isRecord(instance)||!D.getDefinition(instance.definitionId))continue;
      try{out[key]=resolveFurnitureInstance(instance);}catch{}
    }
    return out;
  }

  function authoringIssue(code,path,message,data={}){
    return {code,path,message,...data};
  }
  const samePosition=(a,b)=>!!a&&!!b&&a.x===b.x&&a.y===b.y&&a.z===b.z;

  function validateAuthoring(authoring){
    const errors=[];
    if(!isRecord(authoring)){
      return {ok:false,errors:[authoringIssue('authoring_document_invalid','document','Authoring document must be an object.')]};
    }
    if(authoring.authoringSchema!==VERSION){
      errors.push(authoringIssue('authoring_schema_unsupported','authoringSchema',`Expected ${VERSION}; received ${String(authoring.authoringSchema)}.`));
    }
    if(authoring.furnitureCatalogVersion!==FURNITURE_CATALOG_VERSION){
      errors.push(authoringIssue('authoring_furniture_catalog_unsupported','furnitureCatalogVersion',`Expected ${FURNITURE_CATALOG_VERSION}; received ${String(authoring.furnitureCatalogVersion)}.`));
    }

    const map=authoring.map;
    const width=map?.width,height=map?.height;
    if(!Number.isInteger(width)||width<=0)errors.push(authoringIssue('authoring_width_invalid','map.width','map.width must be a positive integer.'));
    if(!Number.isInteger(height)||height<=0)errors.push(authoringIssue('authoring_height_invalid','map.height','map.height must be a positive integer.'));
    if(Number(map?.cellSizeMeters)!==CELL_SIZE_METERS)errors.push(authoringIssue('authoring_cell_size_invalid','map.cellSizeMeters','map.cellSizeMeters must equal '+CELL_SIZE_METERS+' for '+VERSION+'.'));
    if(isRecord(map)){
      for(const field of derivedMapFields)if(Object.prototype.hasOwnProperty.call(map,field)){
        errors.push(authoringIssue('authoring_derived_map_field',`map.${field}`,`Derived runtime field map.${field} must not be persisted in canonical authoring.`));
      }
    }

    const layers=map?.layers;
    const layerZs=new Set();
    if(!Array.isArray(layers)||layers.length===0){
      errors.push(authoringIssue('authoring_layers_invalid','map.layers','map.layers must contain at least one authored Z-level.'));
    }else{
      for(let i=0;i<layers.length;i++){
        const layer=layers[i],path=`map.layers[${i}]`;
        if(!isRecord(layer)){
          errors.push(authoringIssue('authoring_layer_invalid',path,'Each map layer must be an object.'));
          continue;
        }
        if(!Number.isInteger(layer.z)){
          errors.push(authoringIssue('authoring_layer_z_invalid',`${path}.z`,'Layer z must be an integer.'));
        }else if(layerZs.has(layer.z)){
          errors.push(authoringIssue('authoring_layer_z_duplicate',`${path}.z`,`Layer z=${layer.z} is duplicated.`,{z:layer.z}));
        }else layerZs.add(layer.z);

        if(!isRecord(layer.cells)){
          errors.push(authoringIssue('authoring_layer_cells_invalid',`${path}.cells`,'Layer cells must be an object keyed by "x,y".'));
          continue;
        }
        for(const [cellId,cell] of Object.entries(layer.cells)){
          const match=/^(-?\d+),(-?\d+)$/.exec(cellId);
          const cellPath=`${path}.cells[${JSON.stringify(cellId)}]`;
          if(!match){
            errors.push(authoringIssue('authoring_cell_id_invalid',cellPath,`Invalid authored cell id: ${cellId}`));
            continue;
          }
          const x=Number(match[1]),y=Number(match[2]);
          if(Number.isInteger(width)&&Number.isInteger(height)&&(x<0||y<0||x>=width||y>=height)){
            errors.push(authoringIssue('authoring_cell_out_of_bounds',cellPath,`Cell ${cellId} is outside ${width}×${height} map bounds.`,{x,y,z:layer.z}));
          }
          if(!isRecord(cell)){
            errors.push(authoringIssue('authoring_cell_invalid',cellPath,'Authored cell must be an object.'));
            continue;
          }
          if(typeof cell.terrain!=='string'||!cell.terrain){
            errors.push(authoringIssue('authoring_cell_terrain_missing',`${cellPath}.terrain`,'Authored cell terrain must be a non-empty string.'));
          }
          if(cell.terrain==='wall'||cell.terrain==='doorway')errors.push(authoringIssue('authoring_boundary_terrain_legacy',`${cellPath}.terrain`,'Walls and openings belong to layer boundaries in '+VERSION+'.'));
          for(const field of derivedCellFields)if(Object.prototype.hasOwnProperty.call(cell,field)){
            errors.push(authoringIssue('authoring_derived_cell_field',`${cellPath}.${field}`,`Derived runtime field ${field} must not be persisted in canonical authoring.`));
          }
        }

        if(!isRecord(layer.boundaries)){
          errors.push(authoringIssue('authoring_layer_boundaries_invalid',`${path}.boundaries`,'Each map layer must contain a boundaries object.'));
        }else{
          for(const [boundaryId,boundary] of Object.entries(layer.boundaries)){
            const boundaryPath=`${path}.boundaries[${JSON.stringify(boundaryId)}]`,match=BOUNDARY_ID_PATTERN.exec(boundaryId);
            if(!match){errors.push(authoringIssue('authoring_boundary_id_invalid',boundaryPath,'Invalid boundary id: '+boundaryId));continue;}
            const orientation=match[1],bx=Number(match[2]),by=Number(match[3]);
            const inRange=Number.isInteger(width)&&Number.isInteger(height)&&(orientation==='v'?(bx>=0&&bx<=width&&by>=0&&by<height):(bx>=0&&bx<width&&by>=0&&by<=height));
            if(!inRange)errors.push(authoringIssue('authoring_boundary_out_of_bounds',boundaryPath,'Boundary '+boundaryId+' is outside the authored grid.',{boundaryId,z:layer.z}));
            if(!isRecord(boundary)||!BOUNDARY_KINDS.has(boundary.kind)){errors.push(authoringIssue('authoring_boundary_kind_invalid',boundaryPath+'.kind','Boundary kind must be wall or opening.'));continue;}
            if(boundary.material!==undefined&&(typeof boundary.material!=='string'||!boundary.material.trim()))errors.push(authoringIssue('authoring_boundary_material_invalid',boundaryPath+'.material','Boundary material must be a non-empty string when provided.'));
            for(const field of ['thickness','height','clearanceWidth','clearanceHeight']){
              const value=boundary[field];
              if(value!==undefined&&(!Number.isFinite(Number(value))||Number(value)<=0))errors.push(authoringIssue('authoring_boundary_metric_invalid',boundaryPath+'.'+field,'Boundary '+field+' must be a positive SI-meter value.',{boundaryId,field}));
            }
          }
        }
      }
    }

    function validatePosition(position,path){
      if(!isRecord(position)){
        errors.push(authoringIssue('authoring_position_invalid',path,'Position must be an object containing integer x / y / z.'));
        return;
      }
      const z=position.z;
      if(!Number.isInteger(position.x)||!Number.isInteger(position.y)||!Number.isInteger(z)){
        errors.push(authoringIssue('authoring_position_coordinate_invalid',path,'Position x / y / z must all be integers.'));
        return;
      }
      if(Number.isInteger(width)&&Number.isInteger(height)&&(position.x<0||position.y<0||position.x>=width||position.y>=height)){
        errors.push(authoringIssue('authoring_position_out_of_bounds',path,`Position (${position.x},${position.y},${z}) is outside map bounds.`,{x:position.x,y:position.y,z}));
      }
      if(!layerZs.has(z)){
        errors.push(authoringIssue('authoring_position_layer_missing',path,`Position references missing Z-level ${z}.`,{z}));
      }
    }

    if(!isRecord(authoring.structures))errors.push(authoringIssue('authoring_structures_invalid','structures','structures must be an object.'));
    for(const [key,structure] of Object.entries(authoring.structures||{})){
      const basePath=`structures.${key}`;
      if(!isRecord(structure)){errors.push(authoringIssue('authoring_structure_invalid',basePath,'Structure entry must be an object.'));continue;}
      if(structure.id!==key)errors.push(authoringIssue('authoring_structure_id_mismatch',basePath+'.id','Structure key '+key+' does not match id '+String(structure.id)+'.'));
      if(!STRUCTURE_KINDS.has(structure.kind))errors.push(authoringIssue('authoring_structure_kind_invalid',basePath+'.kind','Current Structure kind must be stair.'));
      validatePosition(structure.lower,basePath+'.lower');
      validatePosition(structure.upper,basePath+'.upper');
      if(isRecord(structure.lower)&&isRecord(structure.upper)
        &&Number.isInteger(structure.lower.z)&&Number.isInteger(structure.upper.z)){
        if(samePosition(structure.lower,structure.upper))errors.push(authoringIssue('authoring_structure_endpoints_same',basePath,'Structure lower and upper endpoints must be different.'));
        if(structure.lower.z>=structure.upper.z)errors.push(authoringIssue('authoring_structure_vertical_order_invalid',basePath,'Structure lower.z must be below upper.z.'));
      }
      for(const field of ['clearanceWidth','clearanceHeight']){
        const value=structure[field];
        if(value!==undefined&&(!Number.isFinite(Number(value))||Number(value)<=0))errors.push(authoringIssue('authoring_structure_metric_invalid',basePath+'.'+field,'Structure '+field+' must be a positive SI-meter value.',{structureId:key,field}));
      }
      for(const field of Object.keys(structure))if(!structureFields.has(field)){
        errors.push(authoringIssue('authoring_structure_field_unsupported',basePath+'.'+field,'Structure field '+field+' is not part of compact '+VERSION+' Structure truth.',{structureId:key,field}));
      }
    }

    const slotIds=new Map();
    const resolvedFurniture={};
    for(const [key,instance] of Object.entries(authoring.furniture||{})){
      const basePath=`furniture.${key}`;
      if(!isRecord(instance)){
        errors.push(authoringIssue('authoring_furniture_invalid',basePath,'Furniture Instance must be an object.'));
        continue;
      }
      if(instance.id!==key)errors.push(authoringIssue('authoring_furniture_id_mismatch',`${basePath}.id`,`Furniture key ${key} does not match id ${String(instance.id)}.`));
      if(typeof instance.definitionId!=='string'||!instance.definitionId){
        errors.push(authoringIssue('authoring_furniture_definition_id_invalid',`${basePath}.definitionId`,'Furniture Instance definitionId must be a non-empty string.'));
      }else if(!D.getDefinition(instance.definitionId)){
        errors.push(authoringIssue('authoring_furniture_definition_missing',`${basePath}.definitionId`,`Furniture Definition ${instance.definitionId} does not exist.`,{definitionId:instance.definitionId}));
      }
      validatePosition(instance.origin,`${basePath}.origin`);
      if(!FURNITURE_ORIENTATIONS.has(instance.orientation)){
        errors.push(authoringIssue('authoring_furniture_orientation_invalid',`${basePath}.orientation`,'Furniture Instance orientation must be north / east / south / west.',{orientation:instance.orientation}));
      }
      if(instance.name!==undefined&&(typeof instance.name!=='string'||!instance.name.trim())){
        errors.push(authoringIssue('authoring_furniture_name_invalid',`${basePath}.name`,'Optional Furniture Instance name must be a non-empty string.'));
      }
      for(const field of Object.keys(instance))if(!furnitureInstanceFields.has(field)){
        errors.push(authoringIssue('authoring_furniture_instance_field_unsupported',`${basePath}.${field}`,`Furniture Instance field ${field} is not part of compact ${VERSION} ownership.`,{field}));
      }
      if(!D.getDefinition(instance.definitionId)||!isRecord(instance.origin)||!Number.isInteger(instance.origin.x)||!Number.isInteger(instance.origin.y)||!Number.isInteger(instance.origin.z)||!FURNITURE_ORIENTATIONS.has(instance.orientation))continue;
      let furniture;
      try{furniture=resolveFurnitureInstance(instance);}
      catch(error){
        errors.push(authoringIssue(error.code||'authoring_furniture_resolution_failed',basePath,error.message||String(error)));
        continue;
      }
      resolvedFurniture[key]=furniture;
      for(let i=0;i<(furniture.footprint||[]).length;i++)validatePosition(furniture.footprint[i],`${basePath}.resolvedFootprint[${i}]`);
      if(furniture.displayAt)validatePosition(furniture.displayAt,`${basePath}.resolvedDisplayAt`);
      for(let i=0;i<(furniture.slots||[]).length;i++){
        const slot=furniture.slots[i],slotPath=`${basePath}.resolvedSlots[${i}]`;
        validatePosition(slot.position,`${slotPath}.position`);
        const paths=slotIds.get(slot.id)||[];
        paths.push(slotPath);
        slotIds.set(slot.id,paths);
      }
    }
    for(const [slotId,paths] of slotIds)if(paths.length>1){
      errors.push(authoringIssue('authoring_slot_id_duplicate',paths[1],`Derived Furniture slot id ${slotId} is duplicated.`,{slotId,count:paths.length}));
    }

    const validateUsageTarget=(target,path,{slotOnly=false}={})=>{
      if(!isRecord(target)){errors.push(authoringIssue('authoring_usage_target_invalid',path,'Usage target must be a TargetRef object.'));return false;}
      if(target.kind==='slot'){
        const paths=slotIds.get(target.id)||[];
        if(paths.length!==1){errors.push(authoringIssue(paths.length?'authoring_usage_target_ambiguous':'authoring_usage_target_missing',path,`Usage Slot target ${String(target.id)} must resolve to exactly one Slot.`,{targetId:target.id,count:paths.length}));return false;}
        return true;
      }
      if(!slotOnly&&target.kind==='furniture'){
        if(!authoring.furniture?.[target.id]){errors.push(authoringIssue('authoring_usage_target_missing',path,`Usage Furniture target ${String(target.id)} does not exist.`,{targetId:target.id}));return false;}
        return true;
      }
      errors.push(authoringIssue('authoring_usage_target_kind_invalid',path,slotOnly?'Current claim eligibility target must be Slot.':'Usage target kind must be furniture or slot.',{kind:target.kind}));return false;
    };
    const assignmentIds=new Set(),assignmentSemantics=new Set();
    if(authoring.usageAssignments!==undefined&&!Array.isArray(authoring.usageAssignments))errors.push(authoringIssue('authoring_usage_assignments_invalid','usageAssignments','usageAssignments must be an array when present.'));
    for(let i=0;i<(authoring.usageAssignments||[]).length;i++){
      const relation=authoring.usageAssignments[i],path=`usageAssignments[${i}]`;
      if(!isRecord(relation)){errors.push(authoringIssue('authoring_usage_assignment_invalid',path,'Usage Assignment must be an object.'));continue;}
      if(typeof relation.id!=='string'||!relation.id)errors.push(authoringIssue('authoring_usage_relation_id_invalid',path+'.id','Usage Assignment id must be a non-empty string.'));
      else if(assignmentIds.has(relation.id))errors.push(authoringIssue('authoring_usage_relation_id_duplicate',path+'.id',`Usage Assignment id ${relation.id} is duplicated.`,{id:relation.id}));else assignmentIds.add(relation.id);
      const principal=relation.principal;
      if(!isRecord(principal)||principal.kind!=='agent'||typeof principal.id!=='string'||!authoring.residents?.[principal.id])errors.push(authoringIssue('authoring_usage_principal_invalid',path+'.principal','First-slice Usage Assignment principal must reference an existing Agent.',{principal:clone(principal)}));
      if(relation.activity!=='sleep')errors.push(authoringIssue('authoring_usage_activity_invalid',path+'.activity','First-slice Usage Assignment activity must be sleep.',{activity:relation.activity}));
      const targetOk=validateUsageTarget(relation.target,path+'.target');
      if(isRecord(principal)&&principal.kind==='agent'&&typeof principal.id==='string'&&relation.activity==='sleep'&&targetOk){
        const semantic=`${principal.id}|sleep|${relation.target.kind}:${relation.target.id}`;
        if(assignmentSemantics.has(semantic))errors.push(authoringIssue('authoring_usage_assignment_duplicate',path,'Exact duplicate Usage Assignment is not allowed.',{semantic}));else assignmentSemantics.add(semantic);
      }
    }
    const eligibilityIds=new Set(),eligibilitySemantics=new Set();
    if(authoring.claimEligibility!==undefined&&!Array.isArray(authoring.claimEligibility))errors.push(authoringIssue('authoring_claim_eligibility_invalid','claimEligibility','claimEligibility must be an array when present.'));
    for(let i=0;i<(authoring.claimEligibility||[]).length;i++){
      const relation=authoring.claimEligibility[i],path=`claimEligibility[${i}]`;
      if(!isRecord(relation)){errors.push(authoringIssue('authoring_claim_eligibility_relation_invalid',path,'Claim eligibility must be an object.'));continue;}
      if(typeof relation.id!=='string'||!relation.id)errors.push(authoringIssue('authoring_usage_relation_id_invalid',path+'.id','Claim eligibility id must be a non-empty string.'));
      else if(eligibilityIds.has(relation.id))errors.push(authoringIssue('authoring_usage_relation_id_duplicate',path+'.id',`Claim eligibility id ${relation.id} is duplicated.`,{id:relation.id}));else eligibilityIds.add(relation.id);
      if(relation.activity!=='sleep')errors.push(authoringIssue('authoring_usage_activity_invalid',path+'.activity','First-slice claim eligibility activity must be sleep.',{activity:relation.activity}));
      const targetOk=validateUsageTarget(relation.target,path+'.target',{slotOnly:true});
      if(relation.activity==='sleep'&&targetOk){const semantic=`sleep|${relation.target.kind}:${relation.target.id}`;if(eligibilitySemantics.has(semantic))errors.push(authoringIssue('authoring_claim_eligibility_duplicate',path,'Exact duplicate claim eligibility relation is not allowed.',{semantic}));else eligibilitySemantics.add(semantic);}
    }
    const responsibilityIds=new Set(),responsibilitySemantics=new Set();
    if(authoring.resourceResponsibilityAssignments!==undefined&&!Array.isArray(authoring.resourceResponsibilityAssignments))errors.push(authoringIssue('authoring_resource_responsibilities_invalid','resourceResponsibilityAssignments','resourceResponsibilityAssignments must be an array when present.'));
    for(let i=0;i<(authoring.resourceResponsibilityAssignments||[]).length;i++){
      const relation=authoring.resourceResponsibilityAssignments[i],path=`resourceResponsibilityAssignments[${i}]`;
      if(!isRecord(relation)){errors.push(authoringIssue('authoring_resource_responsibility_invalid',path,'Resource Responsibility Assignment must be an object.'));continue;}
      if(typeof relation.id!=='string'||!relation.id.trim())errors.push(authoringIssue('authoring_resource_responsibility_id_invalid',path+'.id','Resource Responsibility Assignment id must be a non-empty string.'));
      else if(responsibilityIds.has(relation.id))errors.push(authoringIssue('authoring_resource_responsibility_id_duplicate',path+'.id',`Resource Responsibility Assignment id ${relation.id} is duplicated.`,{id:relation.id}));else responsibilityIds.add(relation.id);
      const principal=relation.principal;
      if(!isRecord(principal)||principal.kind!=='agent'||typeof principal.id!=='string'||!authoring.residents?.[principal.id])errors.push(authoringIssue('authoring_resource_responsibility_principal_invalid',path+'.principal','Resource Responsibility principal must reference an existing Agent.',{principal:clone(principal)}));
      if(relation.responsibility!=='restock')errors.push(authoringIssue('authoring_resource_responsibility_kind_invalid',path+'.responsibility','Standing Responsibility v1 only supports restock.',{responsibility:relation.responsibility}));
      const resource=relation.scope?.resource;
      if(!isRecord(relation.scope)||typeof resource!=='string'||!resource.trim())errors.push(authoringIssue('authoring_resource_responsibility_scope_invalid',path+'.scope','Standing Responsibility v1 scope must contain a non-empty resource id.'));
      if(isRecord(principal)&&principal.kind==='agent'&&typeof principal.id==='string'&&relation.responsibility==='restock'&&typeof resource==='string'&&resource.trim()){
        const semantic=`${principal.id}|restock|${resource}`;
        if(responsibilitySemantics.has(semantic))errors.push(authoringIssue('authoring_resource_responsibility_duplicate',path,'Exact duplicate Resource Responsibility Assignment is not allowed.',{semantic}));else responsibilitySemantics.add(semantic);
      }
    }
    const resolvedSolids=Object.values(resolvedFurniture).flatMap(f=>f.spatial?.solids||[]);
    for(const layer of authoring.map?.layers||[])for(const [cellId,authoredCell] of Object.entries(layer.cells||{})){
      if(authoredCell?.terrain!=='floor')continue;
      const [x,y]=cellId.split(',').map(Number),analysis=D.analyzeFloorTile(resolvedSolids,x,y,layer.z);
      if(analysis.regionCount>1)errors.push(authoringIssue(
        'authoring_furniture_floor_multiregion_unsupported',
        `map.layers[z=${layer.z}].cells.${cellId}`,
        `Furniture geometry splits floor cell ${cellId} at z=${layer.z} into ${analysis.regionCount} disconnected regions; current single-floor-node model cannot represent it.`,
        {x,y,z:layer.z,regionCount:analysis.regionCount}
      ));
    }

    const objects=authoring.entities?.objects||{},sourceEntries=authoring.entities?.sources||{};
    for(const [key,object] of Object.entries(objects)){
      const basePath=`entities.objects.${key}`;
      if(resolvedFurniture[key])errors.push(authoringIssue('authoring_object_id_collision',basePath+'.id','Object id must not collide with Furniture id.'));

      if(!isRecord(object)){errors.push(authoringIssue('authoring_object_invalid',basePath,'Object entry must be an object.'));continue;}
      if(object.id!==key)errors.push(authoringIssue('authoring_object_id_mismatch',`${basePath}.id`,`Object key ${key} does not match id ${String(object.id)}.`));
      const affordances=object.affordances;
      if(affordances!==undefined){
        if(!Array.isArray(affordances)||affordances.some(value=>typeof value!=='string'||!value.trim()))errors.push(authoringIssue('authoring_object_affordances_invalid',`${basePath}.affordances`,'Object affordances must be an array of non-empty strings when provided.'));
        else if(new Set(affordances).size!==affordances.length)errors.push(authoringIssue('authoring_object_affordances_duplicate',`${basePath}.affordances`,'Object affordances must not contain duplicates.'));
      }
      if(object.containedBy!==undefined){
        if(typeof object.containedBy!=='string'||!object.containedBy.trim())errors.push(authoringIssue('authoring_object_contained_by_invalid',`${basePath}.containedBy`,'Object containedBy must be a non-empty Furniture or Object id.'));
        else{
          const furniture=resolvedFurniture[object.containedBy],target=objects[object.containedBy];
          if(furniture&&target)errors.push(authoringIssue('authoring_object_container_ambiguous',`${basePath}.containedBy`,'Containment target matches both Furniture and Object.'));
          else if(!furniture&&!target)errors.push(authoringIssue('authoring_object_container_missing',`${basePath}.containedBy`,`Object containedBy ${object.containedBy} does not exist.`,{containedBy:object.containedBy}));
          else if(furniture?.objectContainment!==true&&target?.objectContainment!==true)errors.push(authoringIssue('authoring_object_container_capability_missing',`${basePath}.containedBy`,`Target ${object.containedBy} does not support Object containment.`,{containedBy:object.containedBy}));
          if(target){
            if(object.id===target.id)errors.push(authoringIssue('authoring_object_container_self',`${basePath}.containedBy`,'Object cannot contain itself.'));
            if(object.objectContainment===true||object.resourceContainer===true)errors.push(authoringIssue('authoring_object_cargo_kind_unsupported',`${basePath}.containedBy`,'Movable Object containment v1 only supports ordinary, non-container Object cargo.'));
            if(authoredCargoMassKg(object)===null)errors.push(authoringIssue('authoring_object_cargo_mass_invalid',`${basePath}.handling.massKg`,'Contained ordinary Object requires positive canonical cargo mass.'));
          }
        }
        if(object.position!==undefined)errors.push(authoringIssue('authoring_contained_object_position_conflict',`${basePath}.position`,'Contained Object must not define its own canonical position.'));
        if(object.supportId!==undefined)errors.push(authoringIssue('authoring_contained_object_support_conflict',`${basePath}.supportId`,'Contained Object must not also define supportId.'));
      }else if(!object.position)errors.push(authoringIssue('authoring_object_position_missing',`${basePath}.position`,'Free / Supported Object must define a canonical position.'));
      else validatePosition(object.position,`${basePath}.position`);
      if(object.interactions!==undefined&&!isRecord(object.interactions))errors.push(authoringIssue('authoring_object_interactions_invalid',`${basePath}.interactions`,'Object interactions must be an object when provided.'));
      else for(const [affordance,rule] of Object.entries(object.interactions||{}))if(!isRecord(rule)||!['supportReach','reach','occupy'].includes(rule.mode))errors.push(authoringIssue('authoring_object_interaction_invalid',`${basePath}.interactions.${affordance}`,'Object interaction mode must be supportReach, reach, or occupy.'));
      if(object.portable===true){
        const handling=object.handling,geometry=handling?.carryGeometry;
        if(!isRecord(handling))errors.push(authoringIssue('authoring_object_handling_missing',`${basePath}.handling`,'Portable Object must define handling.'));
        else{
          if(!isRecord(geometry))errors.push(authoringIssue('authoring_object_carry_geometry_invalid',`${basePath}.handling.carryGeometry`,'Portable Object handling must define carryGeometry.'));
          else for(const axis of ['width','height','length']){
            const value=geometry[axis];
            if(!Number.isFinite(Number(value))||Number(value)<=0)errors.push(authoringIssue('authoring_object_carry_geometry_invalid',`${basePath}.handling.carryGeometry.${axis}`,`Object carryGeometry.${axis} must be a positive number.`));
          }
          if(!Number.isInteger(handling.handsRequired)||handling.handsRequired<0)errors.push(authoringIssue('authoring_object_hands_required_invalid',`${basePath}.handling.handsRequired`,'Portable Object handsRequired must be a non-negative integer.'));
        }
      }
      if(object.placementFootprint!==undefined&&!window.SimSurfacePlacement.validPlacementFootprint(object))
        errors.push(authoringIssue('authoring_object_placement_footprint_invalid',basePath+'.placementFootprint','placementFootprint must contain finite positive width and depth in meters.'));
      if(object.handling?.massKg!==undefined&&(!Number.isFinite(object.handling.massKg)||object.handling.massKg<=0))errors.push(authoringIssue('authoring_object_mass_invalid',`${basePath}.handling.massKg`,'Object handling.massKg must be positive and finite.'));
      if(object.physicalVolumeCubicMeters!==undefined&&(!S.positive(object.physicalVolumeCubicMeters)||object.ingredient!==undefined||object.meal!==undefined))
        errors.push(authoringIssue('authoring_object_physical_volume_invalid',basePath+'.physicalVolumeCubicMeters','Explicit physical volume is only valid for an ordinary Object.'));
      if(object.containedBy!==undefined){
        try{S.physicalVolumeCubicMeters(object);}catch(error){errors.push(authoringIssue('authoring_object_physical_volume_missing',basePath+'.containedBy',error.message));}
      }
      if(object.objectContainment===true){
        const storage=object.objectStorage;
        if(object.portable!==true)errors.push(authoringIssue('authoring_object_container_not_portable',basePath+'.portable','Movable Object container must be portable.'));
        try{S.storageOf(object);}catch(error){errors.push(authoringIssue('authoring_object_storage_capacity_invalid',basePath+'.objectStorage',error.message));}
        if(object.resourceContainer!==true&&(!Number.isFinite(object.handling?.massKg)||object.handling.massKg<=0))errors.push(authoringIssue('authoring_object_container_mass_invalid',basePath+'.handling.massKg','Non-Resource movable container requires positive own massKg.'));
      }else if(object.objectStorage!==undefined)errors.push(authoringIssue('authoring_object_storage_capability_missing',basePath+'.objectStorage','objectStorage requires objectContainment:true.'));
      if(object.resourceContainer===true){
        if(!isRecord(object.contents))errors.push(authoringIssue('authoring_resource_container_contents_invalid',`${basePath}.contents`,'Resource-container Object must define contents as an object.'));
        if(!Number.isFinite(Number(object.capacity))||Number(object.capacity)<0)errors.push(authoringIssue('authoring_resource_container_capacity_invalid',`${basePath}.capacity`,'Resource-container Object capacity must be a non-negative finite number.'));
        if(!Number.isFinite(Number(object.emptyLoad))||Number(object.emptyLoad)<0)errors.push(authoringIssue('authoring_resource_container_empty_load_invalid',`${basePath}.emptyLoad`,'Resource-container Object emptyLoad must be a non-negative finite number.'));
        if(object.portable===true){
          const handling=object.handling;
          if(!CONTAINMENT_KINDS.has(handling?.containment))errors.push(authoringIssue('authoring_resource_container_containment_invalid',`${basePath}.handling.containment`,'Portable resource-container Object containment must be open, covered, or sealed.'));
          const retention=handling?.contentRetention;
          if(!isRecord(retention))errors.push(authoringIssue('authoring_resource_container_content_retention_invalid',`${basePath}.handling.contentRetention`,'Portable resource-container Object handling must define contentRetention.'));
          else for(const dimension of RETENTION_DIMENSIONS){
            const band=retention[dimension],path=`${basePath}.handling.contentRetention.${dimension}`;
            if(!isRecord(band)){errors.push(authoringIssue('authoring_resource_container_content_retention_invalid',path,`Resource-container Object contentRetention.${dimension} must define lowRiskExposure and highRiskExposure calibration anchors.`));continue;}
            const low=Number(band.lowRiskExposure),high=Number(band.highRiskExposure);
            if(!Number.isFinite(low)||low<=0)errors.push(authoringIssue('authoring_resource_container_content_retention_invalid',`${path}.lowRiskExposure`,`Resource-container Object contentRetention.${dimension}.lowRiskExposure must be a positive finite number.`));
            if(!Number.isFinite(high)||high<=low)errors.push(authoringIssue('authoring_resource_container_content_retention_invalid',`${path}.highRiskExposure`,`Resource-container Object contentRetention.${dimension}.highRiskExposure must be finite and greater than lowRiskExposure.`));
          }
        }
      }else{
        for(const field of ['contents','capacity','emptyLoad'])if(object[field]!==undefined)errors.push(authoringIssue('authoring_resource_container_capability_missing',`${basePath}.${field}`,`Object ${key} defines resource-container field ${field} without resourceContainer:true.`,{objectId:key,field}));
      }
      for(let i=0;i<(object.interactionPorts||[]).length;i++)if(object.interactionPorts[i]?.position)validatePosition(object.interactionPorts[i].position,`${basePath}.interactionPorts[${i}].position`);
      if(object.supportId){
        const support=resolvedFurniture[object.supportId];
        if(!support)errors.push(authoringIssue('authoring_object_support_missing',`${basePath}.supportId`,`Object supportId ${object.supportId} does not exist.`,{supportId:object.supportId}));
        else if(object.position&&!((support.footprint||[]).some(p=>samePosition(p,object.position))))errors.push(authoringIssue('authoring_object_support_position_mismatch',`${basePath}.position`,`Object ${key} is positioned outside support ${object.supportId} footprint.`,{objectId:key,supportId:object.supportId}));
      }
    }
    // Validate fixed Furniture and portable Object against one direct-child volume rule.
    const allStorage=[...Object.entries(objects).filter(([,entity])=>entity?.objectContainment===true),
      ...Object.entries(resolvedFurniture).filter(([,entity])=>entity?.objectContainment===true)];
    for(const [id,container] of allStorage){
      try{
        const status=S.storageStatus({objects,furniture:resolvedFurniture},container);
        if(!status.withinCapacity)errors.push(authoringIssue('authoring_object_storage_capacity_exceeded',
          objects[id]?'entities.objects.'+id+'.objectStorage':'furniture.'+id,
          'Object Storage physical volume exceeded.',{containerId:id,volumeCubicMeters:status.volumeCubicMeters,capacityCubicMeters:status.capacityCubicMeters}));
      }catch(error){errors.push(authoringIssue('authoring_object_storage_capacity_invalid',
        objects[id]?'entities.objects.'+id+'.objectStorage':'furniture.'+id,error.message));}
    }
    for(const key of Object.keys(objects))if(sourceEntries[key])errors.push(authoringIssue('authoring_object_id_collision',`entities.objects.${key}.id`,`Object id ${key} collides with another authored entity id.`,{id:key}));

    for(const [key,source] of Object.entries(authoring.entities?.sources||{})){
      const basePath=`entities.sources.${key}`;
      if(!isRecord(source)){errors.push(authoringIssue('authoring_source_invalid',basePath,'Source entry must be an object.'));continue;}
      if(source.id!==undefined&&source.id!==key)errors.push(authoringIssue('authoring_source_id_mismatch',`${basePath}.id`,`Source key ${key} does not match id ${String(source.id)}.`));
      if(source.position)validatePosition(source.position,`${basePath}.position`);
      for(let i=0;i<(source.interactionPorts||[]).length;i++)if(source.interactionPorts[i]?.position)validatePosition(source.interactionPorts[i].position,`${basePath}.interactionPorts[${i}].position`);
    }

    if(!isRecord(authoring.doors))errors.push(authoringIssue('authoring_doors_invalid','doors','doors must be an object.'));
    if(!isRecord(authoring.exits))errors.push(authoringIssue('authoring_exits_invalid','exits','exits must be an object.'));
    const doorBoundaries=new Set();
    for(const [key,door] of Object.entries(authoring.doors||{})){
      const basePath='doors.'+key;
      if(!isRecord(door)){errors.push(authoringIssue('authoring_door_invalid',basePath,'Door entry must be an object.'));continue;}
      if(door.id!==key)errors.push(authoringIssue('authoring_door_id_mismatch',basePath+'.id','Door key '+key+' does not match id '+String(door.id)+'.'));
      if(door.name!==undefined&&(typeof door.name!=='string'||!door.name.trim()))errors.push(authoringIssue('authoring_door_name_invalid',basePath+'.name','Door name must be a non-empty string when provided.'));
      if(!DOOR_STATES.has(door.state))errors.push(authoringIssue('authoring_door_state_invalid',basePath+'.state','Door state must be open or closed.'));
      const ref=door.boundary;
      if(!isRecord(ref)||!Number.isInteger(ref.z)||typeof ref.id!=='string'){errors.push(authoringIssue('authoring_door_boundary_invalid',basePath+'.boundary','Door boundary must contain integer z and boundary id.'));continue;}
      const boundary=boundaryAt(authoring,ref.z,ref.id);
      if(!boundary)errors.push(authoringIssue('authoring_door_boundary_missing',basePath+'.boundary','Door '+key+' references a missing boundary.',{boundaryId:ref.id,z:ref.z}));
      else if(boundary.kind!=='opening')errors.push(authoringIssue('authoring_door_boundary_not_opening',basePath+'.boundary','Door '+key+' must reference an opening boundary.'));
      const boundaryKey=ref.z+':'+ref.id;
      if(doorBoundaries.has(boundaryKey))errors.push(authoringIssue('authoring_door_boundary_duplicate',basePath+'.boundary','Only one Door may own an opening boundary.',{boundaryId:ref.id,z:ref.z}));
      doorBoundaries.add(boundaryKey);
    }

    for(const [key,exit] of Object.entries(authoring.exits||{})){
      const basePath='exits.'+key;
      if(!isRecord(exit)){errors.push(authoringIssue('authoring_exit_invalid',basePath,'Exit entry must be an object.'));continue;}
      if(exit.id!==key)errors.push(authoringIssue('authoring_exit_id_mismatch',basePath+'.id','Exit key '+key+' does not match id '+String(exit.id)+'.'));
      if(exit.kind!=='offMap')errors.push(authoringIssue('authoring_exit_kind_invalid',basePath+'.kind','Current world exits must use kind offMap.'));
      if(exit.name!==undefined&&(typeof exit.name!=='string'||!exit.name.trim()))errors.push(authoringIssue('authoring_exit_name_invalid',basePath+'.name','Exit name must be a non-empty string when provided.'));
      const ref=exit.boundary;
      if(!isRecord(ref)||!Number.isInteger(ref.z)||typeof ref.id!=='string'){
        errors.push(authoringIssue('authoring_exit_boundary_invalid',basePath+'.boundary','Exit boundary must contain integer z and boundary id.'));
      }else{
        const boundary=boundaryAt(authoring,ref.z,ref.id);
        if(!boundary)errors.push(authoringIssue('authoring_exit_boundary_missing',basePath+'.boundary','Exit '+key+' references a missing boundary.',{boundaryId:ref.id,z:ref.z}));
        else if(boundary.kind!=='opening')errors.push(authoringIssue('authoring_exit_boundary_not_opening',basePath+'.boundary','Exit '+key+' must reference an opening boundary.'));
        if(exit.access&&!boundaryTouchesCell(ref.id,exit.access))errors.push(authoringIssue('authoring_exit_access_boundary_mismatch',basePath+'.access','Exit access position must touch its boundary.',{boundaryId:ref.id}));
      }
      validatePosition(exit.access,basePath+'.access');
      const accessCell=exit.access&&layerAt(authoring,exit.access.z)?.cells?.[exit.access.x+','+exit.access.y];
      if(exit.access&&(!accessCell||accessCell.terrain!=='floor'))errors.push(authoringIssue('authoring_exit_access_not_floor',basePath+'.access','Exit access position must be an authored floor cell.'));
    }

    for(const [key,resident] of Object.entries(authoring.residents||{})){
      const basePath=`residents.${key}`;
      if(!isRecord(resident)){errors.push(authoringIssue('authoring_resident_invalid',basePath,'Resident entry must be an object.'));continue;}
      if(resident.id!==undefined&&resident.id!==key)errors.push(authoringIssue('authoring_resident_id_mismatch',`${basePath}.id`,`Resident key ${key} does not match id ${String(resident.id)}.`));
      const facing=resident.initial?.facing;
      if(facing===undefined)errors.push(authoringIssue('authoring_resident_facing_missing',`${basePath}.initial.facing`,'Resident initial.facing must be explicitly authored.'));
      else if(!AGENT_FACING_DIRECTION_SET.has(facing))errors.push(authoringIssue('authoring_resident_facing_invalid',`${basePath}.initial.facing`,'Resident initial.facing must be north / northEast / east / southEast / south / southWest / west / northWest.',{facing}));
      const placement=resident.initial?.placement;
      if(placement?.mode==='exact')validatePosition(placement.node,`${basePath}.initial.placement.node`);
      if(placement?.mode==='anchor'&&placement.anchor?.kind==='furnitureSlot'){
        const matches=slotIds.get(placement.anchor.id)||[];
        if(matches.length===0)errors.push(authoringIssue('authoring_anchor_missing',`${basePath}.initial.placement.anchor.id`,`Resident anchor ${String(placement.anchor.id)} does not exist.`));
        else if(matches.length>1)errors.push(authoringIssue('authoring_anchor_ambiguous',`${basePath}.initial.placement.anchor.id`,`Resident anchor ${placement.anchor.id} is ambiguous.`));
      }
      const posture=resident.initial?.posture;
      if(posture?.slotId){
        const matches=slotIds.get(posture.slotId)||[];
        if(matches.length===0)errors.push(authoringIssue('authoring_posture_slot_missing',`${basePath}.initial.posture.slotId`,`Resident posture slot ${posture.slotId} does not exist.`));
      }
      if(posture?.furnitureId&&!authoring.furniture?.[posture.furnitureId])errors.push(authoringIssue('authoring_posture_furniture_missing',`${basePath}.initial.posture.furnitureId`,`Resident posture furniture ${posture.furnitureId} does not exist.`));
    }

    return {ok:errors.length===0,errors};
  }


  function assertCurrentSchema(authoring){
    if(!isRecord(authoring)||authoring.authoringSchema!==VERSION){
      const error=new Error('Unsupported authoringSchema: '+String(authoring?.authoringSchema));
      error.code='world_authoring_schema_unsupported';
      throw error;
    }
    if(authoring.furnitureCatalogVersion!==FURNITURE_CATALOG_VERSION){
      const error=new Error('Unsupported furnitureCatalogVersion: '+String(authoring?.furnitureCatalogVersion));
      error.code='furniture_catalog_unsupported';
      throw error;
    }
  }

  function deriveHorizontalTopology(authoring,{z=0}={}){
    assertCurrentSchema(authoring);
    const layer=(authoring.map?.layers||[]).find(item=>item.z===z);
    if(!layer)throw new RangeError('Missing authored Z-level '+z+'.');
    const width=authoring.map.width,height=authoring.map.height,cells={};
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      const id=x+','+y,cell=layer.cells?.[id]||null,terrain=cell?.terrain||'void';
      cells[id]={
        id,x,y,z,terrain,
        structuralOpen:STRUCTURALLY_OPEN_TERRAINS.has(terrain),
        staticBlocked:false,blockedBy:[],furnitureIds:[],
        floorGeometry:{regionCount:1,edgeIntervals:{north:[{start:0,end:1}],east:[{start:0,end:1}],south:[{start:0,end:1}],west:[{start:0,end:1}]}},
        adjacent:[],componentId:null
      };
    }
    const at=p=>p&&(p.z??0)===z?cells[p.x+','+p.y]||null:null;
    const resolvedFurniture=Object.entries(authoring.furniture||{}).map(([key,instance])=>({key,furniture:resolveFurnitureInstance(instance)}));
    const solids=resolvedFurniture.flatMap(({furniture})=>furniture.spatial?.solids||[]);
    for(const {key,furniture} of resolvedFurniture){
      const id=furniture.id||key;
      for(const p of furniture.footprint||[]){
        const cell=at(p);if(cell&&!cell.furnitureIds.includes(id))cell.furnitureIds.push(id);
      }
    }
    for(const [key,object] of Object.entries(authoring.entities?.objects||{})){
      if(object.portable!==false||object.supportId||object.containedBy)continue;
      const cell=at(object.position);if(!cell)continue;
      cell.staticBlocked=true;cell.blockedBy.push('object:'+(object.id||key));
    }
    for(const [key,source] of Object.entries(authoring.entities?.sources||{})){
      if(source.blocksMovement===false)continue;
      const cell=at(source.position);if(!cell)continue;
      cell.staticBlocked=true;cell.blockedBy.push('source:'+(source.id||key));
    }
    const boundaries={};
    for(const [id,boundary] of Object.entries(layer.boundaries||{})){
      const doors=doorsForBoundary(authoring,z,id);
      boundaries[id]={
        id,
        kind:boundary.kind,
        ...(Number.isFinite(Number(boundary.clearanceWidth))?{clearanceWidth:Number(boundary.clearanceWidth)}:{}),
        ...(Number.isFinite(Number(boundary.clearanceHeight))?{clearanceHeight:Number(boundary.clearanceHeight)}:{}),
        passable:boundaryPassable(authoring,z,id),
        doorIds:doors.map(door=>door.id).sort()
      };
    }
    const geometry=H.deriveHorizontalGeometry({
      spaceId:'world',
      surfaceId:'floor',
      z,width,height,
      cellSizeMeters:CELL_SIZE_METERS,
      cells:Object.fromEntries(Object.entries(cells).map(([id,cell])=>[id,{id,x:cell.x,y:cell.y,z,structuralOpen:cell.structuralOpen,staticBlocked:cell.staticBlocked}])),
      solids,
      boundaries,
      passageConstraints:authoring.compatibility?.passageConstraints||{}
    });
    for(const cell of Object.values(cells)){
      const derived=geometry.cells[cell.id];
      cell.floorGeometry=clone(derived?.floorGeometry||cell.floorGeometry);
      if(derived?.geometryBlocked){
        cell.staticBlocked=true;
        for(const id of cell.furnitureIds)cell.blockedBy.push('furniture:'+id);
      }
      cell.open=cell.structuralOpen&&!cell.staticBlocked;
      cell.furnitureIds.sort();
      cell.blockedBy=[...new Set(cell.blockedBy)].sort();
    }

    const dirs=[
      {dx:1,dy:0,edge:'east',other:'west'},
      {dx:-1,dy:0,edge:'west',other:'east'},
      {dx:0,dy:1,edge:'south',other:'north'},
      {dx:0,dy:-1,edge:'north',other:'south'}
    ];
    for(const cell of Object.values(cells)){
      if(!cell.open)continue;
      for(const {dx,dy,edge,other} of dirs){
        const neighbor=cells[(cell.x+dx)+','+(cell.y+dy)];
        if(!neighbor?.open)continue;
        const boundaryId=boundaryIdBetween(cell,neighbor);
        if(!boundaryId||!boundaryPassable(authoring,z,boundaryId))continue;
        const overlap=D.intersectIntervals(cell.floorGeometry.edgeIntervals[edge],neighbor.floorGeometry.edgeIntervals[other]);
        if(overlap.length)cell.adjacent.push(neighbor.id);
      }
      cell.adjacent.sort();
    }
    const components=[];let seq=0;
    for(const cell of Object.values(cells)){
      if(!cell.open||cell.componentId)continue;
      const id='component'+(++seq),queue=[cell],members=[];cell.componentId=id;
      while(queue.length){
        const cur=queue.shift();members.push(cur.id);
        for(const neighborId of cur.adjacent){
          const neighbor=cells[neighborId];
          if(neighbor&&!neighbor.componentId){neighbor.componentId=id;queue.push(neighbor);}
        }
      }
      members.sort();components.push({id,cells:members});
    }
    return {z,width,height,cells,components,horizontalConnections:clone(geometry.horizontalConnections)};
  }

  function deriveStructureConnections(authoring){
    assertCurrentSchema(authoring);
    const out=[];
    for(const [key,structure] of Object.entries(authoring.structures||{})){
      if(!isRecord(structure)||structure.kind!=='stair'||!isRecord(structure.lower)||!isRecord(structure.upper))continue;
      out.push({
        id:structure.id||key,
        kind:structure.kind,
        lower:clone(structure.lower),
        upper:clone(structure.upper),
        ...(Number.isFinite(Number(structure.clearanceWidth))?{clearanceWidth:Number(structure.clearanceWidth)}:{}),
        ...(Number.isFinite(Number(structure.clearanceHeight))?{clearanceHeight:Number(structure.clearanceHeight)}:{})
      });
    }
    return out.sort((a,b)=>a.id.localeCompare(b.id));
  }

  function assertValidAuthoring(authoring){
    const report=validateAuthoring(authoring);
    if(!report.ok){
      const error=new Error('Invalid '+VERSION+' authoring document: '+report.errors.map(x=>x.code).join(', '));
      error.code='world_authoring_invalid';
      error.issues=clone(report.errors);
      throw error;
    }
    return report;
  }

  function canonicalizeAuthoring(authoring){
    const copy=clone(authoring);
    if(Array.isArray(copy?.map?.layers))copy.map.layers.sort((a,b)=>(a?.z??0)-(b?.z??0));
    if(Array.isArray(copy?.usageAssignments))copy.usageAssignments.sort((a,b)=>String(a?.id||'').localeCompare(String(b?.id||'')));
    if(Array.isArray(copy?.claimEligibility))copy.claimEligibility.sort((a,b)=>String(a?.id||'').localeCompare(String(b?.id||'')));
    if(Array.isArray(copy?.resourceResponsibilityAssignments))copy.resourceResponsibilityAssignments.sort((a,b)=>String(a?.id||'').localeCompare(String(b?.id||'')));
    return copy;
  }

  function stableValue(value){
    if(Array.isArray(value))return value.map(stableValue);
    if(!isRecord(value))return value;
    const out={};
    for(const key of Object.keys(value).sort())out[key]=stableValue(value[key]);
    return out;
  }

  function semanticFingerprint(authoring){
    return JSON.stringify(stableValue(canonicalizeAuthoring(authoring)));
  }

  function serializeAuthoring(authoring,{space=2}={}){
    assertValidAuthoring(authoring);
    return JSON.stringify(stableValue(canonicalizeAuthoring(authoring)),null,space);
  }

  function parseAuthoringJSON(text){
    let parsed;
    try{parsed=JSON.parse(String(text));}
    catch(error){
      const wrapped=new Error('Invalid authoring JSON: '+error.message);
      wrapped.code='world_authoring_json_invalid';
      throw wrapped;
    }
    assertCurrentSchema(parsed);
    assertValidAuthoring(parsed);
    return canonicalizeAuthoring(parsed);
  }

  window.SimWorldAuthoring={
    VERSION,
    FURNITURE_CATALOG_VERSION,
    FURNITURE_ORIENTATIONS:Object.freeze(Array.from(FURNITURE_ORIENTATIONS)),
    AGENT_FACING_DIRECTIONS,
    CELL_SIZE_METERS,
    DEFAULT_WORLD_AUTHORING:deepFreeze(DEFAULT_WORLD_AUTHORING),
    cloneAuthoring:clone,
    listFurnitureDefinitions,
    resolveFurnitureInstance,
    resolvedFurnitureMap,
    boundaryIdBetween,
    boundaryAt,
    doorsForBoundary,
    boundaryPassable,
    boundaryTouchesCell,
    deriveHorizontalTopology,
    deriveStructureConnections,
    validateAuthoring,
    assertValidAuthoring,
    canonicalizeAuthoring,
    semanticFingerprint,
    serializeAuthoring,
    parseAuthoringJSON
  };
})();
