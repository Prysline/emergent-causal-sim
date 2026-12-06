(() => {
  const P=window.SimPerception,SP=window.SimSpatial;
  if(!P?.projectRuntimeVisualOpacity||!P?.derivePhysicalSightSamples||!P?.classifyStaticVisualLos||!SP?.objectLocationState||!SP?.objectPosition)throw new Error('Tidying target visibility requires canonical Spatial and Visual composition.');
  const VERSION='perception-visual-availability-v6-coincident-object-point';
  const freeze=value=>{if(!value||typeof value!=='object'||Object.isFrozen(value))return value;Object.freeze(value);for(const child of Object.values(value))freeze(child);return value;};
  function classifyObjectPointVisualAvailability(st,observer,object){
    if(!Number.isInteger(st?.tick)||st.tick<0||!observer?.id||!object?.id)throw new Error('Point availability requires canonical state, observer and Object.');
    const kind=SP.objectLocationState(st,object.id);
    if(kind==='contained'){
      const plate=window.SimFood?.exposedMealContainer?.(st,object);
      if(!plate)return freeze({visualAvailable:false,unavailableReason:'object-not-exposed',observedTick:st.tick});
      const holder=SP.holderOf(st,plate.id);
      if(holder&&(holder.offMap||holder.id!==observer.id))return freeze({visualAvailable:false,unavailableReason:'plate-held-by-other',observedTick:st.tick});
      const position=SP.objectPosition(st,plate.id);
      const target={kind:'object',id:object.id,locationState:'contained',containedBy:plate.id,position};
      const via=window.SimFood.servingPlateForMeal(st,object)?{viaPlateId:plate.id}:{viaCookwareId:plate.id};
      if(holder?.id===observer.id)return freeze({visualAvailable:true,unavailableReason:null,observedTick:st.tick,target,...via});
      const exposure=classifyObjectPointVisualAvailability(st,observer,plate);
      return freeze({...exposure,target,...via});
    }
    if(!['free','supported'].includes(kind))return freeze({visualAvailable:false,unavailableReason:'object-not-exposed',observedTick:st.tick});
    const location=SP.objectPosition(st,object.id),layer=location?.z??0;
    if(!location||!Number.isFinite(location.x)||!Number.isFinite(location.y)||!Number.isInteger(layer))throw new Error('Object point target requires a canonical position and layer.');
    const normalized=observer.position?.z===undefined?{...observer,position:{...observer.position,z:observer.position?.z??0}}:observer;
    const observerSight=P.derivePhysicalSightSamples(normalized);
    if(observerSight.layerZ!==layer)return freeze({visualAvailable:false,unavailableReason:'different-layer',observedTick:st.tick});
    const point={x:location.x,y:location.y},snap=P.captureVisualOrientationSnapshot(st,observer);
    // A valid shared planar representative point has no bearing in the
    // current point approximation. Do not invent visibility or contact.
    // The strict direction primitive still rejects degenerate inputs.
    if(Math.abs(point.x-observerSight.observerOrigin.x)<1e-12&&Math.abs(point.y-observerSight.observerOrigin.y)<1e-12)
      return freeze({visualAvailable:false,unavailableReason:'coincident-representative-point',observedTick:st.tick,target:{kind:'object',id:object.id,locationState:kind,position:{...location},supportId:object.supportId||null},observerSight});
    const orientation=P.classifyVisualBearing(snap,observerSight.observerOrigin,point),range=P.classifyVisualRange(observerSight.observerOrigin,point),los=P.classifyStaticVisualLos(observerSight.observerOrigin,point,P.projectRuntimeVisualOpacity(st,layer));
    const visualAvailable=orientation.visualClass!=='unavailable'&&range.rangeAvailable&&los.losAvailable;
    return freeze({visualAvailable,unavailableReason:orientation.visualClass==='unavailable'?'outside-visual-field':!range.rangeAvailable?range.unavailableReason:!los.losAvailable?los.unavailableReason:null,observedTick:st.tick,target:{kind:'object',id:object.id,locationState:kind,position:{...location},supportId:object.supportId||null},orientation,range,los,observerSight});
  }
  Object.assign(P,{VISUAL_AVAILABILITY_VERSION:VERSION,classifyObjectPointVisualAvailability});
})();
