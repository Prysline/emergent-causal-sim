(() => {
  const W=window.SimWorld,SP=window.SimSpatial,P=window.SimPhysical,D=window.SimFurnitureDefinitions,H=window.SimHorizontalGeometry;if(!W||!SP?.normalizeNode||!P?.getEffectiveTraversalEnvelope||!P?.locomotionModeHandsFeasible||!D?.edgeClearanceOptions||!H?.deriveHorizontalGeometry||!H?.clearanceOptionFits)return;
  const VERSION='11.39.1-surface-boundary-transition';
  const FLOOR='floor',EPS=1e-9;
  const finitePositive=v=>Number.isFinite(Number(v))&&Number(v)>0;
  const constrained=v=>finitePositive(v)?Number(v):null;
  const zOf=p=>SP.zOf?.(p)??p?.z??0;

  function edgeAdjacent(st,from,to){
    const a=SP.normalizeNode(st,from),b=SP.normalizeNode(st,to);if(!a||!b)return false;
    return zOf(a)===zOf(b)&&Math.abs(a.x-b.x)+Math.abs(a.y-b.y)===1;
  }
  function nullableMin(values){const list=values.map(constrained).filter(v=>v!==null);return list.length?Math.min(...list):null;}
  function passageConstraintKey(st,from,to){
    const a=SP.normalizeNode(st,from),b=SP.normalizeNode(st,to);if(!a||!b)return null;
    return [SP.nodeKey(st,a),SP.nodeKey(st,b)].sort().join('<->');
  }
  function explicitEdgeConstraint(st,from,to){const key=passageConstraintKey(st,from,to);return key?st.map?.passageConstraints?.[key]||null:null;}
  function structureConstraint(st,from,to){
    const structure=SP.structureBetween?.(st,from,to)||null;if(!structure)return null;
    return {id:structure.id,kind:structure.kind,clearanceHeight:constrained(structure.clearanceHeight),clearanceWidth:constrained(structure.clearanceWidth)};
  }
  function authoredBoundaryConstraint(st,from,to){
    const a=SP.normalizeNode(st,from),b=SP.normalizeNode(st,to);
    if(!a||!b||a.surfaceId!==FLOOR||b.surfaceId!==FLOOR)return null;
    const boundary=SP.boundaryBetween?.(st,a,b);if(!boundary)return null;
    return {id:boundary.id,kind:boundary.kind,clearanceHeight:boundary.kind==='opening'?constrained(boundary.clearanceHeight):null,clearanceWidth:boundary.kind==='opening'?constrained(boundary.clearanceWidth):null};
  }
  function centeredInterval(width){
    const value=constrained(width);if(value===null||value>=1)return null;
    const bounded=Math.min(1,value),start=(1-bounded)/2;return {start,end:start+bounded};
  }
  function intersectInterval(a,b){
    if(!a)return b?{...b}:null;if(!b)return {...a};
    const start=Math.max(a.start,b.start),end=Math.min(a.end,b.end);return end-start>EPS?{start,end}:false;
  }
  function constrainHorizontalOptions(options,{boundary=null,explicit=null}={}){
    const widthInterval=centeredInterval(nullableMin([boundary?.clearanceWidth,explicit?.clearanceWidth]));
    const heightCap=nullableMin([boundary?.clearanceHeight,explicit?.clearanceHeight]);
    const out=[];
    for(const option of options||[]){
      const interval=intersectInterval(option.interval,widthInterval);if(interval===false)continue;
      const width=interval?interval.end-interval.start:nullableMin([option.clearanceWidth,boundary?.clearanceWidth,explicit?.clearanceWidth]);
      if(width!==null&&width<=EPS)continue;
      out.push({
        interval,
        clearanceWidth:interval?width:width,
        clearanceHeight:nullableMin([option.clearanceHeight,heightCap]),
        constrainedBy:{
          solids:[...(option.constrainedBy?.solids||[])],
          boundary:boundary?.id||null,
          explicitEdge:!!explicit
        }
      });
    }
    return out.sort((a,b)=>(a.interval?.start??-1)-(b.interval?.start??-1)||(a.interval?.end??1)-(b.interval?.end??1));
  }
  function structureOptions(structure,explicit){
    const width=nullableMin([structure?.clearanceWidth,explicit?.clearanceWidth]);
    const height=nullableMin([structure?.clearanceHeight,explicit?.clearanceHeight]);
    return [{interval:null,clearanceWidth:width,clearanceHeight:height,constrainedBy:{structure:structure?.id||null,explicitEdge:!!explicit}}];
  }
  function genericOptions(boundary,explicit){
    const width=nullableMin([boundary?.clearanceWidth,explicit?.clearanceWidth]),height=nullableMin([boundary?.clearanceHeight,explicit?.clearanceHeight]);
    const interval=centeredInterval(width);
    return [{interval,clearanceWidth:interval?interval.end-interval.start:width,clearanceHeight:height,constrainedBy:{boundary:boundary?.id||null,explicitEdge:!!explicit}}];
  }
  function runtimeHorizontalSnapshot(st,z){
    const tiles=Object.values(st.map?.tiles||{}).filter(tile=>zOf(tile)===z);
    const maxX=Math.max(-1,...tiles.map(tile=>tile.x)),maxY=Math.max(-1,...tiles.map(tile=>tile.y));
    const width=Math.max(Number(W.WIDTH)||0,maxX+1),height=Math.max(Number(W.HEIGHT)||0,maxY+1),cells={};
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      const tile=SP.tileAt?.(st,x,y,z),id=x+','+y;
      const fixedObject=Object.values(st.objects||{}).some(object=>object.portable===false&&!object.supportId&&!object.containedBy&&zOf(object.position)===z&&object.position?.x===x&&object.position?.y===y);
      const fixedSource=Object.values(st.sources||{}).some(source=>source.blocksMovement!==false&&zOf(source.position)===z&&source.position?.x===x&&source.position?.y===y);
      cells[id]={id,x,y,z,structuralOpen:tile?.walkable===true,staticBlocked:fixedObject||fixedSource};
    }
    const boundaries={};
    for(const [key,boundary] of Object.entries(st.map?.boundaries||{})){
      if(!key.startsWith(z+'|'))continue;
      const id=boundary.id||key.slice(key.indexOf('|')+1);
      const doors=Object.values(st.doors||{}).filter(door=>door?.boundary?.z===z&&door?.boundary?.id===id);
      boundaries[id]={
        id,kind:boundary.kind,
        ...(finitePositive(boundary.clearanceWidth)?{clearanceWidth:Number(boundary.clearanceWidth)}:{}),
        ...(finitePositive(boundary.clearanceHeight)?{clearanceHeight:Number(boundary.clearanceHeight)}:{}),
        passable:boundary.kind==='opening'&&doors.every(door=>door.state==='open'),
        doorIds:doors.map(door=>door.id).sort()
      };
    }
    const passageConstraints={};
    for(let y=0;y<height;y++)for(let x=0;x<width;x++)for(const [dx,dy] of [[1,0],[0,1]]){
      const a=SP.normalizeNode(st,{x,y,z},FLOOR),b=SP.normalizeNode(st,{x:x+dx,y:y+dy,z},FLOOR);
      if(!a||!b||b.x>=width||b.y>=height)continue;
      const explicit=explicitEdgeConstraint(st,a,b);
      if(explicit)passageConstraints[H.pairKey(a,b)]={...explicit};
    }
    const floorGeometryByCell={};for(const [id,cell] of Object.entries(cells))if(cell.structuralOpen)floorGeometryByCell[id]=SP.floorGeometry(st,cell);
    const snapshot={spaceId:'world',surfaceId:FLOOR,z,width,height,cellSizeMeters:1,cells,solids:SP.furnitureSolids?.(st,z)||[],floorGeometryByCell,boundaries,passageConstraints};
    const active=SP.currentGeometryQuerySnapshot?.(st);if(active?.horizontalRuntimeSnapshots)active.horizontalRuntimeSnapshots.set(z,snapshot);
    return snapshot;
  }
  // Flat list of every state value that runtimeHorizontalSnapshot() and
  // H.deriveHorizontalGeometry() read for one layer. Keep it in step with both:
  // an input missing here would let a changed world reuse old geometry.
  function horizontalGeometryInputs(st,z){
    const out=[Number(W.WIDTH)||0,Number(W.HEIGHT)||0],constraints=Object.entries(st.map?.passageConstraints||{});
    for(const [key,tile] of Object.entries(st.map?.tiles||{})){
      if(zOf(tile)!==z)continue;
      out.push(key,tile.x,tile.y,tile.walkable===true);
      if(constraints.length)out.push(tile.roomId); // constraint keys contain the room id
    }
    out.push('objects');
    for(const object of Object.values(st.objects||{}))if(object.portable===false&&!object.supportId&&!object.containedBy&&zOf(object.position)===z)out.push(object.position?.x,object.position?.y);
    out.push('sources');
    for(const source of Object.values(st.sources||{}))if(source.blocksMovement!==false&&zOf(source.position)===z)out.push(source.position?.x,source.position?.y);
    out.push('boundaries');
    for(const [key,boundary] of Object.entries(st.map?.boundaries||{}))if(key.startsWith(z+'|'))out.push(key,boundary.id,boundary.kind,boundary.clearanceWidth,boundary.clearanceHeight);
    out.push('doors');
    for(const door of Object.values(st.doors||{}))if(door?.boundary?.z===z)out.push(door.boundary.id,door.id,door.state);
    out.push('constraints');
    for(const [key,explicit] of constraints)out.push(key,!!explicit,explicit?.clearanceWidth,explicit?.clearanceHeight);
    out.push('solids');
    for(const solid of SP.furnitureSolids?.(st,z)||[]){const b=solid.bounds;out.push(solid.key,b?.x,b?.y,b?.z,b?.width,b?.depth,b?.height);}
    return out;
  }
  function sameInputs(a,b){
    if(a.length!==b.length)return false;
    for(let i=0;i<a.length;i++)if(a[i]!==b[i])return false;
    return true;
  }
  function deepFreeze(value){
    if(value&&typeof value==='object'&&!Object.isFrozen(value)){Object.freeze(value);for(const item of Object.values(value))deepFreeze(item);}
    return value;
  }
  function indexHorizontalGeometry(geometry){
    const byPair=new Map();
    for(const connection of geometry.horizontalConnections){
      const pair=H.pairKey(connection.from,connection.to);if(!byPair.has(pair))byPair.set(pair,connection);
      // PassageProfile hands out these objects without copying, and they outlive one query.
      deepFreeze(connection);
    }
    return byPair;
  }
  // Last derived layer geometry, one entry per z. It is never invalidated by events:
  // each query compares all inputs with the current world and derives again on any difference.
  const horizontalGeometryByLayer=new Map();
  function horizontalConnectionsByPair(st,z,snapshot){
    const inputs=horizontalGeometryInputs(st,z),cached=horizontalGeometryByLayer.get(z);
    if(cached&&sameInputs(cached.inputs,inputs))return cached.byPair;
    const runtimeSnapshot=snapshot?.horizontalRuntimeSnapshots?.get(z)||runtimeHorizontalSnapshot(st,z);
    const byPair=indexHorizontalGeometry(H.deriveHorizontalGeometry(runtimeSnapshot));
    horizontalGeometryByLayer.set(z,{inputs,byPair});
    return byPair;
  }
  function horizontalConnection(st,from,to){
    const a=SP.normalizeNode(st,from),b=SP.normalizeNode(st,to);
    if(!a||!b||a.surfaceId!==FLOOR||b.surfaceId!==FLOOR||zOf(a)!==zOf(b))return null;
    const dx=Math.abs(a.x-b.x),dy=Math.abs(a.y-b.y);
    if(!((dx===1&&dy===0)||(dx===0&&dy===1)||(dx===1&&dy===1)))return null;
    const z=zOf(a),snapshot=SP.currentGeometryQuerySnapshot?.(st)||null;
    let byPair=snapshot?.horizontalByLayer?.get(z)||null;
    if(!byPair){byPair=horizontalConnectionsByPair(st,z,snapshot);if(snapshot?.horizontalByLayer)snapshot.horizontalByLayer.set(z,byPair);}
    return byPair.get(H.pairKey(a,b))||null;
  }
  function connectionOptions(connection){
    return (connection?.options||[]).map(option=>({
      interval:option.interval?{...option.interval}:null,
      clearanceWidth:option.clearanceWidth??null,
      clearanceHeight:option.clearanceHeight??null,
      constrainedBy:{...option.constrainedBy,explicitEdge:option.constrainedBy?.explicitPassage===true}
    }));
  }
  function rectGap(a,b){
    const dx=Math.max(0,b.x-(a.x+a.width),a.x-(b.x+b.width));
    const dy=Math.max(0,b.y-(a.y+a.depth),a.y-(b.y+b.depth));
    return Math.hypot(dx,dy);
  }
  function surfaceTransitionProfile(st,a,b){
    const aFloor=a.surfaceId===FLOOR,bFloor=b.surfaceId===FLOOR;if(aFloor===bFloor||!edgeAdjacent(st,a,b))return null;
    const surfaceNode=aFloor?b:a,entry=SP.surfaceEntry?.(st,surfaceNode.surfaceId);if(!entry)return null;
    const boundary=SP.boundaryBetween?.(st,a,b)||null,boundaryOpen=!SP.edgeStructurallyOpen||SP.edgeStructurallyOpen(st,a,b);
    const region=entry.surface.supportRegion,floorNode=aFloor?a:b;
    const horizontalGap=rectGap({x:floorNode.x,y:floorNode.y,width:1,depth:1},region);
    const fromElevation=aFloor?0:entry.surface.topElevation,toElevation=bFloor?0:entry.surface.topElevation;
    const heightDelta=toElevation-fromElevation;
    return {
      from:a,to:b,edgeKind:'surfaceTransition',horizontalKind:null,status:boundaryOpen?'candidate':'blocked',
      structureId:null,structureKind:null,
      options:boundaryOpen?[{interval:null,clearanceWidth:null,clearanceHeight:null,constrainedBy:{surface:entry.surface.id,boundary:boundary?.id||null}}]:[],
      constrainedBy:{structure:null,boundary:boundary?.id||null,explicitEdge:false,surface:entry.surface.id},
      resource:'surface:'+entry.surface.id,distanceMeters:1,horizontalConnection:null,
      surfaceTransition:{
        surfaceId:entry.surface.id,sourceSolidKey:entry.surface.sourceSolidKey,
        fromElevation,toElevation,heightDelta,horizontalGap,
        supportRegion:{...region},topElevation:entry.surface.topElevation
      }
    };
  }
  function getPassageProfile(st,from,to){
    const a=SP.normalizeNode(st,from),b=SP.normalizeNode(st,to);if(!a||!b)return null;
    const structure=structureConstraint(st,a,b);
    if(structure){
      const explicit=explicitEdgeConstraint(st,a,b);
      return {from:a,to:b,edgeKind:'structure',structureId:structure.id,structureKind:structure.kind,options:structureOptions(structure,explicit),constrainedBy:{structure:structure.id,boundary:null,explicitEdge:!!explicit},resource:'structure:'+structure.id,distanceMeters:Math.abs(zOf(a)-zOf(b))||1,horizontalConnection:null};
    }
    if(a.surfaceId===FLOOR&&b.surfaceId===FLOOR){
      const connection=horizontalConnection(st,a,b);if(!connection)return null;
      return {
        from:a,to:b,edgeKind:'horizontal',horizontalKind:connection.kind,status:connection.status,
        structureId:null,structureKind:null,options:connectionOptions(connection),
        constrainedBy:connection.constrainedBy,
        resource:connection.resource,distanceMeters:connection.distanceMeters,
        horizontalConnection:connection
      };
    }
    const surfaceTransition=surfaceTransitionProfile(st,a,b);if(surfaceTransition)return surfaceTransition;
    if(!edgeAdjacent(st,a,b))return null;
    const explicit=explicitEdgeConstraint(st,a,b),boundary=authoredBoundaryConstraint(st,a,b);
    return {from:a,to:b,edgeKind:'horizontal',horizontalKind:'cardinal',status:'candidate',structureId:null,structureKind:null,options:genericOptions(boundary,explicit),constrainedBy:{structure:null,boundary:boundary?.id||null,explicitEdge:!!explicit},resource:null,distanceMeters:1,horizontalConnection:null};
  }
  function physicallyOpen(st,passage){
    const a=passage?.from,b=passage?.to;if(!a||!b)return false;
    if(!SP.nodeWalkable(st,a,null)||!SP.nodeWalkable(st,b,null))return false;
    if(passage.edgeKind==='horizontal'&&a.surfaceId===FLOOR&&b.surfaceId===FLOOR&&passage.horizontalConnection&&passage.status!=='candidate')return false;
    return true;
  }
  function optionFits(envelope,option){return H.clearanceOptionFits(envelope,option);}
  function endpointFits(st,node,agent,mode,envelope){
    const n=SP.normalizeNode(st,node);if(!n)return false;
    return n.surfaceId===FLOOR?(SP.floorNodeFitsMode?.(st,n,agent,mode,envelope)??SP.nodeWalkable(st,n,agent)):(SP.surfaceNodeFitsMode?.(st,n,agent,mode,envelope)??SP.nodeWalkable(st,n,agent));
  }
  function modeFeasibility(st,agent,mode,passage,edgeOpen){
    const envelope=P.getEffectiveTraversalEnvelope(st,agent,mode),failedAxes=[];
    if(!envelope)return {feasible:false,failedAxes:['envelope'],effectiveOption:null,effectiveClearanceWidth:null};
    if(!P.locomotionModeHandsFeasible(st,agent,mode))failedAxes.push('hands');
    if(passage.edgeKind==='surfaceTransition'){
      if(mode!=='walk')failedAxes.push('surfacePosture');
      if(!endpointFits(st,passage.from,agent,mode,envelope)||!endpointFits(st,passage.to,agent,mode,envelope))failedAxes.push('nodeFit');
      const transition=passage.surfaceTransition||{},baseManeuverCandidates=mode==='walk'?(P.surfaceManeuverScaleCandidates?.(agent,{verticalDelta:transition.heightDelta,horizontalGap:transition.horizontalGap})||[]):[],maneuverCandidates=mode==='walk'?(P.surfaceManeuverScaleCandidates?.(agent,{verticalDelta:transition.heightDelta,horizontalGap:transition.horizontalGap},st)||[]):[];
      if(!maneuverCandidates.length){
        if(baseManeuverCandidates.length&&baseManeuverCandidates.some(candidate=>!P.surfaceManeuverHandsFeasible(st,agent,candidate.family)))failedAxes.push('hands');
        else failedAxes.push('maneuver');
      }
      const effectiveOption=passage.options?.[0]||null;
      return {
        feasible:edgeOpen&&failedAxes.length===0,
        failedAxes:[...new Set(failedAxes)],
        effectiveOption:effectiveOption?JSON.parse(JSON.stringify(effectiveOption)):null,
        effectiveClearanceWidth:null,
        maneuverCandidates:JSON.parse(JSON.stringify(maneuverCandidates)),
        effectiveManeuver:maneuverCandidates[0]?JSON.parse(JSON.stringify(maneuverCandidates[0])):null
      };
    }
    if(passage.edgeKind==='structure'&&passage.structureKind==='stair'&&mode!=='walk')failedAxes.push('structureMode');
    if(!endpointFits(st,passage.from,agent,mode,envelope)||!endpointFits(st,passage.to,agent,mode,envelope))failedAxes.push('nodeFit');
    const feasibleOptions=(passage.options||[]).filter(option=>optionFits(envelope,option));
    if(!feasibleOptions.length){
      const widths=(passage.options||[]).map(x=>x.clearanceWidth).filter(Number.isFinite),heights=(passage.options||[]).map(x=>x.clearanceHeight).filter(Number.isFinite);
      if(widths.length&&Math.max(...widths)+EPS<envelope.clearanceWidth)failedAxes.push('width');
      if(heights.length&&Math.max(...heights)+EPS<envelope.clearanceHeight)failedAxes.push('height');
      if(!failedAxes.includes('width')&&!failedAxes.includes('height'))failedAxes.push('option');
    }
    feasibleOptions.sort((a,b)=>(b.clearanceWidth??Infinity)-(a.clearanceWidth??Infinity)||(a.interval?.start??-1)-(b.interval?.start??-1)||(b.clearanceHeight??Infinity)-(a.clearanceHeight??Infinity));
    const effectiveOption=feasibleOptions[0]||null;
    return {
      feasible:edgeOpen&&failedAxes.length===0&&!!effectiveOption,
      failedAxes:[...new Set(failedAxes)],
      effectiveOption:deepFreeze(effectiveOption), // same object as in passage.options
      effectiveClearanceWidth:effectiveOption?.clearanceWidth??null
    };
  }
  function traversalFeasibility(st,agent,from,to){
    const passage=getPassageProfile(st,from,to);if(!passage)return {edgeValid:false,edgeOpen:false,passage:null,modes:{}};
    const edgeOpen=physicallyOpen(st,passage)&&(passage.options?.length??0)>0,modes={};
    for(const mode of P.supportedLocomotionModes?.(agent)||[])modes[mode]=modeFeasibility(st,agent,mode,passage,edgeOpen);
    return {edgeValid:true,edgeOpen,passage,modes};
  }

  Object.assign(SP,{PASSAGE_PROFILE_VERSION:VERSION,passageConstraintKey,getPassageProfile,traversalFeasibility});
})();