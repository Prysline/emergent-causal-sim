(() => {
  const W=window.SimWorld,SP=window.SimSpatial,R=window.SimResources,O=window.SimObjectHandling,F=window.SimFood,C=window.SimFoodCooking;if(!W||!SP||!R||!O||!F?.consumeMeal||C?.VERSION!=='food-cooking-v5-input-event')throw new Error('Engine requires canonical World, Spatial, Resources, Object Handling, Food and Cooking contracts.');
  const T=window.SimCharacterTraits,I=window.SimIngredient,S=window.SimObjectStorageVolume;
  if(!T?.value||I?.VERSION!=='food-ingredient-v1'||S?.VERSION!=='object-storage-volume-v1')throw new Error('Engine requires Character Traits, Ingredient and canonical Object Storage Volume contracts.');
  const {VERSION,TIME,RESOURCE_TYPES,SPECIES_PROFILES,ZH,DATA_ZH,createInitialState}=W;
  // Need drift and recovery are authored per reference tick and converted once (see SimWorld.TIME).
  const NEED_DRIFT_PER_REFERENCE_TICK=Object.freeze({hunger:[.15,.55],thirst:[.25,.75],fatigue:[.005,.02],social:[.05,.3],groomingNeed:[.08,.28],intoxicationRecovery:[.05,.18]});
  const NEED_DRIFT_PER_TICK=Object.freeze(Object.fromEntries(Object.entries(NEED_DRIFT_PER_REFERENCE_TICK).map(([need,[min,max]])=>[need,Object.freeze([TIME.ratePerTick(min),TIME.ratePerTick(max)])])));
  const RECOVERY_PER_TICK=Object.freeze({restFatigue:TIME.ratePerTick(3.2),sleepFatigue:TIME.ratePerTick(4.4),restComfort:TIME.ratePerTick(.12),sleepComfort:TIME.ratePerTick(.18)});
  // Physiological needs start a new meal or drink only from these levels; social contact has no such gate.
  const NEED_START_THRESHOLDS=Object.freeze({hunger:50,thirst:30});
  // Petting never lowers a Human's social need below the floor, and its trait-driven appeal recovers gradually afterwards.
  const PET_ANIMAL_SOCIAL_FLOOR=40,PET_ANIMAL_APPEAL_RECOVERY_TICKS=TIME.ticksFromReference(60);
  const REST_NOISE_REROUTE_WINDOW_TICKS=TIME.ticksFromReference(4),REST_MAX_TICKS=TIME.ticksFromReference(24);
  const DEFAULT_SEED=20260911,MAX_INTERACTION_WAIT=6,BUSY_STORAGE_WAIT_TICKS=20,CARRY_RECOVERY_RETRY_TICKS=2;
  const SLEEP_DISTURBANCE_VERSION='sleep-disturbance-v1';
  const CIRCADIAN_PATTERN_ZH={diurnal:'日行性',nocturnal:'夜行性',crepuscular:'晨昏性'};
  const SOCIAL_STIMULUS={petAnimal:{intensity:18,kind:'touch'},seekHuman:{intensity:34,kind:'touch+sound'}};
  let state=null,eventSeq=0,coreTickDepth=0;
  let resetStateSource={id:'default',createState:createInitialState},resetStateSourceConfigured=false;
  const eventCreatedListeners=[];
  const decisionOptionProviders=[];
  const actionLabelResolvers=[];
  const needChainProviders=[];
  // Developer-only trace, scoped to the real initial choose() call. Never State.
  let candidateFeasibilitySink=null,activeCandidateTrace=null;
  function setCandidateFeasibilityDiagnosticSink(sink){
    if(sink!==null&&typeof sink!=='function')throw new Error('Candidate feasibility diagnostic sink must be a function or null');
    candidateFeasibilitySink=sink;
  }
  function candidateFeasibilityTracing(){return activeCandidateTrace!==null;}
  function noteCandidateFeasibility(stage,detail){
    if(activeCandidateTrace)activeCandidateTrace.events.push({stage,provider:activeCandidateTrace.provider??null,...detail});
  }
  function diagnosticCandidate(option){
    return {id:option.id,provider:option.decisionProviderId??null,score:option.score,
      ...Object.fromEntries(['mode','ingredientId','stationId','potId','storageSourceId','sourceId','destinationId','carrierId','storageAssignmentId','targetAgent','unitLimit','observedTick','observationPurpose',...(option.id==='observeArea'?['targetTile']:[])].filter(k=>option[k]!=null).map(k=>[k,option[k]]))};
  }
  const NEED_CHAIN_LIMITS=Object.freeze({depth:5,nodes:32,edges:64});
  function registerNeedDrivenIntentChainProvider(id,provider){
    if(!id||typeof provider!=='function')throw new Error('Need-chain provider requires id + function');
    if(needChainProviders.some(x=>x.id===id))throw new Error('Duplicate need-chain provider: '+id);
    needChainProviders.push({id,provider});needChainProviders.sort((a,b)=>a.id.localeCompare(b.id));
  }
  // Query-local dependency proof. Alternatives are OR, children within an
  // alternative are AND. Only an admitted candidate leaf receives motive.
  function evaluateNeedDrivenIntentChain(graph){
    const {rootId,rootMotive,nodes}=graph||{};
    if(typeof rootId!=='string'||!Number.isFinite(rootMotive)||rootMotive<=0||!Array.isArray(nodes))throw new Error('Invalid need-chain root');
    const index=new Map();
    for(const node of nodes){
      if(typeof node?.id!=='string'||!node.id||index.has(node.id)||!['unmet','satisfied','blocked','unknown','supported','information'].includes(node.availability))throw new Error('Invalid or duplicate need-chain node: '+node?.id);
      if(['supported','information'].includes(node.availability)&&(!Number.isSafeInteger(node.candidateRef)||node.candidateRef<0))throw new Error('Need-chain leaf requires admitted candidate reference');
      if(node.availability==='unmet'&&(!Array.isArray(node.alternatives)||node.alternatives.some(x=>!Array.isArray(x)||!x.length)))throw new Error('Invalid need-chain alternatives');
      index.set(node.id,node);
    }
    if(!index.has(rootId))throw new Error('Missing need-chain root node');
    const reasons=new Set(),visited=new Set();let edges=0;
    function merge(target,paths,final=false){
      for(const p of paths){const key=final?p.candidateRef:p.candidateRef+':'+p.quality,current=target.get(key);if(!current||p.inheritedMotive>current.inheritedMotive)target.set(key,p);}
    }
    function mergeProof(...lists){
      const out=new Map();
      for(const list of lists)for(const node of list||[])if(!out.has(node.id))out.set(node.id,node);
      return [...out.values()];
    }
    function visit(id,ancestors){
      const depth=ancestors.length;
      if(ancestors.includes(id)){reasons.add('cycle');if(activeCandidateTrace)noteCandidateFeasibility('proofLimit',{rootId,nodeId:id,reason:'cycle',ancestors:[...ancestors]});return null;}
      if(depth>NEED_CHAIN_LIMITS.depth){reasons.add('depthBudget');if(activeCandidateTrace)noteCandidateFeasibility('proofLimit',{rootId,nodeId:id,reason:'depthBudget',ancestors:[...ancestors]});return null;}
      if(!visited.has(id)){
        if(visited.size>=NEED_CHAIN_LIMITS.nodes){reasons.add('nodeBudget');if(activeCandidateTrace)noteCandidateFeasibility('proofLimit',{rootId,nodeId:id,reason:'nodeBudget',ancestors:[...ancestors]});return null;}
        visited.add(id);
      }
      const node=index.get(id);
      if(!node)throw new Error('Unresolved need-chain node: '+id);
      const path=[...ancestors,id],selfProof={id,availability:node.availability,evidenceRefs:node.evidenceRefs||[]};
      if(activeCandidateTrace)noteCandidateFeasibility('proofVisit',{rootId,nodeId:id,availability:node.availability,candidateRef:node.candidateRef??null,path});
      if(node.availability==='blocked'||node.availability==='unknown'){reasons.add(node.availability);return null;}
      if(node.availability==='satisfied')return {known:true,knownProof:[selfProof],conditionalProof:null,paths:[]};
      if(node.availability==='supported'||node.availability==='information'){
        if(!depth)throw new Error('Need-chain root cannot be a candidate');
        const quality=node.availability==='information'?.75:1;
        return {known:quality===1,knownProof:quality===1?[selfProof]:null,conditionalProof:quality===.75?[selfProof]:null,paths:[{candidateRef:node.candidateRef,path,depth,quality,proof:[selfProof],inheritedMotive:rootMotive*Math.pow(.95,depth)*quality}]};
      }
      let supported=false,known=false,knownProof=null,conditionalProof=null;const candidates=new Map();
      for(const alternative of node.alternatives){
        const children=[];let complete=true;
        for(const childId of alternative){
          if(edges>=NEED_CHAIN_LIMITS.edges){reasons.add('edgeBudget');if(activeCandidateTrace)noteCandidateFeasibility('proofLimit',{rootId,nodeId:childId,parentId:id,reason:'edgeBudget',ancestors:[...path]});complete=false;break;}
          edges++;
          const child=visit(childId,path);
          if(!child){if(activeCandidateTrace)noteCandidateFeasibility('proofAlternative',{rootId,nodeId:id,alternative:[...alternative],stoppedAt:childId,result:'incomplete'});complete=false;break;}
          children.push(child);
        }
        if(!complete)continue;
        const allKnown=children.every(c=>c.known);
        const leaves=children.flatMap((child,i)=>child.paths.map(p=>({...p,proof:mergeProof([selfProof],p.proof,...children.filter((_,j)=>j!==i).map(c=>c.knownProof||c.conditionalProof))})));
        // Conditional AND prerequisite supports information leaves only.
        const admissible=allKnown?leaves:leaves.filter(p=>p.quality===.75);
        if(activeCandidateTrace&&!allKnown)noteCandidateFeasibility('proofAlternative',{rootId,nodeId:id,alternative:[...alternative],result:'conditional',excludedCandidateRefs:leaves.filter(p=>p.quality!==.75).map(p=>p.candidateRef)});
        if(!allKnown&&!admissible.length)continue;
        const proof=mergeProof([selfProof],...children.map(c=>c.knownProof||c.conditionalProof));
        if(allKnown&&!knownProof)knownProof=proof;
        if(!allKnown&&!conditionalProof)conditionalProof=proof;
        supported=true;known||=allKnown;merge(candidates,admissible);
      }
      return supported?{known,knownProof,conditionalProof,paths:[...candidates.values()]}:null;
    }
    const result=visit(rootId,[]),best=new Map();merge(best,result?.paths||[],true);
    return {rootId,rootMotive,candidates:[...best.values()],visitedNodes:visited.size,evaluatedEdges:edges,reasons:[...reasons]};
  }
  function needDrivenIntentCandidateScore(localBase,cost,inheritedMotive){
    if(![localBase,cost,inheritedMotive].every(Number.isFinite)||cost<0||inheritedMotive<0)throw new Error('Invalid need-chain score components');
    return Math.max(0,Math.max(localBase,inheritedMotive)-cost);
  }
  function applyNeedDrivenIntentChains(st,a,options){
    const roots=new Set(),proposals=new Map();
    if(activeCandidateTrace)noteCandidateFeasibility('rawCandidates',{candidates:options.map((o,candidateRef)=>({...diagnosticCandidate(o),candidateRef,group:o.needChainRankGroup??null,positiveOnly:o.needChainPositiveOnly===true,components:o.needChainScore?{localBase:o.needChainScore.localBase,cost:o.needChainScore.cost,effect:o.needChainScore.effect??null,information:o.needChainScore.information===true}:null}))});
    for(const entry of needChainProviders){
      const graph=entry.provider(st,a,Object.freeze([...options]));
      if(!graph){if(activeCandidateTrace)noteCandidateFeasibility('proofRoot',{chainProvider:entry.id,result:'noGraph'});continue;}
      if(activeCandidateTrace)noteCandidateFeasibility('proofRoot',{chainProvider:entry.id,rootId:graph.rootId,result:'declared',nodes:graph.nodes.map(n=>({id:n.id,availability:n.availability,candidateRef:n.candidateRef??null,alternatives:n.alternatives?.map(x=>[...x])??null}))});
      if(roots.has(graph.rootId))throw new Error('Duplicate need-chain root: '+graph.rootId);
      roots.add(graph.rootId);
      if(!Number.isFinite(graph.pressure)||graph.pressure<=0)throw new Error('Need-chain requires positive root pressure');
      const result=evaluateNeedDrivenIntentChain(graph);
      if(activeCandidateTrace)noteCandidateFeasibility('proofResult',{rootId:graph.rootId,visitedNodes:result.visitedNodes,evaluatedEdges:result.evaluatedEdges,reasons:[...result.reasons],supportedCandidateRefs:result.candidates.map(p=>p.candidateRef)});
      for(const path of result.candidates){
        const option=options[path.candidateRef],components=option?.needChainScore;
        if(!components||Math.abs(Math.max(0,components.localBase-components.cost)-option.score)>1e-9)throw new Error('Need-chain candidate must have its original score decomposition');
        if(proposals.has(path.candidateRef))throw new Error('Need-chain v1 does not combine distinct roots on one candidate');
        const score=needDrivenIntentCandidateScore(components.localBase,components.cost,path.inheritedMotive);
        const evidenceRefs=(option.decisionContributors||[]).map(c=>({kind:c.kind,key:c.key,...Object.fromEntries(['objectId','sourceId','assignmentId','sourceEventId','observedTick'].filter(k=>c[k]!=null).map(k=>[k,c[k]]))}));
        proposals.set(path.candidateRef,{score,contributor:{kind:'needChain',key:graph.rootId,role:'motivation',value:graph.pressure,
          evaluatedTick:st.tick,rootMotive:graph.rootMotive,depth:path.depth,quality:path.quality,path:path.path,proof:path.proof,
          localBase:components.localBase,cost:components.cost,inheritedMotive:path.inheritedMotive,
          scoreDelta:score-option.score,evidenceRefs,search:{visitedNodes:result.visitedNodes,evaluatedEdges:result.evaluatedEdges,reasons:result.reasons}}});
      }
    }
    const scored=options.map((option,index)=>{
      const {needChainScore,needChainRankGroup,needChainPositiveOnly,...clean}=option,proposal=proposals.get(index);
      if(!proposal)return clean;
      return {...clean,score:proposal.score,decisionContributors:[...(option.decisionContributors||[]),proposal.contributor]};
    });
    // Explicit provider groups retain one target per original provider. Legal
    // enumeration precedes motive transfer, then the original score cutoff
    // and stable tie order apply. No additional habit/RNG draw per alternative.
    const winners=new Map(),policies=new Map();
    for(let index=0;index<options.length;index++){
      const group=options[index].needChainRankGroup;
      if(group===undefined)continue;
      const positiveOnly=options[index].needChainPositiveOnly===true;
      if(typeof group!=='string'||!group||!options[index].needChainScore||
        (policies.has(group)&&policies.get(group)!==positiveOnly))throw new Error('Invalid need-chain ranking group');
      policies.set(group,positiveOnly);
      if(positiveOnly&&scored[index].score<=0)continue;
      const current=winners.get(group);
      if(current===undefined||scored[index].score>scored[current].score)winners.set(group,index);
    }
    if(activeCandidateTrace){
      activeCandidateTrace.rankedRefs=[];
      for(let candidateRef=0;candidateRef<options.length;candidateRef++){
        const option=options[candidateRef],group=option.needChainRankGroup,proposal=proposals.get(candidateRef),winnerRef=group===undefined?null:winners.get(group)??null;
        const disposition=group===undefined||winnerRef===candidateRef?'admitted':
          option.needChainPositiveOnly===true&&scored[candidateRef].score<=0?'scoreCutoff':'groupEliminated';
        if(disposition==='admitted')activeCandidateTrace.rankedRefs.push(candidateRef);
        noteCandidateFeasibility('candidateDisposition',{candidateRef,disposition,winnerRef,rawScore:option.score,adjustedScore:scored[candidateRef].score,
          uplift:!option.needChainScore?'notApplicable':!proposal?'noUplift':proposal.contributor.scoreDelta===0?'zeroScoreDelta':'positiveDelta',
          ...(proposal?{rootId:proposal.contributor.key,depth:proposal.contributor.depth,quality:proposal.contributor.quality,scoreDelta:proposal.contributor.scoreDelta}: {})});
      }
    }
    return scored.filter((_,index)=>options[index].needChainRankGroup===undefined||winners.get(options[index].needChainRankGroup)===index);
  }
  function registerEventCreatedListener(id,listener,order=0){if(!id||typeof listener!=='function')throw new Error('event-created listener requires id + function');if(eventCreatedListeners.some(x=>x.id===id))throw new Error(`duplicate event-created listener: ${id}`);const entry={id,listener,order:Number(order)||0};eventCreatedListeners.push(entry);eventCreatedListeners.sort((a,b)=>a.order-b.order||a.id.localeCompare(b.id));return entry;}
  function listEventCreatedListeners(){return eventCreatedListeners.map(({id,order})=>({id,order}));}
  function dispatchEventCreated(event){const ctx={state,event,duringCoreTick:coreTickDepth>0};for(const entry of eventCreatedListeners)entry.listener(ctx);return ctx;}
  function registerDecisionOptionProvider(id,provider,order=0){if(!id||typeof provider!=='function')throw new Error('decision option provider requires id + function');if(decisionOptionProviders.some(x=>x.id===id))throw new Error(`duplicate decision option provider: ${id}`);const entry={id,provider,order:Number(order)||0};decisionOptionProviders.push(entry);decisionOptionProviders.sort((a,b)=>a.order-b.order||a.id.localeCompare(b.id));return entry;}
  function listDecisionOptionProviders(){return decisionOptionProviders.map(({id,order})=>({id,order}));}
  function registerActionLabelResolver(id,resolver,order=0){if(!id||typeof resolver!=='function')throw new Error('action label resolver requires id + function');if(actionLabelResolvers.some(x=>x.id===id))throw new Error(`duplicate action label resolver: ${id}`);const entry={id,resolver,order:Number(order)||0};actionLabelResolvers.push(entry);actionLabelResolvers.sort((a,b)=>a.order-b.order||a.id.localeCompare(b.id));return entry;}
  function listActionLabelResolvers(){return actionLabelResolvers.map(({id,order})=>({id,order}));}
  function resolveActionLabel(a){for(const entry of actionLabelResolvers){const label=entry.resolver(state,a);if(typeof label==='string'&&label)return label;}return null;}
  function providerDecisionOptions(a,baseOptions=[]){const out=[];for(const entry of decisionOptionProviders){
    if(activeCandidateTrace)activeCandidateTrace.provider=entry.id;
    const value=entry.provider(state,a,Object.freeze([...baseOptions,...out]));
    const start=out.length;
    if(value!=null)for(const option of Array.isArray(value)?value:[value])if(option?.id&&Number.isFinite(option.score))out.push({...option,decisionProviderId:option.decisionProviderId||entry.id});
    if(activeCandidateTrace){
      noteCandidateFeasibility('providerAdmission',{id:entry.id,candidateRefs:out.slice(start).map((_,i)=>baseOptions.length+start+i),result:out.length===start?'candidateAbsent':'admitted'});
      activeCandidateTrace.provider=null;
    }
  }return out;}

  function configureResetStateSource(id,createState){
    if(state)throw new Error('Reset state source must be configured before runtime state exists.');
    if(resetStateSourceConfigured)throw new Error('Reset state source is already configured.');
    if(!id||typeof id!=='string'||typeof createState!=='function')throw new Error('Reset state source requires id + createState(seed).');
    resetStateSource={id,createState};
    resetStateSourceConfigured=true;
    return {id};
  }
  function currentResetStateSource(){return {id:resetStateSource.id};}
  function normalizeSeed(seed){const n=Number(seed);return Number.isFinite(n)&&n!==0?(n>>>0):DEFAULT_SEED;}
  function random(){state.rngState=(state.rngState+0x6D2B79F5)>>>0;let t=state.rngState;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return ((t^(t>>>14))>>>0)/4294967296;}
  function rand(min=0,max=1){return min+random()*(max-min);}
  function shuffle(list){for(let i=list.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[list[i],list[j]]=[list[j],list[i]];}return list;}
  function clamp(v,a=0,b=100){return Math.max(a,Math.min(b,v));}
  function timeStr(minute=state.minute){const h=Math.floor(minute/60)%24,m=minute%60;return `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}`;}
  function sleepProfile(a){const base=SPECIES_PROFILES[a?.kind]||SPECIES_PROFILES.human;return {...base,circadianPattern:T.value(a,'circadianPattern')||base.circadianPattern,phaseOffsetMinutes:(base.circadianPhaseOffsetMinutes||0)+T.value(a,'circadianPhaseOffsetMinutes'),sleepRecoveryRate:T.value(a,'sleepRecoveryRate')};}
  function circadianPatternName(pattern){return CIRCADIAN_PATTERN_ZH[pattern]||pattern||'未知';}
  function circadianSleepBias(a,minute=state.minute){const p=sleepProfile(a),shifted=((minute-p.phaseOffsetMinutes)%1440+1440)%1440,hour=shifted/60,diurnal=22*Math.cos((hour-3)/24*Math.PI*2);if(p.circadianPattern==='nocturnal')return -diurnal;if(p.circadianPattern==='crepuscular')return 18*Math.cos(hour/12*Math.PI*2);return diurnal;}
  function sleepPropensity(a,minute=state.minute){return (a?.needs?.sleepNeed||0)+circadianSleepBias(a,minute)+Math.max(0,(a?.needs?.fatigue||0)-72)*.12;}
  function naturalWakeDrive(a,minute=state.minute){const p=sleepProfile(a);return p.naturalWakeSleepNeed-(a?.needs?.sleepNeed||0)-circadianSleepBias(a,minute)*.60;}
  function isSleeping(a){return !!(a?.action?.kind==='sleep'&&a.action.phase==='sleeping');}
  function agentCarryRuntime(){return window.SimAgentCarry||null;}
  function observeAgentContext(st,observer,target){
    const unavailable=reason=>Object.freeze({observable:false,reason});
    if(!st||!observer||!target)return unavailable('missing-agent');
    if(observer.offMap||target.offMap)return unavailable('off-map');
    if(isSleeping(observer))return unavailable('observer-sleeping');
    const observerNode=SP.nodeForAgent?.(st,observer)||null,targetNode=SP.nodeForAgent?.(st,target)||null;
    if(!observerNode||!targetNode)return unavailable('missing-position');
    const observerRoom=SP.roomAt?.(st,observerNode),targetRoom=SP.roomAt?.(st,targetNode);
    if(observerRoom&&targetRoom&&observerRoom!==targetRoom)return unavailable('different-room');
    if((SP.manhattan?.(observerNode,targetNode)??Infinity)>4)return unavailable('out-of-range');
    const observedAgentKind=target.kind==='human'?'human':isAnimalAgent(target)?'animal':'unknown';
    return Object.freeze({observable:true,targetId:target.id,observedTick:st.tick,observedAgentKind,observedActionKind:target.action?.kind||null,observedPosture:target.posture?.kind||null});
  }
  function attentionStimulusData({kind,intensity}={}){
    const normalizedKind=typeof kind==='string'?kind.trim():'';const normalizedIntensity=Number(intensity);
    if(!normalizedKind||!Number.isFinite(normalizedIntensity)||normalizedIntensity<0)throw new Error('Attention stimulus requires a non-empty kind and non-negative finite intensity.');
    return Object.freeze({interactionPurpose:'gainAttention',stimulusKind:normalizedKind,stimulusIntensity:normalizedIntensity});
  }
  function performAttentionInteraction(requester,responder,{stimulus,causeIds=[]}={}){
    const observation=observeAgentContext(state,requester,responder);
    if(!observation.observable)return {performed:false,reason:observation.reason,observation,eventId:null,wake:null};
    const attention=attentionStimulusData(stimulus);
    const eventId=addEvent(`${requester.name}試著引起${responder.name}的注意。`,'normal',causeIds,{actor:requester.id,target:responder.id,action:'attentionStimulus',...attention,position:positionRef(requester.position)});
    let wake=null;
    if(isSleeping(responder)){
      wake=tryWakeFromInteraction(responder,{intensity:attention.stimulusIntensity,kind:attention.stimulusKind,reason:`${requester.name}的引起注意互動`,causeIds:[eventId]});
      if(!wake.woke)addEvent(`${responder.name}沒有因這次刺激醒來。`,'normal',[eventId],{actor:requester.id,target:responder.id,action:'sleepDisturbance',stimulusIntensity:wake.intensity,stimulusKind:wake.kind,wakeChance:wake.chance,wakeRoll:wake.roll,position:positionRef(SP.nodeForAgent?.(state,responder)||responder.position)});
    }
    return {performed:true,reason:null,observation,eventId,wake};
  }
  function interactionWakeChance(a,intensity=0){if(!isSleeping(a))return 0;const p=sleepProfile(a),sleepTicks=a.action?.sleepTicks||0,drive=Math.max(0,naturalWakeDrive(a)),earlyPenalty=sleepTicks<p.minSleepTicks?14:0,highNeedPenalty=Math.max(0,(a.needs.sleepNeed||0)-55)*.35,lowNeedBonus=Math.max(0,35-(a.needs.sleepNeed||0))*.45;return clamp(intensity+drive*1.25+lowNeedBonus-highNeedPenalty-earlyPenalty,0,95);}
  function resourceName(id){return RESOURCE_TYPES[id]?.name||id;}
  function resourceIcon(id){return RESOURCE_TYPES[id]?.icon||'◻';}
  function contentSummary(contents){const e=Object.entries(contents||{}).filter(([,v])=>v>.05);return e.length?e.map(([r,v])=>`${resourceIcon(r)} ${resourceName(r)} ${Math.round(v*10)/10}`).join('・'):'空';}
  function entityRef(id){if(!id)return null;if(state.agents[id])return `agent:${id}`;if(state.objects[id])return `object:${id}`;if(state.sources[id])return `source:${id}`;if(state.furniture[id])return `furniture:${id}`;if(SP.getSlot(state,id))return `slot:${id}`;return null;}
  function normalizeEventEntities(data){const refs=new Set(data.entities||[]);for(const k of ['actor','target','container','carrier','source','from','to','furniture']){const ref=entityRef(data[k]);if(ref)refs.add(ref);}if(data.slot)refs.add(`slot:${data.slot}`);return [...refs];}
  function addEvent(text,type='normal',causeIds=[],data={}){const id=`e${++eventSeq}`,payload={...data,entities:normalizeEventEntities(data)},e={id,tick:state.tick,time:timeStr(),text,type,causeIds:[...new Set(causeIds.filter(Boolean))],data:payload};state.events.unshift(e);state.causes[id]=e;if(state.events.length>300)state.events.pop();if(eventSeq%200===0)pruneCauses();dispatchEventCreated(e);return id;}
  // An Ingredient keeps one reference to its latest actual material event. Location
  // stays with containedBy/supportId/held; this is provenance, not a second truth.
  function materialCause(objectOrId){
    const object=typeof objectOrId==='string'?state.objects[objectOrId]:objectOrId,id=object?.materialCauseEventId;
    return id&&state.causes[id]?id:null;
  }
  // Call only after an actual event exists. Eventless low-level moves keep the previous cause.
  function recordMaterialCause(objectId,eventId){
    const object=state.objects[objectId];
    if(object&&I.hasIngredient(object)&&state.causes[eventId])object.materialCauseEventId=eventId;
    return eventId;
  }
  function pruneCauses(){const keep=new Set(state.events.map(e=>e.id));
  for(const object of Object.values(state.objects))for(const key of ['materialCauseEventId','producedByEventId','servedByEventId'])if(object[key])keep.add(object[key]);
  for(const a of Object.values(state.agents)){
    if(a.action?.kind==='cookMeal'&&a.action.inputEventId)keep.add(a.action.inputEventId);
    if(a.causes?.intoxication)keep.add(a.causes.intoxication);
    for(const observation of a.containerObservations||[])if(observation.sourceEventId)keep.add(observation.sourceEventId);
    for(const experience of a.offMapIngredientExperiences||[])if(experience.sourceEventId)keep.add(experience.sourceEventId);
    for(const eventId of a.action?.decisionObservationEventIds||[])keep.add(eventId);
    const retainContributors=contributors=>{
      for(const contributor of contributors||[]){
        if(contributor.sourceEventId)keep.add(contributor.sourceEventId);
        if(contributor.kind==='needChain')for(const node of contributor.proof||[])
          for(const ref of node.evidenceRefs||[])if(ref.sourceEventId)keep.add(ref.sourceEventId);
      }
    };
    if(a.action){
      retainContributors(a.decisionEvidence?.contributors);
      // The accepted initial Action may emit an event before afterTick adopts
      // its Decision Evidence. Protect only its selected, matching proof during
      // this window, not every candidate or the actor's general memories.
      const thought=state.thoughts?.[a.id],pick=thought?.pick;
      if(!a.action.decisionId&&a.action.started===state.tick&&thought?.tick===state.tick&&pick?.id===a.action.kind&&
        ['targetAgent','ingredientId','stationId','potId','inputMode','storageSourceId','sourceId','destinationId','carrierId','mode','unitLimit','autonomous','storageAssignmentId','observationPurpose'].every(k=>pick[k]==null||pick[k]===a.action[k])&&
        (pick.id!=='observeArea'||JSON.stringify(pick.targetTile)===JSON.stringify(a.action.targetTile)))
        retainContributors(pick.decisionContributors);
    }
  }const marked=new Set();const mark=id=>{if(!id||marked.has(id))return;const e=state.causes[id];if(!e)return;marked.add(id);keep.add(id);for(const c of e.causeIds||[])mark(c);};[...keep].forEach(mark);for(const id of Object.keys(state.causes))if(!keep.has(id))delete state.causes[id];}
  function addNoise(position,amount,ttl=2,kind='activity'){state.noiseEvents.push({position:{...position},amount,ttl,kind});}

  function tileEndpointId(p){return `tile:${SP.key(p)}`;}
  function positionRef(p){return SP.nodeKey?SP.nodeKey(state,p):SP.key(p);}
  function endpoint(id){const container=R.resolveContainer(state,id);if(container)return {kind:'container',id,obj:container,contents:container.contents};if(state.sources[id])return {kind:'source',id,obj:state.sources[id]};if(id?.startsWith('tile:')){const [x,y,z=0]=id.slice(5).split(',').map(Number),t=SP.tileAt(state,x,y,z);return t?{kind:'tile',id,obj:t,contents:t.surface.contents}:null;}if(id?.startsWith('environment:')){const env=SP.environmentFromEndpointId?.(state,id,{create:true});return env?{kind:'environment',id,obj:env.owner||env.cell||{name:'環境'},contents:env.contents,node:env.node}:null;}if(id?.startsWith('contact:')){const [,agentId,part]=id.split(':'),a=state.agents[agentId];if(!a)return null;a.contacts[part]??={};return {kind:'contact',id,obj:{name:`${a.name}・${part}`},contents:a.contacts[part],agent:a,part};}return null;}
  function endpointName(id){const ep=endpoint(id);return ep?.obj?.name||state.objects[id]?.name||state.sources[id]?.name||id;}
  function sumContents(obj){return Object.values(obj?.contents||{}).reduce((a,b)=>a+b,0);}
  function amountAt(id,r){const ep=endpoint(id);if(!ep)return 0;if(ep.kind==='source')return ep.obj.resource===r?(ep.obj.infinite?Infinity:(ep.obj.amount||0)):0;return ep.contents?.[r]||0;}
  function capacityLeft(id){const ep=endpoint(id);if(!ep)return 0;if(ep.kind==='container')return Math.max(0,ep.obj.capacity-sumContents(ep.obj));if(ep.kind==='tile'||ep.kind==='environment')return Infinity;if(ep.kind==='contact')return Math.max(0,100-Object.values(ep.contents||{}).reduce((a,b)=>a+b,0));return 0;}
  function takeResource(id,r,amount){const ep=endpoint(id);if(!ep||amount<=0)return 0;if(ep.kind==='source'){if(ep.obj.resource!==r)return 0;if(ep.obj.infinite)return amount;const m=Math.min(amount,ep.obj.amount||0);ep.obj.amount-=m;return m;}const have=ep.contents[r]||0,m=Math.min(amount,have);ep.contents[r]=Math.max(0,have-m);if(ep.contents[r]<.001)delete ep.contents[r];return m;}
  function putResource(id,r,amount){const ep=endpoint(id);if(!ep||amount<=0||ep.kind==='source')return 0;const m=Math.min(amount,capacityLeft(id));ep.contents[r]=(ep.contents[r]||0)+m;return m;}
  function transferResource(r,from,to,amount){const available=amountAt(from,r),room=capacityLeft(to),m=Math.max(0,Math.min(amount,available,room));if(!isFinite(m)||m<=0)return 0;return putResource(to,r,takeResource(from,r,m));}
  function resourceLoad(r,amount){return R.resourceLoad(r,amount);}
  function containerLoad(idOrObj){return R.containerLoad(state,idOrObj);}
  function effectiveCarryLoad(a){return R.effectiveCarryLoad(state,a);}
  function movementExertion(load){return .10+Math.min(.18,Math.max(0,load)*.012);}
  function targetForEndpoint(id){return state.sources[id]?{kind:'source',id}:R.resolveContainer(state,id)?{kind:'object',id}:null;}
  function actorCanTransfer(a,fromId,toId,affordance='fill'){if(!a||a.offMap)return false;const fromTarget=targetForEndpoint(fromId),toTarget=R.resolveContainer(state,toId)?{kind:'object',id:toId}:null;if(!fromTarget||!toTarget)return false;const sourceHolder=R.resolveContainer(state,fromId)?holderOf(fromId):null;if(sourceHolder&&sourceHolder.id!==a.id)return false;return SP.isAtInteraction(state,a,fromTarget,affordance)&&(a.held===toId||SP.isAtInteraction(state,a,toTarget,'receive'));}
  const causeKey=(endpointId,r)=>`${endpointId}|${r}`;
  function setResourceCause(endpointId,r,eventId){if(eventId)state.endpointCauses[causeKey(endpointId,r)]=eventId;else delete state.endpointCauses[causeKey(endpointId,r)];}
  function resourceCause(endpointId,r){return state.endpointCauses[causeKey(endpointId,r)]||null;}
  function coordination(a){const intoxPenalty=a.status.intoxication*.65,fatiguePenalty=Math.max(0,a.needs.fatigue-65)*.35;return clamp(100-intoxPenalty-fatiguePenalty);}
  function precisionCheck(a,baseRisk=1,environmentRisk=0){const coord=coordination(a),careful=T.value(a,'careful'),ordinaryRisk=baseRisk*(1.18-careful*.36),impairmentRisk=Math.max(0,95-coord)*.55,failRisk=clamp(ordinaryRisk+impairmentRisk+environmentRisk,.1,75),success=100-failRisk,roll=rand(0,100);return {success,failRisk,roll,ok:roll<=success,coord,baseRisk,environmentRisk};}
  function applyExertion(a,amount,reason,{thirstFactor=.24,hungerFactor=.08,load=0}={}){if(!a||amount<=0)return 0;const activity=amount*(a.kind==='cat'?.72:1),fatigueCost=activity*(T.value(a,'exertionSensitivity'));a.needs.fatigue=clamp(a.needs.fatigue+fatigueCost);a.needs.thirst=clamp(a.needs.thirst+activity*thirstFactor);a.needs.hunger=clamp(a.needs.hunger+activity*hungerFactor);a.metrics.exertionToday=(a.metrics.exertionToday||0)+activity;a.metrics.lastExertion={amount:activity,fatigueCost,reason,load,tick:state.tick};return activity;}

  function reservationOwner(key){const id=state.reservations[key];return id?state.agents[id]||null:null;}
  function reserve(key,a){const owner=reservationOwner(key);if(!owner||owner.id===a.id){state.reservations[key]=a.id;return true;}return false;}
  function releaseReservation(key,a){if(state.reservations[key]===a.id)delete state.reservations[key];}
  function releaseAgentReservations(a,prefix=null){for(const [k,id] of Object.entries({...state.reservations}))if(id===a.id&&(!prefix||k.startsWith(prefix)))delete state.reservations[k];}
  function holderOf(id){return SP.holderOf(state,id);}
  function holdObject(a,id){
    const object=state.objects[id];if(!O.canHoldObject(state,a,object))return false;
    const reserved=reservationOwner(`object:${id}`);if(reserved&&reserved.id!==a.id)return false;
    const holder=holderOf(id);if(holder&&holder.id!==a.id)return false;
    if(object.containedBy){
      const target=SP.objectContainerTarget(state,object.containedBy);
      if(!target||target.entity.objectContainment!==true||(target.kind==='object'&&holderOf(target.id))||!SP.isAtInteraction?.(state,a,{kind:'object',id},'pickup'))return false;
    }
    // Capture the pre-mutation Floor witness once; Held has no independent pickup location.
    // Reduced Engine profiles intentionally omit Locomotion; only schedule a transition when its canonical runtime is installed.
    const floorPickup=!!locomotionRuntime()&&a.kind==='human'&&a.action&&['kneeling','prone'].includes(a.posture?.kind)
      &&!object.containedBy&&!object.supportId&&SP.objectNode?.(state,id)?.surfaceId==='floor'
      &&SP.isAtInteraction?.(state,a,{kind:'object',id},'pickup')===true;
    if(a.held&&a.held!==id)releaseHeld(a);
    const fromId=object.containedBy||null;
    a.held=id;delete object.supportId;delete object.containedBy;
    if(fromId)rememberOwnTransfer(a,id,fromId,null);
    if(floorPickup)a.action.postPickupRecovery=true;
    return true;
  }

  // Query-time local contact evidence; no persistent contents mirror or remote visibility.
  function inspectContainedObjects(aOrId,sourceId){
    const a=typeof aOrId==='string'?state.agents?.[aOrId]:aOrId,source=SP.objectContainerTarget(state,sourceId);
    if(!a||a.offMap||!source||source.entity.objectContainment!==true)return null;
    if(source.kind==='object'){
      if(source.entity.portable!==true||source.entity.resourceContainer===true)return null;
      const owner=holderOf(source.id);if(owner&&owner.id!==a.id)return null;
    }
    const affordance=source.kind==='object'?'pickup':'default';
    if(!SP.isAtInteraction(state,a,{kind:source.kind,id:source.id},affordance))return null;
    return Object.freeze({actorId:a.id,sourceId:source.id,observedTick:state.tick,
      objectIds:Object.freeze(O.containedObjects(state,source.id).map(x=>x.id).sort())});
  }
  function containerKnowledge(a){
    if(a.containerObservations===undefined)return null; // deliberately reduced Engine profiles
    const K=window.SimContainerKnowledge;
    if(!K)throw new Error('Initialized Container Knowledge requires its Memory owner.');
    return K;
  }
  function rememberOwnTransfer(a,id,fromId,toId){
    containerKnowledge(a)?.recordOwnTransfer(state,a,id,fromId,toId);
  }
  function inspectAndRemember(a,sourceId){
    const observed=inspectContainedObjects(a,sourceId),K=containerKnowledge(a);
    if(!observed||!K||isSleeping(a))return observed;
    const eventId=addEvent(a.name+'檢視'+(state.furniture[sourceId]?.name||endpointName(sourceId))+'。','normal',[],{
      actor:a.id,action:'inspectContainer',sourceId,position:positionRef(a.position),entities:[entityRef(sourceId)].filter(Boolean)});
    if(!K.commitInspection(state,a,observed,eventId))throw new Error('Actual Container inspection lost its contact evidence.');
    return observed;
  }
  function rememberSourceExhausted(a,p){
    const K=containerKnowledge(a);
    if(!K||!a.knownOffMapIngredientSourceIds.includes(p.sourceId))return;
    const eventId=addEvent(a.name+'確認外部食材來源已耗盡。','normal',
      [p.lastAcquisitionEventId||p.exitEventId].filter(Boolean),{
        actor:a.id,owner:a.id,action:'physicalIngredientSourceExhausted',sourceId:p.sourceId,visibility:'private'});
    K.recordSourceExperience(state,a,p.sourceId,'exhausted',eventId);
  }
  function transferredChildFits(sourceId,destinationId,objectId){
    const item=state.objects?.[objectId];
    if(!item||item.containedBy!==sourceId||sourceId===destinationId)return false;
    const detached={...item};delete detached.containedBy;
    return S.storageLegality({...state,objects:{...state.objects,[objectId]:detached}},destinationId,objectId);
  }
  // A held source with a free hand can directly transfer one real Object without a second held slot.
  function transferContainedObject(aOrId,objectId,destinationId,observation,causeIds=[]){
    const a=typeof aOrId==='string'?state.agents?.[aOrId]:aOrId;
    if(!a||a.offMap||!observation||observation.actorId!==a.id||observation.observedTick!==state.tick)return null;
    const sourceId=observation.sourceId,source=state.objects?.[sourceId],target=SP.objectContainerTarget(state,destinationId);
    const child=state.objects?.[objectId];
    const requiredHands=child?.portable===true?O.handlingForObject(child).handsRequired:Infinity;
    if(!source||a.held!==sourceId||source.objectContainment!==true||source.resourceContainer===true
      ||O.availableSupportHands(state,a)<1||requiredHands>O.availableSupportHands(state,a)||!target||target.entity.objectContainment!==true
      ||sourceId===destinationId||!observation.objectIds?.includes(objectId))return null;
    if(target.kind==='object'&&(target.entity.portable!==true||holderOf(target.id)))return null;
    const targetKey=(target.kind==='object'?'object:':'furniture:')+destinationId;
    if(['object:'+sourceId,'object:'+objectId,targetKey].some(key=>reservationOwner(key)?.id&&reservationOwner(key).id!==a.id))return null;
    const observed=inspectContainedObjects(a,sourceId);
    if(!observed?.objectIds.includes(objectId)||!transferredChildFits(sourceId,destinationId,objectId)
      ||!SP.isAtInteraction(state,a,{kind:target.kind,id:target.id},target.kind==='object'?'receive':'default'))return null;
    state.objects[objectId].containedBy=destinationId;
    rememberOwnTransfer(a,objectId,sourceId,destinationId);
    const eventId=addEvent(a.name+'把'+endpointName(objectId)+'從'+endpointName(sourceId)+'轉移至'+endpointName(destinationId)+'。','good',
      [...causeIds,materialCause(objectId)].filter(Boolean),{actor:a.id,action:'objectContainerTransfer',objectId,from:sourceId,to:destinationId,
        sourceId,destinationId,method:'oneHandHeldSource',entities:['object:'+objectId,'object:'+sourceId,targetKey]});
    recordMaterialCause(objectId,eventId);
    return Object.freeze({eventId,objectId,sourceId,destinationId});
  }
  function takeContainedObject(aOrId,id){const a=typeof aOrId==='string'?state.agents?.[aOrId]:aOrId,object=state.objects?.[id];if(!a||!object?.containedBy)return false;return holdObject(a,id);}
  function containHeldObject(aOrId,targetId){
    const a=typeof aOrId==='string'?state.agents?.[aOrId]:aOrId,object=a?.held&&state.objects?.[a.held],target=SP.objectContainerTarget(state,targetId);
    if(!a||!object||!target||target.entity.objectContainment!==true)return false;
    if(target.kind==='object'&&(holderOf(target.id)||reservationOwner('object:'+target.id)?.id&&reservationOwner('object:'+target.id).id!==a.id))return false;
    if(!O.objectStorageLegality(state,target.id,object.id))return false;
    if(!SP.isAtInteraction?.(state,a,{kind:target.kind,id:target.id},target.kind==='object'?'receive':'default'))return false;
    delete object.position;delete object.supportId;object.containedBy=target.id;a.held=null;
    rememberOwnTransfer(a,object.id,null,target.id);return true;
  }
  function releaseHeld(a){if(!a.held)return null;if(typeof SP.releaseHeldObjectNearby!=='function')throw new Error('engine.js requires Spatial nearby placement lifecycle.');const result=SP.releaseHeldObjectNearby(state,a);if(!result)throw new Error('Held Object release requires a canonical nearby placement result.');return result;}
  function locomotionRuntime(){return window.SimLocomotion||null;}
  function usageRuntime(){return window.SimUsage||null;}
  function setLocomotionState(a,mode=null,phase='idle'){const L=locomotionRuntime();return L?.setState?.(a,mode,phase)||null;}
  function clearLocomotionState(a){const L=locomotionRuntime();return L?.clearState?.(a)||null;}
  function standUp(a,goal=null){
    const slotId=a.posture?.slotId;
    if(slotId){
      const egress=goal&&SP.bestSlotEgressNode?.(state,slotId,a,goal,{mode:'auto',objective:'traversalCost'})
        ||SP.slotEgressNodes?.(state,slotId,a,'walk')?.[0]||null;
      if(!egress)return false;
      a.position={...egress};
    }
    if(a.posture?.kind!=='standing'||slotId)a.posture={kind:'standing',slotId:null,furnitureId:null};
    clearLocomotionState(a);
    return true;
  }
  function sitOn(a,slot){a.position={...slot.position};a.posture={kind:'sitting',slotId:slot.id,furnitureId:slot.furnitureId};clearLocomotionState(a);releaseReservation(`slot:${slot.id}`,a);}
  function lieDown(a,slot=null){if(slot)a.position={...slot.position};a.posture={kind:'lying',slotId:slot?.id||null,furnitureId:slot?.furnitureId||null};clearLocomotionState(a);if(slot)releaseReservation(`slot:${slot.id}`,a);}
  function adoptLocomotionPosture(a,mode){const posture=locomotionRuntime()?.postureForMode?.(mode);if(!posture)return false;if(a.posture?.kind===posture)return false;a.posture={kind:posture,slotId:null,furnitureId:null};return true;}
  function atSpatialPosition(a,p){if(!a?.position||!p)return false;if(SP.nodeSame&&SP.normalizeNode){const here=SP.nodeForAgent?SP.nodeForAgent(state,a):SP.normalizeNode(state,a.position,a.position.surfaceId||'floor'),target=SP.normalizeNode(state,p,p.surfaceId||'floor');return SP.nodeSame(state,here,target);}return SP.same(a.position,p);}
  function atCurrentSlotApproach(a,slot,mode='walk'){return !!slot&&!!SP.slotApproachNodes?.(state,slot,a,mode).some(node=>atSpatialPosition(a,node));}

  function onEnterTile(a){const result={carriedContentsLoss:false},t=SP.floorTileAtNode?SP.floorTileAtNode(state,a.position):SP.tileByPos(state,a.position);if(!t)return result;const wet=SP.tileLiquidAmount(t);if(wet<=.1)return result;if(a.kind==='cat'){for(const [r,amt] of Object.entries({...t.surface.contents})){if(RESOURCE_TYPES[r]?.phase!=='liquid'||amt<=0)continue;const picked=Math.min(amt,amt*rand(.08,.20));if(picked<=0)continue;t.surface.contents[r]-=picked;if(t.surface.contents[r]<.001)delete t.surface.contents[r];a.contacts.paws[r]=(a.contacts.paws[r]||0)+picked;addEvent(`${a.name}踩過 (${t.x}, ${t.y}) 的${resourceName(r)}，腳掌沾上了一些。`,'warn',[resourceCause(tileEndpointId(t),r)].filter(Boolean),{actor:a.id,action:'tileContact',resource:r,amount:picked,position:t.id});}return result;}const risk=Math.min(45,wet*.55+Math.max(0,a.status.intoxication-10)*.16+Math.max(0,a.needs.fatigue-75)*.24);if(random()*100<risk){a.wellbeing.comfort=clamp(a.wellbeing.comfort-rand(3,8));a.wellbeing.safety=clamp(a.wellbeing.safety-rand(4,10));const slip=addEvent(`${a.name}踩到 (${t.x}, ${t.y}) 的濕地，腳下一滑。`,'warn',[],{actor:a.id,action:'tileSlip',environmentRisk:risk,position:t.id});if(a.held)result.carriedContentsLoss=spillHeldAt(a,t,[slip]);}return result;}
  function spillHeldAt(a,tile,causeIds=[]){const c=R.heldContainer(state,a);if(!c)return false;let movedAny=false;for(const [r,amt] of Object.entries({...c.contents})){if(RESOURCE_TYPES[r]?.phase!=='liquid'||amt<=0)continue;const m=transferResource(r,c.id,tileEndpointId(tile),amt*rand(.14,.34));if(m>0){movedAny=true;const e=addEvent(`${resourceName(r)}從${c.name}灑在 (${tile.x}, ${tile.y}) 的地面。`,'bad',causeIds,{actor:a.id,container:c.id,action:'spill',resource:r,amount:m,position:tile.id});setResourceCause(tileEndpointId(tile),r,e);}}return movedAny;}
  function completedEdgeHandlingExposure(step,executionManeuver=null){
    const L=locomotionRuntime();if(!L?.handlingExposureForEdge||!step?.from||!step?.to)return null;
    const from=step.from,to=step.to,fromZ=SP.zOf?.(from)??from.z??0,toZ=SP.zOf?.(to)??to.z??0;
    const exposure=L.handlingExposureForEdge({mode:step.mode,distanceMeters:step.distanceMeters,surfaceManeuver:executionManeuver,traversalManeuver:{from:{...from},to:{...to},directionVector:{x:(Number(to.x)||0)-(Number(from.x)||0),y:(Number(to.y)||0)-(Number(from.y)||0),z:toZ-fromZ}}});
    return {tilt:Math.max(0,Number(exposure?.tilt)||0),impact:Math.max(0,Number(exposure?.impact)||0),oscillation:Math.max(0,Number(exposure?.oscillation)||0)};
  }
  function completedEdgeHandlingContext(a,step,executionManeuver=null){
    const c=a?.held&&state.objects[a.held];if(!c)return null;
    const exposure=completedEdgeHandlingExposure(step,executionManeuver),facts=exposure&&R.contentsLossExecutionFactsForContainer?.(state,c,exposure);
    return exposure&&facts?{container:c,exposure,facts}:null;
  }
  function completedEdgeRef(step){return {from:positionRef(step.from),to:positionRef(step.to),mode:step.mode,distanceMeters:Number(step.distanceMeters)||0};}
  function applyCompletedEdgeContentsLoss(a,step,executionManeuver=null,context=null){
    const resolved=context||completedEdgeHandlingContext(a,step,executionManeuver),c=resolved?.container,exposure=resolved?.exposure,facts=resolved?.facts;
    if(!c||a?.held!==c.id||!facts||facts.occurrenceProbability<=0||facts.lossFraction<=0)return false;
    const effectNode=SP.resolveEffectNode?.(state,{actor:a}),destination=effectNode&&SP.environmentEndpointId?.(state,effectNode);
    if(!effectNode||!destination)return false;
    if(random()>=facts.occurrenceProbability)return false;
    let movedAny=false;
    const completedEdge=completedEdgeRef(step);
    for(const [r,rawAmount] of Object.entries({...c.contents})){
      const amount=Math.max(0,Number(rawAmount)||0);if(amount<=0)continue;
      const moved=transferResource(r,c.id,destination,amount*facts.lossFraction);if(moved<=0)continue;
      movedAny=true;
      const action=RESOURCE_TYPES[r]?.phase==='liquid'?'spill':'contentsDrop',text=action==='spill'?`${resourceName(r)}從${c.name}灑了出來。`:`${resourceName(r)}從${c.name}掉了出來。`;
      const eventId=addEvent(text,'bad',[],{actor:a.id,container:c.id,sourceContainer:c.id,action,consequenceKind:action,resource:r,amount:moved,from:c.id,to:destination,effectNode:positionRef(effectNode),position:positionRef(effectNode),completedEdge,handlingExposure:{...exposure},handlingRisk:{contentsLoss:facts.occurrenceProbability,containerDrop:facts.containerDropProbability},retentionSeverity:facts.retentionSeverity,amountSeverity:facts.amountSeverity,fillRatio:facts.fillRatio,lossFraction:facts.lossFraction});
      setResourceCause(destination,r,eventId);
    }
    return movedAny;
  }
  function applyCompletedEdgeContainerDrop(a,step,executionManeuver=null,context=null){
    const resolved=context||completedEdgeHandlingContext(a,step,executionManeuver),c=resolved?.container,exposure=resolved?.exposure,facts=resolved?.facts,probability=Math.max(0,Math.min(1,Number(facts?.containerDropProbability)||0));
    if(!c||a?.held!==c.id||probability<=0)return false;
    if(random()>=probability)return false;
    const dropNode=SP.normalizeNode?SP.normalizeNode(state,step.to,step.to?.surfaceId||'floor'):{...step.to};
    c.position={...dropNode};delete c.supportId;a.held=null;
    const dropEventId=addEvent(`${a.name}在移動中失手掉了${c.name}。`,'bad',[],{actor:a.id,container:c.id,action:'containerDrop',consequenceKind:'containerDrop',position:positionRef(dropNode),completedEdge:completedEdgeRef(step),handlingExposure:{...exposure},handlingRisk:{contentsLoss:facts.occurrenceProbability,containerDrop:probability}});
    return dropEventId;
  }

  function targetLabel(t){if(!t)return'目標';if(t.kind==='agent')return state.agents[t.id]?.name||t.id;if(t.kind==='slot'){const s=SP.getSlot(state,t.id);return state.furniture[s?.furnitureId]?.name||'座位';}if(t.kind==='tile')return`(${t.position.x}, ${t.position.y}${(SP.zOf?.(t.position)??t.position.z??0)!==0?`, z=${SP.zOf?.(t.position)??t.position.z}`:''})`;return state.objects[t.id]?.name||state.sources[t.id]?.name||state.furniture[t.id]?.name||t.id;}
  function targetAvailability(target){if(!target)return {exists:false,available:false,reason:'missing',label:'目標'};if(target.kind==='agent'){const obj=state.agents[target.id];if(!obj)return {exists:false,available:false,reason:'missing',label:target.id};return {exists:true,available:!obj.offMap,reason:obj.offMap?'offMap':null,label:obj.name};}if(target.kind==='object'){const obj=state.objects[target.id]||state.objects?.[target.id];if(!obj)return {exists:false,available:false,reason:'missing',label:target.id};const holder=state.objects[target.id]?holderOf(target.id):null,pos=SP.objectPosition(state,target.id);if(holder?.offMap)return {exists:true,available:false,reason:'offMap',label:obj.name};return {exists:true,available:!!pos,reason:pos?null:'noPosition',label:obj.name};}if(target.kind==='source'){const obj=state.sources[target.id];return obj?{exists:true,available:!!obj.position,reason:obj.position?null:'noPosition',label:obj.name}:{exists:false,available:false,reason:'missing',label:target.id};}if(target.kind==='furniture'){const obj=state.furniture[target.id];return obj?{exists:true,available:true,reason:null,label:obj.name}:{exists:false,available:false,reason:'missing',label:target.id};}if(target.kind==='slot'){const slot=SP.getSlot(state,target.id);return slot?{exists:true,available:true,reason:null,label:targetLabel(target)}:{exists:false,available:false,reason:'missing',label:target.id};}if(target.kind==='tile'){const tile=SP.tileByPos(state,target.position);return tile?{exists:true,available:SP.walkable(state,target.position),reason:SP.walkable(state,target.position)?null:'blocked',label:targetLabel(target)}:{exists:false,available:false,reason:'missing',label:targetLabel(target)};}return {exists:false,available:false,reason:'missing',label:targetLabel(target)};}
  function interruptUnavailableTarget(a,target,status){const label=status.label||targetLabel(target);if(status.reason==='offMap')abortAction(a,`發現${label}已經離開可互動範圍`);else if(!status.exists)abortAction(a,`找不到原本的目標${label?`「${label}」`:''}`);else abortAction(a,`發現${label}目前無法互動`);}
  function legacyMoveToward(a,goal,reason){if(!goal||a.offMap)return false;if(a.posture?.slotId){if(!standUp(a,goal))return false;return atSpatialPosition(a,goal);}if(atSpatialPosition(a,goal))return true;const path=SP.astar(state,a.position,goal,a.id);if(path.length<2)return false;const next=path[1];a.position={...next};const load=effectiveCarryLoad(a),cost=movementExertion(load);applyExertion(a,cost,load>.01?'負重步行':'步行',{thirstFactor:.18,hungerFactor:.05,load});onEnterTile(a);a.action.lastMoveReason=reason;a.action.lastPath=path.map(p=>({...p}));return atSpatialPosition(a,goal);}
  function moveToward(a,goal,reason){
    const L=locomotionRuntime();if(!L)return legacyMoveToward(a,goal,reason);
    if(!goal||a.offMap)return false;
    if(a.posture?.slotId){if(!standUp(a,goal))return false;return atSpatialPosition(a,goal);}
    if(atSpatialPosition(a,goal)){if(a.action){delete a.action.locomotionStep;delete a.action.locomotionCredit;}clearLocomotionState(a);return true;}
    const movementCredit=Number.isFinite(Number(a.action?.locomotionCredit))?Math.max(0,Math.min(Number(a.action.locomotionCredit),1-1e-9)):0;
    const preference=a.held?window.SimEngine?.routePreferenceForAction?.(state,a,a.action):null,weights=preference?.weights||null,useWeighted=!!weights&&((Number(weights.timeWeight)||0)>0||(Number(weights.contentsRiskWeight)||0)>0||(Number(weights.dropRiskWeight)||0)>0);
    const plan=SP.planRoute?.(state,a,goal,{mode:'auto',objective:useWeighted?'weighted':'traversalCost',weights,movementCredit}),step=plan?.steps?.[0];
    if(useWeighted&&plan?.path?.length&&window.SimEngine?.captureHandlingRouteDecisionEvidence){const baseline=SP.planRoute?.(state,a,goal,{mode:'auto',objective:'traversalCost',movementCredit});window.SimEngine.captureHandlingRouteDecisionEvidence(state,a,plan,baseline,preference);}
    if(!step||!plan?.path?.length){if(a.action){delete a.action.locomotionStep;delete a.action.locomotionCredit;}clearLocomotionState(a);return false;}
    a.action.lastMoveReason=reason;a.action.lastPath=plan.path.map(p=>({...p}));
    if(adoptLocomotionPosture(a,step.mode)){delete a.action.locomotionStep;delete a.action.locomotionCredit;setLocomotionState(a,step.mode,'transition');return false;}
    setLocomotionState(a,step.mode,'moving');
    const toKey=SP.nodeKey?SP.nodeKey(state,step.to):SP.key(step.to),pending=a.action.locomotionStep,stepManeuverKey=L.surfaceManeuverKey?.(step.surfaceManeuver)||null,pendingManeuverKey=L.surfaceManeuverKey?.(pending?.surfaceManeuver)||null;
    let executionManeuver=step.surfaceManeuver||null;
    if(!pending||pending.mode!==step.mode||pending.toKey!==toKey||pendingManeuverKey!==stepManeuverKey){
      const ticks=Number(step.moveTicks),creditAfter=Number(step.movementCreditAfter)||0;if(!Number.isFinite(ticks)||ticks<1){clearLocomotionState(a);return false;}
      if(ticks>1){a.action.locomotionStep={mode:step.mode,to:{...step.to},toKey,ticksRemaining:ticks-1,movementCreditAfter:creditAfter,surfaceManeuver:step.surfaceManeuver?{...step.surfaceManeuver}:null};return false;}
      a.action.locomotionCredit=creditAfter;
    }else if(pending.ticksRemaining>1){pending.ticksRemaining--;return false;}
    else {executionManeuver=pending.surfaceManeuver||step.surfaceManeuver||null;a.action.locomotionCredit=Number(pending.movementCreditAfter)||0;delete a.action.locomotionStep;}
    if(executionManeuver&&!L.executeSurfaceManeuver?.(a,executionManeuver)){clearLocomotionState(a);return false;}
    a.position={...step.to};
    const load=effectiveCarryLoad(a),cost=movementExertion(load),moveLabel=L.modeLabel?.(step.mode)||step.mode||'移動';
    applyExertion(a,cost,load>.01?`負重${moveLabel}`:moveLabel,{thirstFactor:.18,hungerFactor:.05,load});
    const handlingContext=completedEdgeHandlingContext(a,step,executionManeuver);
    const enterResult=onEnterTile(a);
    if(!enterResult?.carriedContentsLoss)applyCompletedEdgeContentsLoss(a,step,executionManeuver,handlingContext);
    const dropEventId=applyCompletedEdgeContainerDrop(a,step,executionManeuver,handlingContext);
    if(dropEventId){
      const action=a.action;
      const requiredCarrierId=action?.kind==='externalSupply'?action.carrierId:action?.kind==='restockContainer'?(action.strategy==='carryContainer'?action.destinationId:action.carrierId):null;
      if(requiredCarrierId===handlingContext?.container?.id){
        abortAction(a,'移動途中失手掉落'+handlingContext.container.name+'，無法繼續搬運',{dropHeld:false,causeIds:[dropEventId]});
        return false;
      }
    }
    const arrived=atSpatialPosition(a,goal);if(arrived)delete a.action.locomotionCredit;return arrived;
  }
  function moveToInteraction(a,target,reason,affordance='default'){
    const status=targetAvailability(target);if(!status.exists||!status.available){interruptUnavailableTarget(a,target,status);return false;}
    if(SP.isAtInteraction(state,a,target,affordance)){a.action.wait=0;return true;}
    const result=typeof SP.bestInteractionPositionResult==='function'?SP.bestInteractionPositionResult(state,a,target,affordance):null;
    const goal=result?.position||SP.bestInteractionPosition(state,a,target,affordance);
    if(!goal){a.action.wait=(a.action.wait||0)+1;if(a.action.wait===1||a.action.wait===4)addEvent(`${a.name}暫時等待。`,'normal',[],{actor:a.id,action:'wait',target:target.id});if(a.action.wait>=MAX_INTERACTION_WAIT)abortAction(a,`持續找不到能接近${status.label}的位置`);return false;}
    a.action.spatialGoal={...goal};
    if(a.posture?.slotId){if(!standUp(a,goal))return false;a.action.wait=0;return false;}
    if(result?.requiredMode&&atSpatialPosition(a,goal)){
      const requiredPosture=result.requiredPosture||locomotionRuntime()?.postureForMode?.(result.requiredMode)||null;
      if(requiredPosture&&a.posture?.kind!==requiredPosture){
        if(!adoptLocomotionPosture(a,result.requiredMode))return false;
        delete a.action.locomotionStep;delete a.action.locomotionCredit;
        setLocomotionState(a,result.requiredMode,'transition');a.action.wait=0;return false;
      }
    }
    a.action.wait=0;moveToward(a,goal,reason);return false;
  }
  function moveToExact(a,p,reason){if(atSpatialPosition(a,p))return true;a.action.spatialGoal={...p};moveToward(a,p,reason);return false;}

  function applyIngestion(a,r,amount,causeIds=[]){const def=RESOURCE_TYPES[r];if(!def||amount<=0)return;if(def.hungerRelief){const[lo,hi]=def.hungerRelief;a.needs.hunger=clamp(a.needs.hunger-rand(lo,hi)*Math.min(1,amount/6));}if(def.thirstRelief){const[lo,hi]=def.thirstRelief;a.needs.thirst=clamp(a.needs.thirst-rand(lo,hi)*Math.min(1,amount/6));}if(def.intoxicationFactor){a.status.intoxication=clamp(a.status.intoxication+amount*def.intoxicationFactor+rand(1,5));const e=addEvent(`${a.name}的醉酒程度上升至 ${Math.round(a.status.intoxication)}。`,'warn',causeIds,{actor:a.id,status:'intoxication',resource:r,value:a.status.intoxication,coordination:coordination(a)});a.causes.intoxication=e;}}
  function consumeFrom(a,fromId,r,amount,label){const taken=takeResource(fromId,r,amount);if(taken<=0)return false;window.SimDishware?.markUsed(state.objects[fromId]);const e=addEvent(`${a.name}${label}`,'good',[resourceCause(fromId,r)].filter(Boolean),{actor:a.id,action:r==='food'?'eat':r==='water'?'drinkWater':'drinkAlcohol',resource:r,from:fromId,amount:taken,position:positionRef(a.position)});applyIngestion(a,r,taken,[e]);return true;}
  function pourIntoHeld(a,sourceId,r,difficulty=.9){if(!a.held||!actorCanTransfer(a,sourceId,a.held,'fill'))return false;const desired=Math.min(capacityLeft(a.held),rand(9,16));if(desired<=0)return false;const pc=precisionCheck(a,difficulty,SP.floorSlipRiskAt(state,a.position)*.08),attempt=addEvent(`${a.name}嘗試把${resourceName(r)}從${endpointName(sourceId)}倒進${endpointName(a.held)}。`,'normal',a.causes.intoxication?[a.causes.intoxication]:[],{actor:a.id,action:'pour',resource:r,from:sourceId,to:a.held,successChance:pc.success,roll:pc.roll,coordination:pc.coord,position:positionRef(a.position)});if(pc.ok){const moved=transferResource(r,sourceId,a.held,desired),e=addEvent(`${a.name}順利把${resourceName(r)}倒進${endpointName(a.held)}。`,'good',[attempt],{actor:a.id,resource:r,from:sourceId,to:a.held,amount:moved});setResourceCause(a.held,r,e);return moved>0;}const available=isFinite(amountAt(sourceId,r))?Math.min(desired,amountAt(sourceId,r)):desired,kept=transferResource(r,sourceId,a.held,available*rand(.2,.55)),tileId=tileEndpointId(a.position),spilled=transferResource(r,sourceId,tileId,Math.max(0,available-kept)),f=addEvent(`${a.name}倒${resourceName(r)}時灑掉了一部分。`,'warn',[attempt],{actor:a.id,reason:'coordination',resource:r,amount:spilled,coordination:pc.coord,position:positionRef(a.position)});if(spilled>0)setResourceCause(tileEndpointId(a.position),r,f);return kept>0||spilled>0;}

  function containersByRole(role){return Object.values(state.objects).filter(c=>SP.hasRole(c,role));}
  function agentsByKind(kind){return Object.values(state.agents).filter(a=>a.kind===kind&&!a.offMap);}
  function speciesProfile(a){return SPECIES_PROFILES?.[a?.kind]||null;}
  function isAnimalAgent(a){return speciesProfile(a)?.socialClass==='animal';}
  function canPetAnimal(actor,target){if(!actor||actor.kind!=='human'||!target||target.id===actor.id||target.offMap)return false;const profile=speciesProfile(target);return profile?.socialClass==='animal'&&profile?.interactionAffordances?.pet===true;}
  function routeBurden(a,p){return typeof SP.traversalCost==='function'?SP.traversalCost(state,a,p):SP.pathDistance(state,a,p);}
  function targetTraversalCost(a,target,affordance='default'){if(typeof SP.bestInteractionPositionResult==='function'){const result=SP.bestInteractionPositionResult(state,a,target,affordance);return result?.traversalCost??Infinity;}const p=SP.bestInteractionPosition(state,a,target,affordance);return p?routeBurden(a,p):Infinity;}
  function nearestAgent(a,kind,{allowSleeping=true}={}){return agentsByKind(kind).filter(x=>x.id!==a.id&&(allowSleeping||!isSleeping(x))).map(x=>({x,d:targetTraversalCost(a,{kind:'agent',id:x.id},'social')})).filter(x=>Number.isFinite(x.d)).sort((m,n)=>m.d-n.d||String(m.x.id).localeCompare(String(n.x.id)))[0]?.x||null;}
  function nearestPettableAnimal(a){return Object.values(state.agents).filter(target=>canPetAnimal(a,target)).map(target=>({target,d:targetTraversalCost(a,{kind:'agent',id:target.id},'social')})).filter(x=>Number.isFinite(x.d)).sort((x,y)=>x.d-y.d||String(x.target.id).localeCompare(String(y.target.id)))[0]?.target||null;}
  // Legacy Resource-stock projection: food amount units are NOT Meal grams.
  function foodStock(){return Object.values(state.objects).reduce((sum,c)=>sum+(c.contents?.food||0),0);}
  function chooseMealSource(a){
    if(!a||a.offMap)return null;
    const candidates=Object.values(state.objects).filter(c=>F.hasMeal(c)&&F.remainingGrams(c)>0&&c.canEatFrom&&!holderOf(c.id));
    if(!candidates.length){if(activeCandidateTrace)noteCandidateFeasibility('directEatEvidence',{reason:'meal.noWorldEligibleSource'});return null;}
    const classify=window.SimPerception?.classifyObjectPointVisualAvailability;
    if(typeof classify!=='function')throw new Error('Food Object discovery requires canonical Object visual availability.');
    const getPoseEnvelope=window.SimPhysical?.getPoseEnvelope;
    if(typeof getPoseEnvelope!=='function')throw new Error('Food Object discovery requires canonical Physical PoseEnvelope.');
    const pose=getPoseEnvelope(a,a.posture?.kind);
    if(!pose||!['height','width','length'].every(key=>Number.isFinite(pose[key])&&pose[key]>0)){if(activeCandidateTrace)noteCandidateFeasibility('directEatEvidence',{reason:'meal.poseUnavailable'});return null;}
    return candidates
      .map(c=>{const target={kind:'object',id:c.id},atContact=SP.isAtInteraction(state,a,target,'eatFrom');const visual=atContact?null:classify(state,a,c);const visible=atContact||visual.visualAvailable;const d=visible?targetTraversalCost(a,target,'eatFrom'):Infinity;
        if(activeCandidateTrace)noteCandidateFeasibility('directEatEvidence',{sourceId:c.id,contact:atContact,visual:atContact?'notEvaluated':visual.visualAvailable===true?'available':'unavailable',visualReason:visual?.unavailableReason??null,route:!visible?'notEvaluated':Number.isFinite(d)?'reachable':'unreachable',reason:!visible?'meal.visualUnavailable':Number.isFinite(d)?'meal.reachable':'meal.routeUnavailable'});
        return {c,d};})
      .filter(item=>Number.isFinite(item.d)).sort((x,y)=>x.d-y.d||x.c.id.localeCompare(y.c.id))[0]?.c||null;
  }
  // A query-time local floor contact observation, not a map-wide Agent knowledge cache.
  function localCleanFloorOpportunity(a){
    if(!a||a.kind!=='human'||a.offMap||isSleeping(a)||a.posture?.slotId)return null;
    const node=SP.nodeForAgent(state,a);
    if(!node||node.surfaceId!=='floor')return null;
    const amount=SP.environmentLiquidAmount(state,node);
    if(!(amount>.2))return null;
    return {targetTile:SP.clonePos(node),amount,observedTick:state.tick,nodeKey:positionRef(node)};
  }
  // The legacy Resource serving dishes remain distinct from new ordinary Object plates.
  function chooseMealServingDish(a,meal){
    if(a?.kind!=='human'||a.offMap||a.held||!F.isServingSource(state,meal))return null;
    if(!Number.isFinite(targetTraversalCost(a,{kind:'object',id:meal.id},'serve')))return null;
    const classify=window.SimPerception?.classifyObjectPointVisualAvailability;
    if(typeof classify!=='function')throw new Error('Meal plate selection requires canonical Object visual availability.');
    const plates=Object.values(state.objects).filter(plate=>F.isServingPlate(plate)
      &&O.canHoldObject(state,a,plate)&&!O.containedObjects(state,plate.id).length
      &&!holderOf(plate.id)&&!reservationOwner('object:'+plate.id))
      .map(plate=>{
        const target={kind:'object',id:plate.id};
        const observed=SP.isAtInteraction(state,a,target,'pickup')||classify(state,a,plate)?.visualAvailable===true;
        return {plate,d:observed?targetTraversalCost(a,target,'pickup'):Infinity};
      })
      .filter(item=>Number.isFinite(item.d))
      .sort((x,y)=>Number(window.SimDishware.needsWash(x.plate))-Number(window.SimDishware.needsWash(y.plate))||x.d-y.d||x.plate.id.localeCompare(y.plate.id));
    return plates[0]?.plate||null;
  }
  function edibleFoodContainers(a){return Object.values(state.objects).filter(c=>c.canEatFrom&&(c.contents?.food||0)>.05&&(!holderOf(c.id)||holderOf(c.id)?.id===a?.id));}
  function availableFoodAmount(a){return edibleFoodContainers(a).reduce((sum,c)=>sum+(c.contents?.food||0),0);}
  function chooseFoodSource(a,{readyOnly=false}={}){const source=edibleFoodContainers(a).filter(c=>!readyOnly||SP.hasRole(c,'readyFood')).map(c=>({c,d:targetTraversalCost(a,{kind:'object',id:c.id},'eatFrom')})).filter(x=>Number.isFinite(x.d)).sort((x,y)=>x.d-y.d||(x.c.servingDish?0:1)-(y.c.servingDish?0:1));return source[0]?.c||null;}
  function servingDishes(a){return Object.values(state.objects).filter(c=>c.servingDish&&c.portable&&O.canHoldObject(state,a,c)&&(!holderOf(c.id)||holderOf(c.id)?.id===a.id)&&!Object.entries(c.contents||{}).some(([r,v])=>r!=='food'&&v>.05)).map(c=>({c,d:targetTraversalCost(a,{kind:'object',id:c.id},'pickup'),filled:(c.contents?.food||0)>.05})).filter(x=>Number.isFinite(x.d)).sort((x,y)=>(y.filled?1:0)-(x.filled?1:0)||x.d-y.d).map(x=>x.c);}
  function mealSlots(a){return SP.allSlots(state).filter(s=>SP.slotAllows(s,a)&&SP.slotPoseFits?.(s,a,'sitting')&&SP.slotAvailable(state,s.id,a.id)&&(s.mealSeat||s.canRest)).map(s=>{const result=SP.bestSlotApproachResult(state,s,a,{mode:'walk'});return result?{slot:s,position:result.position,d:result.traversalCost,penalty:s.mealSeat?0:8,noise:SP.noiseAt(state,s.position)}:null;}).filter(x=>x&&Number.isFinite(x.d)).sort((x,y)=>(x.penalty+x.d+x.noise*.15)-(y.penalty+y.d+y.noise*.15));}
  function physicalMealSeatCanReach(a,slot,mealId){
    const meal=state.objects[mealId];
    if(!meal||!F.hasMeal(meal)||F.remainingGrams(meal)<=0)return false;
    // Ephemeral observation of a candidate posture. Does not change occupancy.
    const seated={...a,position:{...slot.position},posture:{kind:'sitting',slotId:slot.id,furnitureId:slot.furnitureId}};
    return SP.isAtInteraction(state,seated,{kind:'object',id:mealId},'eatFrom');
  }
  function clearPhysicalMealSeat(a,p){
    if(p.mealSeatId)releaseReservation('slot:'+p.mealSeatId,a);
    delete p.mealSeatId;delete p.mealSeatApproach;
    p.phase='toMeal';
  }
  function resourceSources(resource,a,{excludeId=null}={}){const candidates=[];for(const s of Object.values(state.sources)){if(s.id!==excludeId&&s.resource===resource&&amountAt(s.id,resource)>0)candidates.push({id:s.id,kind:'source'});}for(const c of Object.values(state.objects)){if(c.id===excludeId||amountAt(c.id,resource)<=0)continue;const h=holderOf(c.id);if(h&&h.id!==a.id)continue;candidates.push({id:c.id,kind:'object'});}return candidates.map(t=>({t,d:targetTraversalCost(a,t,'fill')})).filter(x=>Number.isFinite(x.d)).sort((x,y)=>x.d-y.d)[0]?.t||null;}
  function directDrinkContainers(resource,a){return Object.values(state.objects).filter(c=>c.canDrinkFrom&&amountAt(c.id,resource)>0&&(!holderOf(c.id)||holderOf(c.id)?.id===a.id)).map(c=>({c,d:targetTraversalCost(a,{kind:'object',id:c.id},'drinkFrom')})).filter(x=>Number.isFinite(x.d)).sort((x,y)=>x.d-y.d)[0]?.c||null;}
  function drinkVesselAccessCost(a,r,c,desperate=a.needs.thirst>=88){
    if(!c.portable||!c.canDrinkFrom||!O.canHoldObject(state,a,c))return Infinity;
    const holder=holderOf(c.id);
    if(holder&&holder.id!==a.id)return Infinity;
    if(!desperate&&Object.entries(c.contents||{}).some(([x,v])=>x!==r&&v>.1))return Infinity;
    return holder?.id===a.id||a.held===c.id?0:targetTraversalCost(a,{kind:'object',id:c.id},'pickup');
  }
  function hasReachableResourceSourceForVessels(r,a,vesselIds){
    if(!vesselIds?.length)return false;
    for(const source of Object.values(state.sources)){
      if(source.resource!==r||amountAt(source.id,r)<=0)continue;
      if(Number.isFinite(targetTraversalCost(a,{kind:'source',id:source.id},'fill')))return true;
    }
    for(const c of Object.values(state.objects)){
      if(amountAt(c.id,r)<=0||!vesselIds.some(id=>id!==c.id))continue;
      const holder=holderOf(c.id);
      if(holder&&holder.id!==a.id)continue;
      if(Number.isFinite(targetTraversalCost(a,{kind:'object',id:c.id},'fill')))return true;
    }
    return false;
  }
  function chooseDrinkVessel(a,r){
    const desperate=a.needs.thirst>=88,candidates=[];
    for(const c of Object.values(state.objects)){
      const d=drinkVesselAccessCost(a,r,c,desperate);
      if(Number.isFinite(d))candidates.push({c,d});
    }
    candidates.sort((x,y)=>{const sx=(x.c.drinkPreference??.5)*45+(amountAt(x.c.id,r)>0?25:sumContents(x.c)<=.1?12:0)-x.d*4,sy=(y.c.drinkPreference??.5)*45+(amountAt(y.c.id,r)>0?25:sumContents(y.c)<=.1?12:0)-y.d*4;return sy-sx||String(x.c.id).localeCompare(String(y.c.id));});
    for(const {c} of candidates){
      if(amountAt(c.id,r)>=4)return c;
      if(hasReachableResourceSourceForVessels(r,a,[c.id]))return c;
    }
    return null;
  }
  function logisticsContainerCanCarry(c,resource){return SP.hasRole(c,'logisticsContainer')&&c.portable&&(!c.transportResources?.length||c.transportResources.includes(resource))&&!Object.entries(c.contents||{}).some(([r,v])=>r!==resource&&v>.05);}
  function logisticsContainers(resource,a){return Object.values(state.objects).filter(c=>logisticsContainerCanCarry(c,resource)&&O.canHoldObject(state,a,c)&&capacityLeft(c.id)>.05).filter(c=>{const holder=holderOf(c.id),reserved=reservationOwner(`object:${c.id}`);return (!holder||holder.id===a.id)&&(!reserved||reserved.id===a.id);}).map(c=>({c,d:targetTraversalCost(a,{kind:'object',id:c.id},'pickup'),empty:sumContents(c)})).filter(x=>Number.isFinite(x.d)).sort((x,y)=>x.empty-y.empty||x.d-y.d).map(x=>x.c);}
  function sourceForRestock(job,a){if(job.sourceRole==='resourceSource'){const sources=SP.entitiesWithRole(state,job.sourceRole,['sources']).filter(s=>s.resource===job.resource&&amountAt(s.id,job.resource)>0);return sources.map(s=>({id:s.id,kind:'source',d:targetTraversalCost(a,{kind:'source',id:s.id},'fill')})).sort((x,y)=>x.d-y.d)[0]||null;}const sources=containersByRole(job.sourceRole).filter(c=>amountAt(c.id,job.resource)>0);return sources.map(c=>({id:c.id,kind:'object',d:targetTraversalCost(a,{kind:'object',id:c.id},'takeResource')})).sort((x,y)=>x.d-y.d)[0]||null;}
  function restockJobs(a){const jobs=[];for(const c of Object.values(state.objects)){const r=c.restock;if(!r)continue;const current=amountAt(c.id,r.resource);if(current>=r.low)continue;const source=sourceForRestock(r,a);if(!source)continue;const carrier=r.strategy==='logisticsContainer'?logisticsContainers(r.resource,a)[0]:null;if(r.strategy==='logisticsContainer'&&!carrier)continue;jobs.push({destinationId:c.id,sourceId:source.id,sourceKind:source.kind,resource:r.resource,strategy:r.strategy,carrierId:carrier?.id||null,urgency:r.low-current,score:38+(r.low-current)});}return jobs.sort((x,y)=>y.score-x.score);}
  function activeSupplyActor(){return Object.values(state.agents).find(a=>a.action?.kind==='externalSupply'&&a.action.mode===undefined)||null;}
  function worldExitFor(a){return (SP.allExits?.(state)||[]).filter(exit=>SP.exitStructurallyAvailable?.(state,exit)).map(exit=>({exit,d:routeBurden(a,exit.access)})).filter(x=>Number.isFinite(x.d)).sort((x,y)=>x.d-y.d||x.exit.id.localeCompare(y.exit.id))[0]?.exit||null;}
  function externalSupplyDestination(){return containersByRole('externalSupplyDestination')[0]||null;}
  // Query-local Sleep authority. Unknown local noise is not an observed zero.
  function bodyNeedDisturbance(n){return n<=70?0:n<=94?(n-70)*90/24:90+(n-94);}
  function evaluateSleepDisturbance(st,a,{phase='candidate',position=null,intensity=null}={}){
    if(phase==='interaction')return {phase,kind:'instantaneous',intensity,wakeChance:interactionWakeChance(a,intensity??0),evaluatedTick:st.tick};
    const n=a.needs,bias=circadianSleepBias(a,st.minute),resistance=Math.max(0,n.sleepNeed+.25*bias);
    const hunger=bodyNeedDisturbance(n.hunger),thirst=bodyNeedDisturbance(n.thirst),bodyDisturbance=Math.max(hunger,thirst);
    const noise=position?SP.noiseAt(st,position):null,q=noise==null?null:noise/sleepProfile(a).noiseWakeThreshold;
    const noiseDisturbance=q==null?null:q<=.5?0:q<=1?(q-.5)*180:Math.min(100,90+(q-1)*10);
    const disturbance=Math.max(bodyDisturbance,noiseDisturbance??0),primaryReason=disturbance===0?null:thirst===disturbance?'thirst':hunger===disturbance?'hunger':'noise';
    return {phase,kind:'persistent',evaluatedTick:st.tick,resistance,circadianBias:bias,sleepNeed:n.sleepNeed,hunger:n.hunger,thirst:n.thirst,hungerDisturbance:hunger,thirstDisturbance:thirst,noise,noiseDisturbance,noiseKnown:position!=null,position:position?{...position}:null,bodyDisturbance,disturbance,primaryReason,entryAllowed:disturbance===0||resistance>=disturbance+4,maintenanceAllowed:resistance>=disturbance,utilityPenalty:.2*bodyDisturbance};
  }
  function sleepBodyEligibility(st,a){
    const p=sleepProfile(a),evidence=evaluateSleepDisturbance(st,a);
    const reason=a.needs.sleepNeed<p.minimumSleepNeed?'minimumSleepNeed':sleepPropensity(a,st.minute)<p.sleepOpportunityThreshold?'sleepPropensity':!evidence.entryAllowed?'persistentDisturbance':null;
    return {eligible:reason===null,reason,evidence};
  }
  function assessSleepOpportunity(st,a,slot,{phase='opportunity'}={}){
    const here=SP.nodeForAgent?.(st,a)||a.position,same=(x,y)=>!!x&&!!y&&(SP.nodeSame?.(st,x,y)??SP.same(x,y));
    const local=!!slot&&(same(here,slot.position)||(SP.slotApproachNodes?.(st,slot,a,'walk')||[]).some(node=>same(here,node)));
    return evaluateSleepDisturbance(st,a,{phase,position:local?slot.position:null});
  }
  function sleepOpportunityTargets(st,a,targets=SP.sleepTargets(st,a)){
    return targets.filter(t=>assessSleepOpportunity(st,a,SP.getSlot(st,t.id)).entryAllowed);
  }
  function blockedSleepOpportunity(st,a,targets,excludeTarget=null){
    for(const t of targets){if(t.id===excludeTarget)continue;const evidence=assessSleepOpportunity(st,a,SP.getSlot(st,t.id));if(!evidence.entryAllowed)return {slotId:t.id,evidence};}
    const SC=window.SimSleepConflict;
    for(const item of SC?.selfSleepAssociations?.(st,a)||[]){if(item.slot.id===excludeTarget||SP.sleepTargetExclusion?.(st,a,item.slot.id)?.reason!=='occupied')continue;const evidence=assessSleepOpportunity(st,a,item.slot);if(!evidence.entryAllowed)return {slotId:item.slot.id,evidence};}
    return null;
  }
  function assessSleepAdmission(st,a){
    const body=sleepBodyEligibility(st,a);if(!body.eligible)return body;
    const targets=SP.sleepTargets(st,a),legal=sleepOpportunityTargets(st,a,targets),SC=window.SimSleepConflict;
    const conflict=SC?.hasPreferredSleepConflict?.(st,a),approach=SC?.hasPreferredSleepApproachOpportunity?.(st,a);
    if(legal.length||conflict||approach)return body;
    const blocked=blockedSleepOpportunity(st,a,targets);
    return {eligible:false,reason:blocked?'persistentDisturbance':'noSleepOpportunity',evidence:blocked?.evidence||body.evidence,slotId:blocked?.slotId||null};
  }
  function sleepChoice(a){
    const admission=assessSleepAdmission(state,a);if(!admission.eligible)return null;
    const p=sleepProfile(a),bias=admission.evidence.circadianBias,n=a.needs;
    const score=Math.max(0,42+n.sleepNeed*.55+Math.max(-8,bias*.55)+Math.max(0,n.fatigue-65)*.15-admission.evidence.utilityPenalty);
    return {id:'sleep',score,why:[`睡眠需求 ${Math.round(n.sleepNeed)}`,`${circadianPatternName(p.circadianPattern)}節律與目前時段共同影響睡眠傾向`]};
  }
  function deferSleepEntry(a,p,evidence,reason='persistentDisturbance',{slotId=null,bidId=null}={}){
    const intent=a.activeIntent,decisionId=p?.decisionId||(a.decisionEvidence?.intentId===intent?.id?a.decisionEvidence?.id:null)||null;
    const eventId=addEvent(a.name+'目前的睡眠安排不成立，尚未入睡。','system',bidId?[bidId]:[],{actor:a.id,owner:a.id,visibility:'private',action:'sleepEntryDeferred',phase:p?.phase||'admission',intentId:p?.intentId||intent?.id||null,decisionId,reason,slot:slotId,disturbanceEvidence:evidence,position:positionRef(a.position)});
    if(p&&a.action===p)finishAction(a,{dropHeld:false});
    else if(!a.action&&intent?.kind==='sleep')a.activeIntent=null;
    return eventId;
  }
  function firstReachableFoodSource(a,{readyOnly=false}={}){for(const c of edibleFoodContainers(a)){if(readyOnly&&!SP.hasRole(c,'readyFood'))continue;const reachable=Number.isFinite(targetTraversalCost(a,{kind:'object',id:c.id},'eatFrom'));if(activeCandidateTrace)noteCandidateFeasibility('directEatEvidence',{sourceId:c.id,reason:reachable?'legacyFood.reachable':'legacyFood.routeUnavailable'});if(reachable)return c;}if(activeCandidateTrace)noteCandidateFeasibility('directEatEvidence',{reason:'legacyFood.noReachableSource',readyOnly});return null;}
  function firstReachableDirectDrinkContainer(r,a){for(const c of Object.values(state.objects)){if(!c.canDrinkFrom||amountAt(c.id,r)<=0)continue;const h=holderOf(c.id);if(h&&h.id!==a.id)continue;if(Number.isFinite(targetTraversalCost(a,{kind:'object',id:c.id},'drinkFrom')))return c;}return null;}
  function canSatisfyHunger(a){
    if(!a)return false;
    if(chooseMealSource(a))return true;
    if(a.kind==='cat'||a.needs.hunger>=82)return !!firstReachableFoodSource(a);
    let reachableDish=false;
    for(const dish of Object.values(state.objects)){
      if(!dish.servingDish||!dish.portable||!O.canHoldObject(state,a,dish))continue;
      const holder=holderOf(dish.id);if(holder&&holder.id!==a.id)continue;
      if(Object.entries(dish.contents||{}).some(([r,v])=>r!=='food'&&v>.05))continue;
      if(!Number.isFinite(targetTraversalCost(a,{kind:'object',id:dish.id},'pickup')))continue;
      reachableDish=true;if(amountAt(dish.id,'food')>.05)return true;
    }
    if(reachableDish&&firstReachableFoodSource(a,{readyOnly:true}))return true;
    return !!firstReachableFoodSource(a);
  }
  function canDrinkResource(a,r){
    if(!a)return false;
    if(a.kind==='cat')return !!firstReachableDirectDrinkContainer(r,a);
    const desperate=a.needs.thirst>=88,refillVesselIds=[];
    for(const vessel of Object.values(state.objects)){
      const d=drinkVesselAccessCost(a,r,vessel,desperate);
      if(!Number.isFinite(d))continue;
      if(amountAt(vessel.id,r)>=4)return true;
      refillVesselIds.push(vessel.id);
    }
    return hasReachableResourceSourceForVessels(r,a,refillVesselIds);
  }

  function petAnimalAppeal(a){const last=a.metrics?.lastPetAnimalTick;return last==null?1:Math.min(1,(state.tick-last)/PET_ANIMAL_APPEAL_RECOVERY_TICKS);}
  // Single owner of what a Human gains from petting, shared by asleep and awake animals.
  function applyPetAnimalRelief(a,relief){const social=Number(a.needs?.social)||0;if(social>PET_ANIMAL_SOCIAL_FLOOR)a.needs.social=clamp(Math.max(PET_ANIMAL_SOCIAL_FLOOR,social-relief));a.metrics.lastPetAnimalTick=state.tick;}
  function baseUtilityForAction(a,id){
    const n=a?.needs||{},traits=a?.traits||{};
    switch(id){
      case'eat':return (n.hunger||0)<NEED_START_THRESHOLDS.hunger?0:(n.hunger||0)*1.08+12;
      case'drinkWater':return a?.kind==='cat'?(n.thirst||0)*1.05+8:(n.thirst||0)<NEED_START_THRESHOLDS.thirst?0:(n.thirst||0)*1.18+10;
      case'drinkAlcohol':return a?.kind==='human'?(n.thirst||0)*.42+(T.value(a,'alcoholLike'))*34+(a.status?.intoxication<35?6:-18):0;
      case'rest':return a?.kind==='cat'?Math.max(0,Math.min(n.fatigue||0,72)-15)*1.05+8:Math.max(0,Math.min(n.fatigue||0,68)-18)*1.25+9;
      case'sleep':return sleepChoice(a)?.score||0;
      case'talk':return a?.kind==='human'?Math.max(0,(n.social||0)-18)*.9:0;
      case'petAnimal':return a?.kind==='human'?(8+(T.value(a,'animalAffinity'))*18)*petAnimalAppeal(a)+(n.social||0)*.18:0;
      case'seekHuman':return isAnimalAgent(a)?Math.max(0,(n.social||0)-10)*.95:0;
      case'cleanFloor':{const local=localCleanFloorOpportunity(a);return local?15+local.amount*.9+(a.wellbeing?.safety||0)*.08:0;}
      case'groom':return a?.kind==='cat'?(n.groomingNeed||0)*.83+Object.values(a.contacts?.paws||{}).reduce((x,y)=>x+y,0)*.9+18:0;
      case'wander':return a?.kind==='cat'?20+(T.value(a,'curious'))*25:10;
      default:return 0;
    }
  }

  function decisionContributorsForAction(a,id,option={}){
    const n=a?.needs||{},traits=a?.traits||{},out=[];
    const add=(kind,key,value,extra={})=>out.push({kind,key,value:Number.isFinite(Number(value))?Number(value):value,role:'motivation',...extra});
    switch(id){
      case'eat':add('need','hunger',n.hunger||0);break;
      case'drinkWater':add('need','thirst',n.thirst||0);break;
      case'drinkAlcohol':add('need','thirst',n.thirst||0);add('trait','alcoholLike',T.value(a,'alcoholLike'),{role:'modifier'});add('status','intoxication',a?.status?.intoxication||0,{role:'modifier'});break;
      case'rest':add('need','fatigue',n.fatigue||0);break;
      case'sleep':{const evidence=evaluateSleepDisturbance(state,a);add('need','sleepNeed',n.sleepNeed||0);add('circadian','sleepBias',evidence.circadianBias,{role:'modifier'});if((n.fatigue||0)>65)add('need','fatigue',n.fatigue||0,{role:'modifier'});add('sleepDisturbance','persistentBody',-evidence.utilityPenalty,{role:'modifier',evidence});break;}
      case'talk':add('need','social',n.social||0);break;
      case'petAnimal':add('need','social',n.social||0);add('trait','animalAffinity',T.value(a,'animalAffinity'),{role:'modifier'});break;
      case'seekHuman':add('need','social',n.social||0);break;
      case'cleanFloor':{const local=localCleanFloorOpportunity(a);if(local)add('environment','wetFloorAmount',local.amount,{role:'trigger',source:'floorContact',observedTick:local.observedTick,nodeKey:local.nodeKey});add('wellbeing','safety',a?.wellbeing?.safety||0,{role:'modifier'});break;}
      case'groom':{const residue=Object.values(a?.contacts?.paws||{}).reduce((sum,value)=>sum+(Number(value)||0),0);add('need','groomingNeed',n.groomingNeed||0);if(residue>.001)add('body','pawResidue',residue,{role:'trigger'});break;}
      case'wander':if(a?.kind==='cat')add('trait','curious',T.value(a,'curious'));break;
      case'restockContainer':{const job=option?.job||option;add('environment','resourceLow',job?.urgency??null,{role:'trigger',destinationId:job?.destinationId||option?.destinationId||null,resource:job?.resource||option?.resource||null});break;}
      case'externalSupply':if(option.mode==='physicalIngredient'){add('need','hunger',n.hunger||0);add('need','fatigue',n.fatigue||0,{role:'modifier'});break;}add('environment','supplyLow',Math.max(0,(state.supply?.trigger||0)-foodStock()),{role:'trigger',resource:option?.resource||null,threshold:state.supply?.trigger||0,currentStock:foodStock()});add('need','fatigue',n.fatigue||0,{role:'modifier'});add('need','sleepNeed',n.sleepNeed||0,{role:'modifier'});break;
    }
    return out;
  }

  function applyLearnedHabitDecisionContribution(a,option){
    const baseContributors=option.decisionContributors||decisionContributorsForAction(a,option.id,option);
    const H=window.SimDailyLifeLearnedHabit,contribution=H?.decisionContributionForOption?.(state,a,option)||null;
    if(!contribution)return {...option,decisionContributors:baseContributors,score:Math.max(0,option.score+rand(-5,5))};
    const delta=Number(contribution.scoreDelta),cap=Number(H.LEARNED_HABIT_MAX_DECISION_DELTA);
    if(!Number.isFinite(delta)||delta<0||!Number.isFinite(cap)||delta>cap||!contribution.contributor)throw new Error('Learned Habit decision contribution must be bounded and traceable.');
    return {...option,decisionContributors:[...baseContributors,contribution.contributor],score:Math.max(0,option.score+delta+rand(-5,5))};
  }
  function applyStandingResponsibilityDecisionContribution(a,option){
    const S=window.SimStandingResponsibility,contribution=S?.decisionContributionForOption?.(state,a,option)||null;
    if(!contribution)return option;
    const delta=Number(contribution.scoreDelta),cap=Number(S.STANDING_RESPONSIBILITY_MAX_DECISION_DELTA);
    if(!Number.isFinite(delta)||delta<0||!Number.isFinite(cap)||delta>cap||!contribution.contributor)throw new Error('Standing Responsibility decision contribution must be bounded and traceable.');
    return {...option,decisionContributors:[...(option.decisionContributors||decisionContributorsForAction(a,option.id,option)),contribution.contributor],score:Math.max(0,option.score+delta)};
  }

  function options(a){const o=[],cleanup=localCleanFloorOpportunity(a);if(a.kind==='human'){const eatAvailable=canSatisfyHunger(a);if(activeCandidateTrace)noteCandidateFeasibility('directEat',{available:eatAvailable});if(eatAvailable)o.push({id:'eat',score:baseUtilityForAction(a,'eat'),why:['飢餓','目前有可實際完成的進食方案']});if(canDrinkResource(a,'water'))o.push({id:'drinkWater',score:baseUtilityForAction(a,'drinkWater'),why:['口渴','目前有可實際完成的取水與飲用方案']});if(canDrinkResource(a,'alcohol'))o.push({id:'drinkAlcohol',score:baseUtilityForAction(a,'drinkAlcohol'),why:['口渴與飲酒偏好','目前有可實際完成的飲酒方案']});o.push({id:'rest',score:baseUtilityForAction(a,'rest'),why:['中度疲勞','短休只處理活動疲勞，不會清除睡眠需求']});const sleep=sleepChoice(a);if(sleep)o.push(sleep);if(nearestAgent(a,'human',{allowSleeping:false}))o.push({id:'talk',score:baseUtilityForAction(a,'talk'),why:['社交需求','普通聊天只會選擇清醒的人']});const animal=nearestPettableAnimal(a);if(animal)o.push({id:'petAnimal',targetAgent:animal.id,score:baseUtilityForAction(a,'petAnimal'),why:['對動物的親和度','睡著的動物仍可被輕摸，但不保證醒來或回應']});if(cleanup)o.push({id:'cleanFloor',targetTile:cleanup.targetTile,score:baseUtilityForAction(a,'cleanFloor'),why:['腳下地面潮濕','降低滑倒與沾濕風險']});const job=restockJobs(a)[0];if(job)o.push({id:'restockContainer',job,score:job.score,why:[`${endpointName(job.destinationId)}的${resourceName(job.resource)}低於補充門檻`,'依容器 restock policy 尋找來源與物流容器']});const supplyDest=externalSupplyDestination(),resource=supplyDest?.preferredResource||'food',carrier=supplyDest?logisticsContainers(resource,a)[0]:null;if(foodStock()<state.supply.trigger&&!activeSupplyActor()&&supplyDest&&carrier&&worldExitFor(a)&&a.needs.fatigue<74&&a.needs.sleepNeed<82&&a.needs.thirst<82&&a.needs.hunger<82)o.push({id:'externalSupply',destinationId:supplyDest.id,resource,carrierId:carrier.id,score:58+(state.supply.trigger-foodStock())*.5-a.needs.fatigue*.18-a.needs.sleepNeed*.12,why:['食物總庫存低於補給門檻','會先拿可用物流容器再外出補給']});o.push({id:'wander',score:baseUtilityForAction(a,'wander')+rand(0,14),why:['沒有更迫切的需求時會閒晃']});}else{const eatAvailable=canSatisfyHunger(a);if(activeCandidateTrace)noteCandidateFeasibility('directEat',{available:eatAvailable});if(eatAvailable)o.push({id:'eat',score:baseUtilityForAction(a,'eat'),why:['飢餓','有可接近並能直接吃的食物']});o.push({id:'groom',score:baseUtilityForAction(a,'groom'),why:['理毛需求','腳掌異物會提高舔毛意願']});o.push({id:'rest',score:baseUtilityForAction(a,'rest'),why:['中度疲勞','短休只處理活動疲勞，可選沙發或安全乾燥地面']});const sleep=sleepChoice(a);if(sleep)o.push(sleep);if(isAnimalAgent(a)&&a.needs.social>14&&nearestAgent(a,'human'))o.push({id:'seekHuman',score:baseUtilityForAction(a,'seekHuman'),why:['社交需求','動物可以靠近睡著的人；聲音與碰觸只形成喚醒刺激，不保證對方醒來']});o.push({id:'wander',score:baseUtilityForAction(a,'wander')+rand(0,16),why:['探索傾向']});if(canDrinkResource(a,'water'))o.push({id:'drinkWater',score:baseUtilityForAction(a,'drinkWater'),why:['口渴']});}o.push(...providerDecisionOptions(a,o));
    const ranked=applyNeedDrivenIntentChains(state,a,o).map(x=>applyLearnedHabitDecisionContribution(a,x)).map(x=>applyStandingResponsibilityDecisionContribution(a,x));
    const refs=activeCandidateTrace?new Map(ranked.map((option,i)=>[option,activeCandidateTrace.rankedRefs[i]])):null;
    ranked.sort((a,b)=>b.score-a.score);
    if(refs)noteCandidateFeasibility('finalRanking',{candidates:ranked.map((option,i)=>({...diagnosticCandidate(option),candidateRef:refs.get(option),disposition:i===0?'candidateSelected':'candidateLost'}))});
    return ranked;
  }
  function choose(a){
    if(!candidateFeasibilitySink){const os=options(a),pick=os[0];state.thoughts[a.id]={options:os,pick,tick:state.tick};return pick;}
    if(activeCandidateTrace)throw new Error('Unexpected nested initial candidate trace');
    const trace={tick:state.tick,actor:a.id,actorKind:a.kind,hunger:a.needs?.hunger??null,events:[]};
    let os;
    activeCandidateTrace=trace;
    try{os=options(a);}finally{activeCandidateTrace=null;}
    const pick=os[0];state.thoughts[a.id]={options:os,pick,tick:state.tick};
    candidateFeasibilitySink({tick:trace.tick,actor:trace.actor,actorKind:trace.actorKind,hunger:trace.hunger,events:trace.events});
    return pick;
  }

  function randomFloorTile(a){const tiles=Object.values(state.map.tiles).filter(t=>SP.walkable(state,t)),costs=SP.traversalCosts(state,a,tiles),eligible=tiles.filter((t,i)=>Number.isFinite(costs[i])&&costs[i]>0);if(!eligible.length)return null;return eligible[Math.floor(rand(0,eligible.length))];}
  function normalizeCarryPlacement(target){if(!target||!['floor','slot'].includes(target.kind))return null;return target.kind==='floor'?{kind:'floor',position:target.position?{...target.position}:null}:{kind:'slot',id:target.id,posture:target.posture||null};}
  // Bounded observation execution. Consumers supply only admitted opportunities
  // and a current sensory predicate; the Action owns movement, turns and retry.
  const OBSERVATION_ACQUISITION_VERSION='observation-acquisition-v1',OBSERVATION_RETRY_TICKS=32;
  const observationPurposes=new Map();
  function registerObservationPurpose(id,provider){
    if(typeof id!=='string'||!id||typeof provider?.options!=='function'||typeof provider?.observed!=='function'||observationPurposes.has(id))throw new Error('Invalid or duplicate observation purpose: '+id);
    observationPurposes.set(id,Object.freeze({...provider}));
  }
  function observationPurpose(id){const p=observationPurposes.get(id);if(!p)throw new Error('Unknown observation purpose: '+id);return p;}
  function sameObservationOpportunity(record,choice){return record.purpose===choice.observationPurpose&&record.mode===choice.mode&&record.sourceId===(choice.mode==='local'?null:choice.sourceId);}
  function observationRetryAllowed(st,a,choice){
    const prior=(a.observationFailures||[]).find(x=>sameObservationOpportunity(x,choice));
    return !prior||st.tick>=prior.endedTick+OBSERVATION_RETRY_TICKS||choice.decisionContributors?.some(x=>x.sourceEventId&&x.observedTick>prior.endedTick)===true;
  }
  function buildObservationAction(a,choice,base){
    const purpose=observationPurpose(choice.observationPurpose);
    if(choice.observedTick!==state.tick)return null;
    const accepted=purpose.options(state,a,null).find(x=>x.mode===choice.mode&&x.sourceId===choice.sourceId&&SP.nodeSame(state,x.targetTile,choice.targetTile));
    if(!accepted||!observationRetryAllowed(state,a,accepted))return null;
    return {...base,phase:accepted.mode==='local'?'observe':'approach',observationPurpose:accepted.observationPurpose,mode:accepted.mode,sourceId:accepted.sourceId,targetTile:{...accepted.targetTile},deadline:state.tick+Math.max(12,Math.ceil(accepted.travelTime*3)+MAX_INTERACTION_WAIT)};
  }
  function settleObservation(a,p,outcome,causeIds=[]){
    if(outcome!=='observed'&&outcome!=='invalidated'){
      a.observationFailures=(a.observationFailures||[]).filter(x=>state.tick<x.endedTick+OBSERVATION_RETRY_TICKS&&!sameObservationOpportunity(x,p));
      a.observationFailures.push({purpose:p.observationPurpose,mode:p.mode,sourceId:p.mode==='local'?null:p.sourceId,endedTick:state.tick});
    }
    addEvent(a.name+'結束本次觀察。','system',causeIds,{actor:a.id,action:'observeArea',phase:'complete',visibility:'private',observationPurpose:p.observationPurpose,sourceId:p.sourceId,mode:p.mode,outcome,position:positionRef(a.position)});
    finishAction(a,{dropHeld:false});
  }
  function stepObservation(a,p){
    const purpose=observationPurpose(p.observationPurpose),anchor=state.furniture?.[p.sourceId],P=window.SimPerception,L=locomotionRuntime();
    if(!anchor||anchor.passageYielding||a.held||a.offMap){settleObservation(a,p,'invalidated');return;}
    if(state.tick>p.deadline){settleObservation(a,p,'deadline');return;}
    if(p.phase==='approach'){
      if(!atSpatialPosition(a,p.targetTile)||a.posture?.slotId){
        const before=SP.nodeForAgent(state,a),posture=a.posture?.kind;
        if(a.posture?.slotId)standUp(a,p.targetTile);else moveToExact(a,p.targetTile,'前往已知觀測位置');
        if(a.action!==p)return;
        const unavailable=a.locomotion?.phase==='idle'&&posture===a.posture?.kind&&SP.nodeSame(state,before,SP.nodeForAgent(state,a));
        p.wait=unavailable?p.wait+1:0;if(p.wait>=MAX_INTERACTION_WAIT)settleObservation(a,p,'routeUnavailable');return;
      }
      const contacts=[...SP.supportContactNodes(state,p.sourceId,a),...SP.interactionPositions(state,{kind:'furniture',id:p.sourceId},a,'default')];
      if(!contacts.some(node=>SP.nodeSame(state,node,p.targetTile))){settleObservation(a,p,'invalidated');return;}
      p.phase='observe';p.wait=0;
    }
    if(p.phase!=='observe')throw new Error('Unknown observation phase: '+p.phase);
    if(!atSpatialPosition(a,p.targetTile)){settleObservation(a,p,'invalidated');return;}
    if(P.lacksVisualPoseEnvelopeForSupportedLocomotion(a)){settleObservation(a,p,'visualPoseUnavailable');return;}
    if(purpose.observed(state,a)){settleObservation(a,p,'observed');return;}
    const dirs=L.FACING_DIRECTIONS,reverse=dirs[(dirs.indexOf(a.facing)+4)%8],turn=L.beginTurnExecution(a,reverse);
    L.completeTurnExecution(a,turn);
    const turnEventId=addEvent(a.name+'轉身觀察周圍。','normal',[],{actor:a.id,action:'observeArea',phase:'turn',fromFacing:turn.fromFacing,toFacing:turn.toFacing,angularCost:turn.angularCost,position:positionRef(a.position)});
    settleObservation(a,p,purpose.observed(state,a)?'observed':'notObserved',[turnEventId]);
  }

  // Container inspection shares the observation bounds and the Agent-private
  // failure list. It reads contents only, so it never reserves its target.
  const CONTAINER_INSPECTION_PURPOSE='containerInspection';
  function inspectionPlacement(st,target){
    if(target.kind!=='object')return {supportId:null,targetPosition:null};
    const object=st.objects[target.id],position=SP.objectPosition(st,target.id);
    return {supportId:object.supportId||object.containedBy||null,targetPosition:position?{x:position.x,y:position.y,z:position.z??0}:null};
  }
  function sameInspectionPlacement(x,y){
    const p=x.targetPosition,q=y.targetPosition;
    return x.supportId===y.supportId&&(!p||!q?p===q:p.x===q.x&&p.y===q.y&&p.z===q.z);
  }
  // `target` must come from containerInspectionTarget: its current sight or contact
  // is what makes a changed placement the actor's own evidence, not a hidden change.
  function containerInspectionRetryAllowed(st,a,target){
    const prior=(a.observationFailures||[]).find(x=>x.purpose===CONTAINER_INSPECTION_PURPOSE&&x.sourceId===target.id);
    if(!prior||st.tick>=prior.endedTick+OBSERVATION_RETRY_TICKS||!sameInspectionPlacement(prior,inspectionPlacement(st,target)))return true;
    const own=a.containerObservations?.find(x=>x.containerId===target.id);
    if(own&&Math.max(own.observedTick??-1,own.lastChangedTick??-1)>prior.endedTick)return true;
    // Contact is new evidence only when the failed attempt never reached it.
    return !prior.atContact&&SP.isAtInteraction(st,a,{kind:target.kind,id:target.id},target.kind==='object'?'pickup':'default');
  }
  function recordInspectionFailure(a,p,atContact=false){
    a.observationFailures=(a.observationFailures||[]).filter(x=>state.tick<x.endedTick+OBSERVATION_RETRY_TICKS&&!(x.purpose===CONTAINER_INSPECTION_PURPOSE&&x.sourceId===p.sourceId));
    a.observationFailures.push({purpose:CONTAINER_INSPECTION_PURPOSE,mode:'container',sourceId:p.sourceId,
      supportId:p.supportId,targetPosition:p.targetPosition?{...p.targetPosition}:null,atContact,endedTick:state.tick});
  }

  function buildAction(a,choice){
    if(!a||!choice?.id)return null;
    const base={kind:choice.id,phase:'start',started:state.tick,wait:0};let action=null;
    switch(choice.id){
      case'eat':action=canSatisfyHunger(a)?{...base,phase:'prepare',mealStartHunger:a.needs.hunger}:null;break;
      case'drinkWater':case'drinkAlcohol':{const resource=choice.id==='drinkWater'?'water':'alcohol';if(!canDrinkResource(a,resource)){action=null;break;}if(a.kind==='cat'){const src=choice.targetObject?state.objects[choice.targetObject]:directDrinkContainers(resource,a),valid=!!src&&src.canDrinkFrom&&amountAt(src.id,resource)>.05&&(!holderOf(src.id)||holderOf(src.id)?.id===a.id)&&Number.isFinite(targetTraversalCost(a,{kind:'object',id:src.id},'drinkFrom'));action=valid?{...base,phase:'move',targetObject:src.id,resource}:null;}else action={...base,phase:'chooseVessel',resource};break;}
      case'rest':action={...base,phase:'chooseSurface',restTicks:0};break;
      case'sleep':action=assessSleepAdmission(state,a).eligible?{...base,phase:'chooseSurface',sleepTicks:0}:null;break;
      case'talk':{const other=choice.targetAgent?state.agents[choice.targetAgent]:nearestAgent(a,'human',{allowSleeping:false});action=other&&!other.offMap?{...base,phase:'move',targetAgent:other.id}:null;break;}
      case'petAnimal':{const animal=choice.targetAgent?state.agents[choice.targetAgent]:nearestPettableAnimal(a);action=canPetAnimal(a,animal)?{...base,phase:'move',targetAgent:animal.id}:null;break;}
      case'seekHuman':{const h=choice.targetAgent?state.agents[choice.targetAgent]:nearestAgent(a,'human');action=h&&!h.offMap&&isAnimalAgent(a)?{...base,phase:'move',targetAgent:h.id}:null;break;}
      case'cleanFloor':{const local=localCleanFloorOpportunity(a);action=local&&(!choice.targetTile||SP.nodeSame(state,choice.targetTile,local.targetTile))?{...base,phase:'move',targetTile:local.targetTile,observedTick:local.observedTick}:null;break;}
      case'groom':action={...base,phase:'groom'};break;

      case'observeArea':action=buildObservationAction(a,choice,base);break;
      case'inspectContainer':{
        const target=window.SimEngine.containerInspectionTarget?.(state,a,choice.sourceId);
        if(target&&choice.observedTick===state.tick&&containerInspectionRetryAllowed(state,a,target))action={...base,phase:'approach',sourceId:target.id,containerKind:target.kind,
          ...inspectionPlacement(state,target),deadline:state.tick+Math.max(12,Math.ceil(target.cost*3)+MAX_INTERACTION_WAIT)};
        break;
      }
      case'transferContainedObjects':{
        const source=state.objects?.[choice.sourceId],target=SP.objectContainerTarget(state,choice.destinationId);
        const holder=source&&holderOf(source.id),affordance=target?.kind==='object'?'receive':'default';
        const autonomous=choice.autonomous===true;
        const accepted=autonomous?window.SimEngine.validatePhysicalUnloadingChoice?.(state,a,choice):null;
        if(autonomous&&!accepted)break;
        if(!autonomous&&(choice.objectClass!==undefined||choice.storageAssignmentId!==undefined))break;
        const valid=a.kind==='human'&&!a.offMap&&source?.portable===true&&source.objectContainment===true
          &&source.resourceContainer!==true&&source.id!==target?.id&&target?.entity.objectContainment===true
          &&(target.kind!=='object'||(target.entity.portable===true&&!holderOf(target.id)))
          &&(!a.held||a.held===source.id)&&(!holder||holder.id===a.id)&&O.canHoldObject(state,a,source)
          &&((autonomous&&a.held===source.id)||Number.isFinite(targetTraversalCost(a,{kind:'object',id:source.id},'pickup')))
          &&Number.isFinite(targetTraversalCost(a,{kind:target.kind,id:target.id},affordance));
        action=valid?{...base,phase:a.held===source.id?'toDestination':'toSource',sourceId:source.id,
          destinationId:target.id,observedIds:[],nextIndex:0,lastTransferEventId:null,itemId:null,...(autonomous?{autonomous:true,objectClass:accepted.objectClass,storageAssignmentId:accepted.storageAssignmentId}:{})}:null;
        break;
      }
      case'putAwayObject':{
        const assignment=state.objectStorageAssignments?.find(item=>item.id===choice.storageAssignmentId);
        const object=assignment&&state.objects?.[assignment.objectId],dest=assignment&&state.furniture?.[assignment.target?.id];
        const known=a.knownObjectStorageAssignmentIds?.includes(assignment?.id);
        const observed=choice.observed;
        const canPick=object&&['free','supported'].includes(SP.objectLocationState(state,object.id))&&!holderOf(object.id)&&O.canHoldObject(state,a,object);
        const currentEvidence=canPick&&!window.SimPerception?.lacksVisualPoseEnvelopeForSupportedLocomotion?.(a)&&window.SimPerception?.classifyObjectPointVisualAvailability?.(state,a,object);
        const available=canPick&&putAwayDestinationValid(assignment,dest)&&known&&a.kind==='human'&&!a.held&&observed?.observedTick===state.tick&&observed?.target?.id===object.id&&observed.visualAvailable===true&&currentEvidence?.visualAvailable===true&&Number.isFinite(targetTraversalCost(a,{kind:'object',id:object.id},'pickup'))&&(assignment.mode==='support'||Number.isFinite(targetTraversalCost(a,{kind:'furniture',id:dest.id},'default')));
        action=available?{...base,phase:'toObject',targetObject:object.id,destinationId:dest.id,storageAssignmentId:assignment.id,observedTick:state.tick}:null;
        break;
      }
      case'cookMeal':{
        if(choice.storageSourceId!=null){
          const plan=window.SimEngine?.validatePantryCookingChoice?.(state,a,choice);
          action=plan?{...base,phase:'toStorage',storageSourceId:plan.storageSourceId,sourceId:plan.sourceId,
            stationId:plan.stationId,potId:plan.potId,inputMode:'loadPot',recipeId:C.RECIPE_ID,progressTicks:0,pickupEventId:null,inputEventId:null}:null;
          break;
        }
        if(choice.inputMode!=null){
          const plan=window.SimEngine?.validateLoadedCookingChoice?.(state,a,choice);
          action=plan?{...base,phase:'toLoadedPot',ingredientId:plan.ingredientId,stationId:plan.stationId,potId:plan.potId,
            inputMode:'confirmLoadedInput',recipeId:C.RECIPE_ID,progressTicks:0,inputEventId:null}:null;
          break;
        }
        const context=choice.ingredientId&&choice.stationId?C.eligible(state,choice.ingredientId,choice.stationId,{potId:choice.potId}):null;
        const P=window.SimPerception,missingVisualPose=P?.lacksVisualPoseEnvelopeForSupportedLocomotion?.(a)===true,ingredientObservation=context&&!missingVisualPose&&P?.classifyObjectPointVisualAvailability?.(state,a,context.ingredient),potObservation=context&&!missingVisualPose&&P?.classifyObjectPointVisualAvailability?.(state,a,context.pot);
        const evidence=choice.observed,stationTarget={kind:'furniture',id:choice.stationId};
        const available=a.kind==='human'&&!a.offMap&&!a.held&&context?.location==='exposed'
          &&Number.isFinite(targetTraversalCost(a,{kind:'object',id:context.ingredient.id},'pickup'))
          &&Number.isFinite(targetTraversalCost(a,{kind:'object',id:context.pot.id},'receive'))
          &&evidence?.observedTick===state.tick&&evidence?.ingredientId===context.ingredient.id&&evidence?.potId===context.pot.id&&evidence?.sourceId===context.sourceId
          &&ingredientObservation?.visualAvailable===true&&potObservation?.visualAvailable===true
          &&(!reservationOwner('object:'+context.ingredient.id)||reservationOwner('object:'+context.ingredient.id).id===a.id)
          &&(!reservationOwner('object:'+context.pot.id)||reservationOwner('object:'+context.pot.id).id===a.id)
          &&(!reservationOwner('furniture:'+context.station.id)||reservationOwner('furniture:'+context.station.id).id===a.id)
          &&Number.isFinite(targetTraversalCost(a,stationTarget,'default'));
        action=available?{...base,phase:'toStation',ingredientId:context.ingredient.id,stationId:context.station.id,potId:context.pot.id,sourceId:context.sourceId,inputMode:'loadPot',recipeId:C.RECIPE_ID,progressTicks:0,pickupEventId:null,inputEventId:null}:null;
        break;
      }
      case'read':{
        const E=window.SimEngine,object=state.objects?.[choice.targetObject];
        if(Number.isFinite(E.readableAccess?.(state,a,object)?.traversalCost))action={...base,phase:'toBook',targetObject:object.id,feedbackUnits:0,feedbackGoal:E.READING.SESSION_TICKS};
        break;
      }
      case'wander':{const t=choice.targetTile||randomFloorTile(a);action={...base,phase:'move',targetTile:t?SP.clonePos(t):null,oneShot:true};break;}
      case'restockContainer':{const j=choice.job;if(j)action={...base,phase:j.strategy==='carryContainer'?'toContainer':'toCarrier',destinationId:j.destinationId,sourceId:j.sourceId,sourceKind:j.sourceKind,resource:j.resource,strategy:j.strategy,carrierId:j.carrierId||null};break;}
      case'externalSupply':{
        if(choice.mode==='physicalIngredient'){
          if(choice.resource!==undefined||choice.destinationId!==undefined)throw new Error('Physical Ingredient Supply cannot use Resource cargo or Resource destination.');
          if(choice.unitLimit!==undefined&&(!Number.isSafeInteger(choice.unitLimit)||choice.unitLimit<1))throw new Error('Physical Ingredient Supply unitLimit must be a positive integer.');
          const source=state.offMapIngredientSources?.[choice.sourceId],exit=source&&SP.getExit?.(state,source.exitId),carrier=state.objects?.[choice.carrierId];
          const autonomous=choice.autonomous===true;
          const accepted=autonomous?window.SimEngine.validatePhysicalReplenishmentChoice?.(state,a,choice):null;
          if(autonomous&&!accepted)break;
          if(source&&(autonomous||source.availableUnits>0)&&exit&&SP.exitStructurallyAvailable?.(state,exit)
            &&carrier?.portable===true&&carrier.objectContainment===true&&carrier.resourceContainer!==true
            &&O.canHoldObject(state,a,carrier)&&(autonomous||S.storageStatus(state,carrier.id).withinCapacity)){
            action={...base,mode:'physicalIngredient',phase:'toCarrier',sourceId:source.id,exitId:exit.id,
              carrierId:carrier.id,unitLimit:choice.unitLimit??null,workLeft:source.workTicksPerUnit,
              acquiredIds:[],lastAcquisitionEventId:null,exitEventId:null,...(autonomous?{autonomous:true,decisionObservationEventIds:accepted.decisionContributors.filter(x=>x.key==='containerFoodShortage'&&x.sourceEventId).map(x=>x.sourceEventId)}:{})};
          }
          break;
        }
        if(choice.mode!==undefined)throw new Error('Unknown externalSupply mode: '+String(choice.mode));
        const exit=choice.exitId?SP.getExit?.(state,choice.exitId):worldExitFor(a);
        if(exit&&choice.carrierId)action={...base,phase:'toCarrier',exitId:exit.id,destinationId:choice.destinationId,resource:choice.resource,carrierId:choice.carrierId,workLeft:Math.floor(rand(7,11)),produced:0};break;
      }
      case'carryAgent':{
        const A=agentCarryRuntime(),target=state.agents[choice.targetAgent],targetPlacement=normalizeCarryPlacement(choice.targetPlacement),existing=A?.relationForCarrier?.(state,a);
        if(!A||!target||!targetPlacement)break;
        const relocationMeta={originalConflictSlotId:choice.originalConflictSlotId||null,relocationContext:choice.relocationContext||null,conflictResolutionDecisionId:choice.conflictResolutionDecisionId||null,relocationOutcome:choice.relocationOutcome||'pending'};
        if(existing){if(existing.carriedAgentId===target.id)action={...base,phase:'toPlacement',targetAgent:target.id,targetPlacement,method:existing.method,cooperative:existing.responderMode==='cooperative',carryEstablishedEventId:choice.carryEstablishedEventId||null,...relocationMeta};break;}
        const feasibility=A.canEstablishCarry?.(state,a,target,{method:choice.method||A.METHOD,cooperative:choice.cooperative===true});
        if(feasibility?.ok)action={...base,phase:'toTarget',targetAgent:target.id,targetPlacement,method:choice.method||A.METHOD,cooperative:choice.cooperative===true,...relocationMeta};
        break;
      }
    }
    return action;
  }
  function startAction(a,choice){a.action=buildAction(a,choice);if(a.action)addEvent(`${a.name}開始準備${ZH[choice.id]||choice.id}。`,'system',[],{actor:a.id,action:choice.id,phase:'plan',planLifecycle:'initialProvisional',position:positionRef(a.position)});}
  function finishAction(a,{dropHeld=true}={}){releaseAgentReservations(a);if(dropHeld&&a.held)releaseHeld(a);clearLocomotionState(a);a.action=null;}
  function abortAction(a,reason,{dropHeld=true,causeIds=[]}={}){addEvent(`${a.name}放棄目前的行動。`,'normal',causeIds,{actor:a.id,action:'abort',actionKind:a.action?.kind||'',reason});finishAction(a,{dropHeld});}

  function restRecoveryInfo(a){const noise=SP.noiseAt(state,a.position);let surfaceQuality=.18,surfaceKind='standing',slot=null;if(a.posture?.kind==='sitting'&&a.posture.slotId){slot=SP.getSlot(state,a.posture.slotId);surfaceQuality=slot?.restQuality??.35;surfaceKind='seat';}else if(a.posture?.kind==='lying'&&a.posture.slotId){slot=SP.getSlot(state,a.posture.slotId);surfaceQuality=slot?.restQuality??.55;surfaceKind='lyingSurface';}else if(a.posture?.kind==='lying'){surfaceQuality=a.kind==='cat'?.42:.35;surfaceKind='floor';}const baseEfficiency=clamp(.92-noise*.025,.25,1.08),surfaceMultiplier=surfaceKind==='seat'?clamp(.90+surfaceQuality*.25,.9,1.15):surfaceKind==='lyingSurface'?clamp(.92+surfaceQuality*.28,.92,1.22):surfaceKind==='floor'?clamp(.82+surfaceQuality*.24,.78,1.05):.72,restEfficiency=clamp(baseEfficiency*surfaceMultiplier,.12,1.30),recoveryRate=T.value(a,'recoveryRate'),recovery=RECOVERY_PER_TICK.restFatigue*restEfficiency*recoveryRate;return {recovery,restEfficiency,baseEfficiency,surfaceMultiplier,surfaceKind,slotId:slot?.id||null,furnitureId:slot?.furnitureId||null,recoveryRate,noise,localComfort:SP.comfortAt(state,a.position)};}
  function sleepRecoveryInfo(a){const noise=SP.noiseAt(state,a.position),slot=a.posture?.slotId?SP.getSlot(state,a.posture.slotId):null,surfaceQuality=slot?(slot.sleepQuality??slot.restQuality??.35):.25,baseEfficiency=clamp(.98-noise*.018,.35,1.08),surfaceMultiplier=clamp(.86+surfaceQuality*.34,.86,1.20),sleepEfficiency=clamp(baseEfficiency*surfaceMultiplier,.15,1.30),recoveryRate=T.value(a,'recoveryRate'),recovery=RECOVERY_PER_TICK.sleepFatigue*sleepEfficiency*recoveryRate,profile=sleepProfile(a),sleepNeedRecovery=profile.sleepNeedRecoveryPerTick*sleepEfficiency*profile.sleepRecoveryRate;return {recovery,sleepNeedRecovery,sleepEfficiency,baseEfficiency,surfaceMultiplier,surfaceQuality,slotId:slot?.id||null,furnitureId:slot?.furnitureId||null,recoveryRate,sleepRecoveryRate:profile.sleepRecoveryRate,noise,localComfort:SP.comfortAt(state,a.position)};}

  // B2 explicit Action-phase operation; immediate cleanup stays unchanged.
  const INTENTIONAL_PLACEMENT_MAX_TRAVERSAL_COST=4,INTENTIONAL_PLACEMENT_MAX_TICKS=12;
  function observedPlacementSupportIds(a){
    const P=window.SimPerception;
    if(!P?.classifyFurnitureVisualSensoryAvailability||P.lacksVisualPoseEnvelopeForSupportedLocomotion?.(a))return [];
    return Object.values(state.furniture||{}).filter(f=>{
      if(f.supportsObjects!==true||!f.spatial?.solids?.length)return false;
      const sample=P.deriveFurnitureSightSamples(f).targetSamples[0].position;
      if(sample.x===a.position.x&&sample.y===a.position.y)return false;
      return P.classifyFurnitureVisualSensoryAvailability(state,a,f)?.visualAvailable===true;
    }).map(f=>f.id).sort();
  }
  function stepIntentionalNearbyPlacement(a,p,{excludedNodeKeys=[],preferredSupportId=null}={}){
    const here=SP.nodeForAgent(state,a),options={maxTraversalCost:INTENTIONAL_PLACEMENT_MAX_TRAVERSAL_COST,excludedNodeKeys};
    let attempt=p.intentionalPlacement,goals=null;
    if(attempt&&attempt.objectId!==a.held){
      abortAction(a,'主動放置期間持物已改變',{dropHeld:false});return null;
    }
    if(attempt?.supportId){
      const id=attempt.supportId,contacts=SP.supportContactNodes(state,id,a);
      if(contacts.some(node=>SP.nodeSame(state,node,here))){
        const placement=SP.releaseHeldObjectOnSupport(state,a,id,{excludedNodeKeys});
        if(placement)return placement;
      }else if(state.tick-attempt.started<INTENTIONAL_PLACEMENT_MAX_TICKS){
        const goal=SP.intentionalSupportApproachResults(state,a,[id],options)[0];
        if(goal){
          p.spatialGoal={...goal.position};
          moveToward(a,goal.position,'尋找附近合法放置位置');
          return null;
        }
      }
      attempt.rejectedIds.push(id);attempt.supportId=null;
    }
    // A failed remote approach must not bypass a newly available local
    // contact. No extra trip is needed to revalidate a current local cell.
    for(const candidate of SP.nearbySupportPlacementResults(state,a,{excludedNodeKeys,preferredSupportId})){
      const placement=SP.releaseHeldObjectOnSupport(state,a,candidate.supportId,{excludedNodeKeys});
      if(placement)return placement;
    }
    if(!attempt){
      goals=SP.intentionalSupportApproachResults(state,a,observedPlacementSupportIds(a),options);
      // Keep only the initial observed short-range IDs, not their routes,
      // costs, capacity, or cached feasibility. Later failures replan them.
      attempt={objectId:a.held,started:state.tick,candidateSupportIds:goals.map(x=>x.supportId),rejectedIds:[],supportId:null};
      p.intentionalPlacement=attempt;
    }
    if(state.tick-attempt.started<INTENTIONAL_PLACEMENT_MAX_TICKS){
      const goal=(goals||SP.intentionalSupportApproachResults(state,a,attempt.candidateSupportIds.filter(id=>!attempt.rejectedIds.includes(id)),options))[0];
      if(goal){
        attempt.supportId=goal.supportId;p.spatialGoal={...goal.position};
        moveToward(a,goal.position,'尋找附近合法放置位置');
        return null;
      }
    }
    // Canonical floor commit, not an unrestricted fallback surface search.
    const placement=SP.releaseHeldObjectOnFloor(state,a);
    if(!placement)abortAction(a,'找不到合法的物件放置位置',{dropHeld:false});
    return placement;
  }

  function directFoodFallback(a,p){const src=chooseFoodSource(a);if(!src){abortAction(a,'目前找不到實際可接近的食物來源');return false;}p.foodSource=src.id;p.container=null;p.slotId=null;p.phase='toDirectFood';return true;}
  function stepEat(a,p){
    if(p.phase==='prepare'){
      const meal=chooseMealSource(a);
      if(meal){
        p.foodSource=meal.id;p.container=null;p.targetMassGrams=F.targetIntakeGrams(p.mealStartHunger??a.needs.hunger,meal);
        p.consumedMassGrams=0;p.lastIntakeEventId=null;
        if(p.targetMassGrams<=0){finishAction(a);return;}
        const plate=chooseMealServingDish(a,meal);
        if(plate&&reserve('object:'+plate.id,a)){
          p.container=plate.id;
          p.mealStartEventId=addEvent(a.name+'準備將'+meal.name+'盛入餐盤。','normal',[meal.producedByEventId].filter(Boolean),{actor:a.id,action:'eat',phase:'startServing',from:meal.id,to:plate.id,foodKind:'meal',position:positionRef(a.position)});
          p.phase='toMealDish';return;
        }
        p.mealStartEventId=addEvent(a.name+'開始食用'+meal.name+'。','normal',[meal.servedByEventId||meal.producedByEventId].filter(Boolean),{actor:a.id,action:'eat',phase:'start',from:meal.id,foodKind:'meal',position:positionRef(a.position)});
        p.phase='toMeal';return;
      }
    }
    if(p.phase==='toMealDish'){
      const plate=state.objects[p.container];
      if(!F.isServingPlate(plate)||O.containedObjects(state,plate.id).length||holderOf(plate.id)?.id!==undefined||!reserve('object:'+plate.id,a)){
        abortAction(a,'餐盤已無法合法取得',{dropHeld:false});return;
      }
      if(!moveToInteraction(a,{kind:'object',id:plate.id},'前往拿取盛餐餐盤','pickup'))return;
      p.phase='takeMealDish';return;
    }
    if(p.phase==='takeMealDish'){
      if(!holdObject(a,p.container)){abortAction(a,'無法拿起餐盤',{dropHeld:false});return;}
      releaseReservation('object:'+p.container,a);
      addEvent(a.name+'拿起了'+endpointName(p.container)+'。','normal',[p.mealStartEventId].filter(Boolean),{actor:a.id,action:'takeServingDish',container:p.container,position:positionRef(a.position)});
      const source=window.SimDishware.washesBeforeEating(a,state.objects[p.container])?window.SimDishware.washSource(state,a):null;
      if(source){p.washSourceId=source.id;p.phase='toWashDish';return;}
      p.phase='toMealServe';return;
    }
    if(p.phase==='toWashDish'||p.phase==='washDish'){
      if(a.held!==p.container){abortAction(a,'失去盛餐用餐盤',{dropHeld:false});return;}
      if(window.SimDishware.tooHungryToWash(a)||!state.sources[p.washSourceId]){p.phase='toMealServe';return;}
      if(p.phase==='toWashDish'){
        if(!moveToInteraction(a,{kind:'source',id:p.washSourceId},'先去洗餐盤','fill'))return;
        p.phase='washDish';return;
      }
      const washed=stepWashHeld(a,p);
      if(washed===null){p.phase='toWashDish';return;}
      if(washed)p.phase='toMealServe';
      return;
    }
    if(p.phase==='toMealServe'){
      if(a.held!==p.container){abortAction(a,'失去盛餐用餐盤',{dropHeld:false});return;}
      const source=state.objects[p.foodSource];
      if(!F.isServingSource(state,source)||holderOf(source.id)){
        abortAction(a,'待盛取的餐點已經不存在');return;
      }
      if(!moveToInteraction(a,{kind:'object',id:source.id},'攜餐盤前往盛取餐點','serve'))return;
      p.phase='serveMeal';return;
    }
    if(p.phase==='serveMeal'){
      const source=state.objects[p.foodSource],plate=state.objects[p.container];
      if(a.held!==p.container||!F.isServingSource(state,source)||holderOf(source.id)||!F.isServingPlate(plate)){
        abortAction(a,'目前無法繼續盛取餐點');return;
      }
      if(!SP.isAtInteraction(state,a,{kind:'object',id:source.id},'serve')){p.phase='toMealServe';return;}
      if(!reserve('object:'+source.id,a)){
        p.wait=(p.wait||0)+1;
        if(p.wait>=MAX_INTERACTION_WAIT)abortAction(a,'餐點持續被其他行動佔用');
        return;
      }
      const sourcePot=F.cookingContainerForMeal(state,source);
      if(sourcePot&&!reserve('object:'+sourcePot.id,a)){
        releaseReservation('object:'+source.id,a);
        p.wait=(p.wait||0)+1;
        if(p.wait>=MAX_INTERACTION_WAIT)abortAction(a,'料理容器持續被其他行動佔用');
        return;
      }
      p.wait=0;
      const originalMealId=source.id,originEventId=source.servedByEventId||source.producedByEventId;
      const newMealId='served:'+source.id+':'+state.tick+':'+a.id;
      const originalContainerId=source.containedBy||null;
      const result=F.serveMeal(state,originalMealId,p.container,p.targetMassGrams,newMealId);
      releaseReservation('object:'+originalMealId,a);
      if(sourcePot)releaseReservation('object:'+sourcePot.id,a);
      if(!result.served){abortAction(a,'盛餐條件已失效：'+result.reason);return;}
      window.SimDishware.markUsed(plate);
      if(originalContainerId)rememberOwnTransfer(a,originalMealId,originalContainerId,result.full?null:originalContainerId);
      rememberOwnTransfer(a,result.servedMealId,null,p.container);
      const e=addEvent(a.name+'將'+result.actualGrams+' 公克餐點盛入'+endpointName(p.container)+'。','good',
        [p.mealStartEventId,originEventId].filter(Boolean),{
          actor:a.id,action:'eat',phase:'serveMeal',foodKind:'meal',
          from:originalMealId,to:p.container,sourceMealId:originalMealId,mealId:result.servedMealId,
          ...(sourcePot?{sourceContainerId:sourcePot.id}:{}),
          servedGrams:result.actualGrams,remainingSourceGrams:result.remainingSourceGrams,
          fullTransfer:result.full,unit:'g',position:positionRef(a.position),
          entities:['object:'+originalMealId,'object:'+result.servedMealId,'object:'+p.container,...(sourcePot?['object:'+sourcePot.id]:[])]
        });
      state.objects[result.servedMealId].servedByEventId=e;
      p.foodSource=result.servedMealId;p.targetMassGrams=result.actualGrams;p.consumedMassGrams=0;
      p.mealStartEventId=e;p.phase='toMealDining';return;
    }
    if(p.phase==='toMealDining'){
      if(a.held!==p.container){abortAction(a,'途中失去了裝有餐點的餐盤',{dropHeld:false});return;}
      if(!p.mealDiningPosition){
        const seat=mealSlots(a)[0];
        p.mealDiningPosition=seat?.position?{...seat.position}:null;
      }
      if(p.mealDiningPosition&&!moveToExact(a,p.mealDiningPosition,'將盛好的餐點帶到用餐位置'))return;
      p.phase='placeMealDish';return;
    }
    if(p.phase==='placeMealDish'){
      if(a.held!==p.container){abortAction(a,'無法放下裝有餐點的餐盤',{dropHeld:false});return;}
      const meal=state.objects[p.foodSource];
      if(!F.hasMeal(meal)||meal.containedBy!==p.container){abortAction(a,'餐盤中的餐點已失效');return;}
      const placement=stepIntentionalNearbyPlacement(a,p);
      if(!placement)return;
      if(p.intentionalPlacement){delete p.intentionalPlacement;delete p.spatialGoal;delete p.locomotionStep;delete p.locomotionCredit;clearLocomotionState(a);}
      const e=addEvent(a.name+'放下裝有餐點的'+endpointName(p.container)+'。','normal',[p.mealStartEventId],{
        actor:a.id,action:'eat',phase:'placeMealDish',container:p.container,mealId:p.foodSource,
        supportId:placement.supportId,position:positionRef(a.position),placementPosition:positionRef(placement.node),
        entities:['object:'+p.container,'object:'+p.foodSource]
      });
      p.mealStartEventId=e;p.phase='toMeal';return;
    }
    if(p.phase==='toMeal'){
      const meal=state.objects[p.foodSource],target={kind:'object',id:p.foodSource};
      if(!meal||!F.hasMeal(meal)||F.remainingGrams(meal)<=0||holderOf(meal.id)){abortAction(a,'準備食用的餐點已失效',{dropHeld:false});return;}
      if(a.kind==='human'&&!p.mealSeatChecked){
        p.mealSeatChecked=true;
        if(a.posture?.slotId&&SP.isAtInteraction(state,a,target,'eatFrom')){p.phase='eatingMeal';return;}
        for(const candidate of mealSlots(a)){
          const slot=candidate.slot;
          if(!physicalMealSeatCanReach(a,slot,meal.id)||!reserve('slot:'+slot.id,a))continue;
          p.mealSeatId=slot.id;p.mealSeatApproach={...candidate.position};
          p.phase='toMealSeat';return;
        }
      }
      if(!moveToInteraction(a,target,'前往食用'+meal.name,'eatFrom'))return;
      if(a.kind==='human'&&a.posture?.kind==='standing'&&!p.mealStandEventId){
        const e=addEvent(a.name+'在合法接觸位置站著吃'+meal.name+'。','normal',[p.mealStartEventId].filter(Boolean),{
          actor:a.id,action:'standForMeal',foodKind:'meal',from:meal.id,container:p.container||null,position:positionRef(a.position)
        });
        p.mealStartEventId=e;p.mealStandEventId=e;
      }
      p.phase='eatingMeal';return;
    }
    if(p.phase==='toMealSeat'){
      const slot=SP.getSlot(state,p.mealSeatId);
      if(!slot||(slot.mealSeat!==true&&slot.canRest!==true)||!SP.slotAllows(slot,a)||
         !SP.slotPoseFits?.(slot,a,'sitting')||!SP.slotAvailable(state,slot.id,a.id)||
         !physicalMealSeatCanReach(a,slot,p.foodSource)||!reserve('slot:'+slot.id,a)){
        clearPhysicalMealSeat(a,p);return;
      }
      if(atCurrentSlotApproach(a,slot)){p.phase='sitMeal';return;}
      const valid=!!p.mealSeatApproach&&SP.slotApproachNodes?.(state,slot,a,'walk').some(node=>SP.nodeSame(state,node,p.mealSeatApproach));
      if(!valid){
        const next=SP.bestSlotApproachNode?.(state,slot,a,{mode:'walk',objective:'traversalCost'})||null;
        if(!next){clearPhysicalMealSeat(a,p);return;}
        p.mealSeatApproach={...next};
      }
      if(!moveToExact(a,p.mealSeatApproach,'前往可接觸餐點的座位'))return;
      p.phase='sitMeal';return;
    }
    if(p.phase==='sitMeal'){
      const slot=SP.getSlot(state,p.mealSeatId);
      if(!slot||(slot.mealSeat!==true&&slot.canRest!==true)||!SP.slotAllows(slot,a)||
         !SP.slotPoseFits?.(slot,a,'sitting')||!SP.slotAvailable(state,slot.id,a.id)||
         !atCurrentSlotApproach(a,slot)||!physicalMealSeatCanReach(a,slot,p.foodSource)){
        clearPhysicalMealSeat(a,p);return;
      }
      sitOn(a,slot);
      const e=addEvent(a.name+'坐到'+(state.furniture[slot.furnitureId]?.name||'座位')+'準備食用餐點。','normal',
        [p.mealStartEventId].filter(Boolean),{
          actor:a.id,action:'sitForMeal',foodKind:'meal',from:p.foodSource,container:p.container||null,
          slot:slot.id,position:positionRef(a.position)
        });
      p.mealStartEventId=e;
      delete p.mealSeatId;delete p.mealSeatApproach;
      p.phase='eatingMeal';return;
    }
    if(p.phase==='eatingMeal'){
      const meal=state.objects[p.foodSource],target={kind:'object',id:p.foodSource};
      if(!meal||!F.hasMeal(meal)||F.remainingGrams(meal)<=0||holderOf(meal.id)){abortAction(a,'正在食用的餐點已失效',{dropHeld:false});return;}
      if(!SP.isAtInteraction(state,a,target,'eatFrom')){abortAction(a,'已不在餐點的合法互動位置',{dropHeld:false});return;}
      if((window.SimEngine?.primaryActivityProgressScale?.(state,a)??1)<=0)return;
      const remainingTarget=p.targetMassGrams-p.consumedMassGrams;
      if(remainingTarget<=0){finishAction(a,{dropHeld:false});return;}
      const result=F.consumeMeal(state,meal.id,Math.min(F.INTAKE_GRAMS_PER_TICK,remainingTarget));
      if(result.actualIntakeGrams<=0){abortAction(a,'沒有實際攝取餐點',{dropHeld:false});return;}
      if(meal.containedBy)rememberOwnTransfer(a,meal.id,meal.containedBy,result.retired?null:meal.containedBy);
      const firstIntake=p.consumedMassGrams===0;
      p.consumedMassGrams+=result.actualIntakeGrams;
      const beforeHunger=a.needs.hunger;
      a.needs.hunger=clamp(beforeHunger-F.hungerReliefForGrams(result.actualIntakeGrams));
      const e=addEvent(a.name+'吃了'+result.actualIntakeGrams+' 公克'+meal.name+'。','good',[p.lastIntakeEventId||p.mealStartEventId].filter(Boolean),{
        actor:a.id,action:'eat',phase:'intake',foodKind:'meal',from:meal.id,objectId:meal.id,
        intakeGrams:result.actualIntakeGrams,remainingGrams:result.remainingGrams,unit:'g',firstIntake,
        hungerRelief:beforeHunger-a.needs.hunger,retired:result.retired,position:positionRef(a.position),
        entities:['object:'+meal.id]
      });
      p.lastIntakeEventId=e;
      if(result.retired)delete state.reservations['object:'+meal.id];
      if(result.retired||p.consumedMassGrams>=p.targetMassGrams)finishAction(a,{dropHeld:false});
      return;
    }
const heldPlateRequired=!!p.container&&['toFood','serve','chooseSeat','toSeat','sit','standEat','eatingPlate'].includes(p.phase);if(heldPlateRequired&&a.held!==p.container){abortAction(a,`途中已經沒有拿著${endpointName(p.container)}`,{dropHeld:false});return;}if(p.phase==='prepare'){if(a.kind==='cat'||a.needs.hunger>=82){directFoodFallback(a,p);return;}for(const dish of servingDishes(a)){if(reserve(`object:${dish.id}`,a)){p.container=dish.id;p.phase='toDish';return;}}directFoodFallback(a,p);return;}if(p.phase==='toDish'){const dish=state.objects[p.container],holder=holderOf(p.container);if(!dish?.servingDish||(holder&&holder.id!==a.id)){releaseReservation(`object:${p.container}`,a);p.container=null;p.phase='prepare';return;}if(!reserve(`object:${p.container}`,a)){p.container=null;p.phase='prepare';return;}if(!moveToInteraction(a,{kind:'object',id:p.container},`去拿${endpointName(p.container)}`,'pickup'))return;p.phase='takeDish';return;}if(p.phase==='takeDish'){if(!holdObject(a,p.container)){releaseReservation(`object:${p.container}`,a);p.container=null;p.phase='prepare';return;}releaseReservation(`object:${p.container}`,a);addEvent(`${a.name}拿起了${endpointName(p.container)}。`,'normal',[],{actor:a.id,action:'takeServingDish',container:p.container});p.phase=amountAt(p.container,'food')>.05?'chooseSeat':'toFood';return;}if(p.phase==='toFood'){const src=chooseFoodSource(a,{readyOnly:true});if(!src){abortAction(a,'找不到可盛取的現成食物');return;}p.foodSource=src.id;if(!moveToInteraction(a,{kind:'object',id:src.id},`拿著${endpointName(p.container)}去盛食物`,'serve'))return;p.phase='serve';return;}if(p.phase==='serve'){const src=state.objects[p.foodSource];if(!src||amountAt(src.id,'food')<=.05){p.phase='toFood';return;}if(!reserve(`object:${src.id}`,a)){p.wait=(p.wait||0)+1;if(p.wait===1||p.wait===4)addEvent(`${a.name}暫時等待。`,'normal',[],{actor:a.id,action:'wait',target:src.id});if(p.wait>=MAX_INTERACTION_WAIT)abortAction(a,'等不到可以盛食物的機會');return;}if(!actorCanTransfer(a,src.id,p.container,'serve')){releaseReservation(`object:${src.id}`,a);abortAction(a,'沒有把餐盤帶到能盛食物的位置');return;}p.wait=0;const wanted=Math.min(capacityLeft(p.container),rand(7,10)),m=transferResource('food',src.id,p.container,wanted);releaseReservation(`object:${src.id}`,a);if(m<=0){abortAction(a,'沒有盛到食物');return;}const e=addEvent(`${a.name}把一份食物盛進${endpointName(p.container)}。`,'good',[],{actor:a.id,action:'serveFood',from:src.id,to:p.container,amount:m});setResourceCause(p.container,'food',e);p.phase='chooseSeat';return;}if(p.phase==='chooseSeat'){for(const target of mealSlots(a)){const slot=target.slot;if(reserve(`slot:${slot.id}`,a)){p.slotId=slot.id;p.seatApproach={...target.position};p.phase='toSeat';return;}}p.phase='standEat';return;}if(p.phase==='toSeat'){const slot=SP.getSlot(state,p.slotId);if(!slot||!reserve(`slot:${p.slotId}`,a)){p.slotId=null;p.seatApproach=null;p.phase='chooseSeat';return;}if(atCurrentSlotApproach(a,slot)){p.phase='sit';return;}const approachValid=!!p.seatApproach&&SP.slotApproachNodes?.(state,slot,a,'walk').some(node=>SP.nodeSame?.(state,node,p.seatApproach)??SP.same(node,p.seatApproach));if(!approachValid){const next=SP.bestSlotApproachNode?.(state,slot,a,{mode:'walk',objective:'traversalCost'})||null;if(!next){releaseReservation(`slot:${p.slotId}`,a);p.slotId=null;p.seatApproach=null;p.phase='chooseSeat';return;}p.seatApproach={...next};}if(!moveToExact(a,p.seatApproach,'端著餐盤去找座位'))return;p.phase='sit';return;}if(p.phase==='sit'){const slot=SP.getSlot(state,p.slotId);if(!slot||!(slot.mealSeat||slot.canRest)||!SP.slotAllows(slot,a)||!SP.slotPoseFits?.(slot,a,'sitting')||!SP.slotAvailable(state,slot.id,a.id)||!atCurrentSlotApproach(a,slot)){if(p.slotId)releaseReservation(`slot:${p.slotId}`,a);p.slotId=null;p.seatApproach=null;p.phase='chooseSeat';return;}sitOn(a,slot);addEvent(`${a.name}端著${endpointName(p.container)}坐到${state.furniture[slot.furnitureId]?.name||'座位'}。`,'normal',[],{actor:a.id,action:'sitForMeal',slot:slot.id,container:p.container});p.phase='eatingPlate';return;}if(p.phase==='standEat'){standUp(a);addEvent(`${a.name}端著${endpointName(p.container)}站著吃。`,'normal',[],{actor:a.id,action:'standForMeal',container:p.container});p.phase='eatingPlate';return;}if(p.phase==='eatingPlate'){if((window.SimEngine?.primaryActivityProgressScale?.(state,a)??1)<=0)return;const amount=amountAt(p.container,'food');if(amount<=.05){finishAction(a);return;}consumeFrom(a,p.container,'food',amount,`把${endpointName(p.container)}裡的食物吃完了。`);finishAction(a);return;}if(p.phase==='toDirectFood'){const src=state.objects[p.foodSource],holder=holderOf(p.foodSource);if(!src?.canEatFrom||amountAt(p.foodSource,'food')<=.05||(holder&&holder.id!==a.id)){p.foodSource=null;p.phase='prepare';return;}if(!moveToInteraction(a,{kind:'object',id:p.foodSource},`去找${endpointName(p.foodSource)}裡的食物`,'eatFrom'))return;p.phase='claimDirect';return;}if(p.phase==='claimDirect'){const src=state.objects[p.foodSource],holder=holderOf(p.foodSource);if(!src||amountAt(p.foodSource,'food')<=.05||(holder&&holder.id!==a.id)){p.foodSource=null;p.phase='prepare';return;}if(!reserve(`object:${p.foodSource}`,a)){p.wait=(p.wait||0)+1;if(p.wait===1||p.wait===4)addEvent(`${a.name}暫時等待。`,'normal',[],{actor:a.id,action:'wait',target:p.foodSource});if(p.wait>=MAX_INTERACTION_WAIT){p.foodSource=null;p.wait=0;p.phase='prepare';}return;}p.wait=0;p.phase='eatingDirect';addEvent(`${a.name}開始吃${endpointName(p.foodSource)}裡的食物。`,'normal',[],{actor:a.id,action:'eat',phase:'start',from:p.foodSource});return;}if(p.phase==='eatingDirect'){const src=state.objects[p.foodSource],holder=holderOf(p.foodSource);if(!src||amountAt(p.foodSource,'food')<=.05||(holder&&holder.id!==a.id)){releaseReservation(`object:${p.foodSource}`,a);abortAction(a,'原本的食物來源已經無法使用',{dropHeld:false});return;}if((window.SimEngine?.primaryActivityProgressScale?.(state,a)??1)<=0)return;const label=a.kind==='cat'?`吃了些${endpointName(p.foodSource)}裡的食物。`:`直接吃了一份${endpointName(p.foodSource)}裡的食物。`;consumeFrom(a,p.foodSource,'food',rand(5,10),label);releaseReservation(`object:${p.foodSource}`,a);finishAction(a,{dropHeld:false});}}

  function stepDrink(a,p){if(a.kind==='cat'){const target=state.objects[p.targetObject],holder=holderOf(p.targetObject);if(!target||amountAt(p.targetObject,p.resource)<=0||(holder&&holder.id!==a.id)){abortAction(a,'可飲用來源已經無法使用');return;}if(p.phase==='move'){if(!moveToInteraction(a,{kind:'object',id:p.targetObject},'去找飲料','drinkFrom'))return;p.phase='drink';return;}if(p.phase==='drink'){consumeFrom(a,p.targetObject,p.resource,rand(4,8),`低頭喝了些${resourceName(p.resource)}。`);finishAction(a,{dropHeld:false});return;}return;}const heldVesselRequired=!!p.container&&['toSource','fill','drink'].includes(p.phase);if(heldVesselRequired&&a.held!==p.container){abortAction(a,`途中已經沒有拿著${endpointName(p.container)}`,{dropHeld:false});return;}if(p.phase==='chooseVessel'){const v=chooseDrinkVessel(a,p.resource);if(!v){abortAction(a,'找不到可用的飲用容器');return;}p.container=v.id;p.phase=a.held===v.id?'take':'toVessel';return;}if(p.phase==='toVessel'){const holder=holderOf(p.container);if(holder&&holder.id!==a.id){p.phase='chooseVessel';return;}if(!moveToInteraction(a,{kind:'object',id:p.container},`去拿${endpointName(p.container)}`,'pickup'))return;p.phase='take';return;}if(p.phase==='take'){const alreadyHeld=a.held===p.container;if(!holdObject(a,p.container)){p.phase='chooseVessel';return;}if(!alreadyHeld)addEvent(`${a.name}拿起了${endpointName(p.container)}。`,'normal',[],{actor:a.id,action:'takeContainer',container:p.container});if(amountAt(p.container,p.resource)>=4){p.phase='drink';return;}const src=resourceSources(p.resource,a,{excludeId:p.container});if(!src){abortAction(a,`找不到${resourceName(p.resource)}來源`);return;}p.sourceObject=src.id;p.sourceKind=src.kind;p.phase='toSource';return;}if(p.phase==='toSource'){const src=targetForEndpoint(p.sourceObject);if(!src){abortAction(a,'原本的飲料來源已不存在');return;}if(!moveToInteraction(a,src,`拿著${endpointName(p.container)}去取${resourceName(p.resource)}`,'fill'))return;p.phase='fill';return;}if(p.phase==='fill'){if(amountAt(p.sourceObject,p.resource)<=0){const src=resourceSources(p.resource,a,{excludeId:p.container});if(!src){abortAction(a,`已經沒有可用的${resourceName(p.resource)}來源`);return;}p.sourceObject=src.id;p.sourceKind=src.kind;p.phase='toSource';return;}if(!pourIntoHeld(a,p.sourceObject,p.resource,p.resource==='alcohol'?1.4:.8)){abortAction(a,'目前無法從來源裝取資源');return;}p.phase='drink';return;}if(p.phase==='drink'){if(amountAt(p.container,p.resource)<=0){p.phase='toSource';return;}const name=endpointName(p.container);consumeFrom(a,p.container,p.resource,rand(5,10),p.resource==='alcohol'?`直接從${name}喝了些酒。`:`從${name}喝了些水。`);finishAction(a);}}

  function stepRest(a,p){if(p.phase==='chooseSurface'){const t=SP.restTargets(state,a).filter(x=>x.id!==p.excludeTarget)[0];if(t){p.restTarget={...t};if(t.kind==='slot'&&!reserve(`slot:${t.id}`,a)){p.excludeTarget=t.id;return;}p.phase='move';return;}p.restTarget={kind:'standing',position:{...a.position},quality:.18,posture:'standing'};p.phase='settle';return;}if(p.phase==='move'){const t=p.restTarget;if(t.kind==='slot'){const slot=SP.getSlot(state,t.id);if(!reserve(`slot:${t.id}`,a)){p.excludeTarget=t.id;p.phase='chooseSurface';return;}if(atCurrentSlotApproach(a,slot)){p.phase='settle';return;}}if(!moveToExact(a,t.position,'前往休息位置'))return;p.phase='settle';return;}if(p.phase==='settle'){const t=p.restTarget;if(t.kind==='slot'){const slot=SP.getSlot(state,t.id),valid=!!slot&&slot.canRest&&SP.slotAllows(slot,a)&&SP.slotPoseFits?.(slot,a,t.posture)&&SP.slotAvailable(state,slot.id,a.id)&&atCurrentSlotApproach(a,slot);if(!valid){releaseReservation(`slot:${t.id}`,a);p.excludeTarget=t.id;p.restTarget=null;p.phase='chooseSurface';return;}if(t.posture==='lying')lieDown(a,slot);else sitOn(a,slot);}else if(t.posture==='lying')lieDown(a);else standUp(a);p.phase='resting';p.restTicks=0;p.targetFatigue=a.kind==='cat'?18:20;const postureText=a.posture.kind==='sitting'?`坐在${state.furniture[a.posture.furnitureId]?.name||'座位'}`:a.posture.kind==='lying'?(a.posture.furnitureId?`躺在${state.furniture[a.posture.furnitureId]?.name||'休息處'}`:a.kind==='cat'?'蜷下身體':'躺下'):'停下來';addEvent(`${a.name}${postureText}休息。`,'normal',[],{actor:a.id,action:'rest',posture:a.posture.kind,position:positionRef(a.position)});return;}if(p.phase==='resting'){const info=restRecoveryInfo(a);p.restTicks++;if(info.noise>22&&p.restTicks<=REST_NOISE_REROUTE_WINDOW_TICKS){const old=p.restTarget?.id;standUp(a);p.excludeTarget=old;p.phase='chooseSurface';addEvent(`${a.name}改找別的休息位置。`,'normal',[],{actor:a.id,action:'restReroute',noise:info.noise});return;}a.needs.fatigue=clamp(a.needs.fatigue-info.recovery);a.wellbeing.comfort=clamp(a.wellbeing.comfort+RECOVERY_PER_TICK.restComfort*info.restEfficiency);if(a.needs.fatigue<=p.targetFatigue||p.restTicks>=REST_MAX_TICKS)finishAction(a,{dropHeld:false});}}

  function wakeFromSleep(a,p,slot,reason,type='good',info=sleepRecoveryInfo(a),causeIds=[],details={wakeKind:'natural'}){
    const bias=circadianSleepBias(a),propensity=sleepPropensity(a);
    const eventId=addEvent(`${a.name}${reason}；醒來時睡眠需求 ${Math.round(a.needs.sleepNeed)}、疲勞 ${Math.round(a.needs.fatigue)}。`,type,causeIds,{actor:a.id,action:'sleepWake',wakeReason:reason,sleepTicks:p.sleepTicks,fatigue:a.needs.fatigue,sleepNeed:a.needs.sleepNeed,sleepEfficiency:info.sleepEfficiency,circadianBias:bias,sleepPropensity:propensity,slot:slot?.id||null,position:positionRef(a.position),...details});
    finishAction(a,{dropHeld:false});return eventId;
  }
  function tryWakeFromInteraction(a,{intensity=0,kind='interaction',reason='外界互動',causeIds=[]}={}){
    if(!isSleeping(a))return {wasSleeping:false,woke:false,chance:0,roll:null,intensity,kind};
    const chance=evaluateSleepDisturbance(state,a,{phase:'interaction',intensity}).wakeChance,roll=rand(0,100),p=a.action,slot=a.posture?.slotId?SP.getSlot(state,a.posture.slotId):null,woke=roll<=chance;
    if(woke)wakeFromSleep(a,p,slot,`被${reason}驚動而醒來`,'normal',sleepRecoveryInfo(a),causeIds,{wakeKind:'interaction',stimulusIntensity:intensity,stimulusKind:kind,wakeChance:chance,wakeRoll:roll});
    return {wasSleeping:true,woke,chance,roll,intensity,kind};
  }
  function stepSleep(a,p){
    const conflictRuntime=window.SimSleepConflict;
    if(p.phase!=='sleeping'){
      const body=sleepBodyEligibility(state,a);
      if(!body.eligible){deferSleepEntry(a,p,body.evidence,body.reason);return;}
      const slotId=p.phase==='approachPreferred'?p.preferredApproachSlotId:p.phase==='move'?p.sleepTarget?.id:null;
      const slot=slotId&&SP.getSlot(state,slotId);
      if(slot){const evidence=assessSleepOpportunity(state,a,slot);if(!evidence.entryAllowed){deferSleepEntry(a,p,evidence,'persistentDisturbance',{slotId});return;}}
    }
    if(conflictRuntime?.stepSleepConflict?.(state,a,p))return;
    if(p.phase==='approachPreferred'){
      const slotId=p.preferredApproachSlotId,opportunity=slotId&&conflictRuntime?.preferredSleepApproachOpportunity?.(state,a,slotId);
      if(!opportunity){delete p.preferredApproachSlotId;delete p.spatialGoal;p.phase='chooseSurface';return;}
      if(moveToExact(a,opportunity.approach,'前往偏好的睡眠位置')){delete p.preferredApproachSlotId;delete p.spatialGoal;p.phase='chooseSurface';}return;
    }
    if(p.phase==='chooseSurface'){
      const conflict=conflictRuntime?.resolveSleepChoice?.(state,a,p);if(conflict?.handled)return;
      const raw=SP.sleepTargets(state,a),objective=sleepOpportunityTargets(state,a,raw),candidates=usageRuntime()?.rankSleepTargets?.(state,a,objective)||objective.map(t=>({...t,objectiveScore:t.score,preferenceDelta:0,effectiveScore:t.score,preferenceContributors:[]})),t=candidates.filter(x=>x.id!==p.excludeTarget)[0];
      if(!t){const blocked=blockedSleepOpportunity(state,a,raw,p.excludeTarget);if(blocked){deferSleepEntry(a,p,blocked.evidence,'persistentDisturbance',{slotId:blocked.slotId});return;}abortAction(a,'找不到可用的睡眠位置');return;}
      p.sleepTarget={...t};
      if(!reserve(`slot:${t.id}`,a)){p.excludeTarget=t.id;p.sleepTarget=null;return;}
      const capture=window.SimEngine?.captureTargetSelectionEvidence;
      if(capture&&p.decisionId){const evidence=assessSleepOpportunity(state,a,SP.getSlot(state,t.id));capture(state,a,p,{activity:'sleep',selectedTarget:{kind:'slot',id:t.id},objectiveScore:t.objectiveScore??t.score,preferenceDelta:t.preferenceDelta||0,effectiveScore:t.effectiveScore??t.score,contributors:[...(t.preferenceContributors||[]),{kind:'sleepDisturbance',key:'targetEntry',role:'eligibility',value:evidence.disturbance,evidence}],priorTargetDecisionId:p.targetSelectionDecisionId||null});}
      p.phase='move';return;
    }
    if(p.phase==='move'){
      const t=p.sleepTarget,slot=t&&SP.getSlot(state,t.id);
      if(!slot?.canSleep||!SP.slotAllows(slot,a)||!SP.slotPoseFits?.(slot,a,'lying')){abortAction(a,'原本的睡眠位置已經失效');return;}
      if(!reserve(`slot:${slot.id}`,a)){p.excludeTarget=slot.id;p.sleepTarget=null;p.phase='chooseSurface';return;}
      if(atCurrentSlotApproach(a,slot)){p.phase='settle';return;}
      if(!moveToExact(a,t.position,'前往睡眠位置'))return;p.phase='settle';return;
    }
    if(p.phase==='settle'){
      const t=p.sleepTarget,slot=t&&SP.getSlot(state,t.id);
      if(!slot?.canSleep||!SP.slotAllows(slot,a)||!SP.slotPoseFits?.(slot,a,'lying')||!SP.slotAvailable(state,slot.id,a.id)||!atCurrentSlotApproach(a,slot)){abortAction(a,'沒有抵達可使用的睡眠位置');return;}
      const evidence=evaluateSleepDisturbance(state,a,{phase:'settle',position:slot.position});
      if(!evidence.entryAllowed){deferSleepEntry(a,p,evidence,'persistentDisturbance',{slotId:slot.id});return;}
      if(a.held)releaseHeld(a);lieDown(a,slot);p.phase='sleeping';p.sleepTicks=0;
      const sleepEventId=addEvent(`${a.name}在${state.furniture[slot.furnitureId]?.name||'睡眠位置'}開始睡覺。`,'normal',[],{actor:a.id,action:'sleep',phase:'start',slot:slot.id,furniture:slot.furnitureId,sleepNeed:a.needs.sleepNeed,circadianPattern:sleepProfile(a).circadianPattern,circadianBias:circadianSleepBias(a),disturbanceEvidence:evidence,position:positionRef(a.position)});
      usageRuntime()?.acquireUsageClaimForSuccessfulUse?.(state,a,'sleep',{kind:'slot',id:slot.id},{successfulUse:true,sourceEventId:sleepEventId});return;
    }
    if(p.phase==='sleeping'){
      const slot=a.posture?.slotId?SP.getSlot(state,a.posture.slotId):null;
      if(a.posture?.kind!=='lying'||!slot?.canSleep||!SP.slotAllows(slot,a)||!SP.slotPoseFits?.(slot,a,'lying')||!atSpatialPosition(a,slot.position)){standUp(a);abortAction(a,'睡眠位置失效而醒來');return;}
      const info=sleepRecoveryInfo(a),profile=sleepProfile(a);p.sleepTicks++;
      a.needs.fatigue=clamp(a.needs.fatigue-info.recovery);a.needs.sleepNeed=clamp(a.needs.sleepNeed-info.sleepNeedRecovery);a.wellbeing.comfort=clamp(a.wellbeing.comfort+RECOVERY_PER_TICK.sleepComfort*info.sleepEfficiency);
      const evidence=evaluateSleepDisturbance(state,a,{phase:'maintenance',position:a.position});
      if(!evidence.maintenanceAllowed){const reason={thirst:'因口渴難耐而醒來',hunger:'因飢餓難耐而醒來',noise:'被強烈噪音吵醒'}[evidence.primaryReason];wakeFromSleep(a,p,slot,reason,evidence.primaryReason==='noise'?'warn':'normal',info,[],{wakeKind:'persistent',disturbanceReason:evidence.primaryReason,disturbanceEvidence:evidence});return;}
      if(p.sleepTicks>=profile.minSleepTicks&&naturalWakeDrive(a)>=0){wakeFromSleep(a,p,slot,'自然醒來','good',info);return;}
      if(p.sleepTicks>=profile.maxSleepTicks){wakeFromSleep(a,p,slot,'睡眠已持續很久而醒來','good',info,[],{wakeKind:'duration'});return;}
    }
  }
  function stepSocial(a,p){const target=state.agents[p.targetAgent];if(!target||target.offMap){interruptUnavailableTarget(a,{kind:'agent',id:p.targetAgent},targetAvailability({kind:'agent',id:p.targetAgent}));return;}if(p.kind==='talk'&&isSleeping(target)){abortAction(a,`發現${target.name}已經睡著，沒有繼續找對方聊天`);return;}if(p.kind==='petAnimal'&&!canPetAnimal(a,target)){abortAction(a,`發現${target.name}目前不適合被撫摸`);return;}if(p.phase==='move'){if(!moveToInteraction(a,{kind:'agent',id:target.id},p.kind==='petAnimal'?'去找動物':p.kind==='seekHuman'?'去找人撒嬌':'去找人聊天','social'))return;p.phase='interact';return;}if(p.phase==='interact'){if(!SP.isAtInteraction(state,a,{kind:'agent',id:target.id},'social')){p.phase='move';return;}if(p.kind==='talk'){a.needs.social=clamp(a.needs.social-rand(12,20));target.needs.social=clamp(target.needs.social-rand(8,15));addNoise(a.position,8,2,'talk');addEvent(`${a.name}和${target.name}聊了一會兒。`,'good',[],{actor:a.id,action:'talk',target:target.id,position:positionRef(a.position)});}else if(p.kind==='petAnimal'){const wasSleeping=isSleeping(target);applyPetAnimalRelief(a,rand(5,10));if(!wasSleeping){target.needs.social=clamp(target.needs.social-rand(6,12));target.wellbeing.comfort=clamp(target.wellbeing.comfort+rand(2,5));}else target.wellbeing.comfort=clamp(target.wellbeing.comfort+rand(.5,1.8));const touch=addEvent(`${a.name}摸了摸${target.name}。`,'good',[],{actor:a.id,action:'petAnimal',target:target.id,position:positionRef(a.position),stimulusIntensity:SOCIAL_STIMULUS.petAnimal.intensity,stimulusKind:SOCIAL_STIMULUS.petAnimal.kind});if(wasSleeping){const wake=tryWakeFromInteraction(target,{...SOCIAL_STIMULUS.petAnimal,reason:`${a.name}的輕觸`,causeIds:[touch]});if(!wake.woke)addEvent(`${target.name}仍然睡著，沒有對摸觸作出明顯回應。`,'normal',[touch],{actor:a.id,target:target.id,action:'sleepDisturbance',stimulusIntensity:wake.intensity,stimulusKind:wake.kind,wakeChance:wake.chance,wakeRoll:wake.roll,position:positionRef(target.position)});}}else{const wasSleeping=isSleeping(target);a.needs.social=clamp(a.needs.social-rand(3,6));const contact=addEvent(`${a.name}向${target.name}發起親近互動。`,'good',[],{actor:a.id,action:'seekHuman',target:target.id,position:positionRef(a.position),stimulusIntensity:SOCIAL_STIMULUS.seekHuman.intensity,stimulusKind:SOCIAL_STIMULUS.seekHuman.kind});let perceivedByTarget=!wasSleeping;if(wasSleeping){const wake=tryWakeFromInteraction(target,{...SOCIAL_STIMULUS.seekHuman,reason:`${a.name}的叫聲與碰觸`,causeIds:[contact]});perceivedByTarget=wake.woke;if(!wake.woke)addEvent(`${target.name}沒有醒來。`,'normal',[contact],{actor:a.id,target:target.id,action:'sleepDisturbance',stimulusIntensity:wake.intensity,stimulusKind:wake.kind,wakeChance:wake.chance,wakeRoll:wake.roll,position:positionRef(target.position)});}const contactEvent=state.causes[contact];if(contactEvent?.data)contactEvent.data.perceivedByTarget=perceivedByTarget;}finishAction(a,{dropHeld:false});}}

  function recordCarryRelocationFailure(a,p,target,reason){
    p.relocationOutcome='failed';p.recoveryReason=reason;
    if(!p.relocationFailedEventId)p.relocationFailedEventId=addEvent(`${a.name}原本要把${target.name}放下的位置已失效，先改做安全放置 recovery。`,'normal',[p.carryEstablishedEventId].filter(Boolean),{actor:a.id,target:target.id,action:'agentRelocationFailed',reason,relationId:agentCarryRuntime()?.relationForCarrier?.(state,a)?.id||null,originalConflictSlot:p.originalConflictSlotId||null,relocationContext:p.relocationContext||null,position:positionRef(a.position)});
  }
  function beginCarryRecovery(a,p,target,reason){
    const A=agentCarryRuntime();recordCarryRelocationFailure(a,p,target,reason);
    delete p.spatialGoal;delete p.locomotionStep;delete p.locomotionCredit;
    p.recoveryMode=true;p.phase='recoveryBlocked';p.recoveryRetryAtTick=state.tick+CARRY_RECOVERY_RETRY_TICKS;delete p.carryWaitUntilTick;
    addEvent(`${a.name}原本的放置方案已失效，先繼續抱著${target.name}並重新評估安全放置。`,'normal',[p.relocationFailedEventId].filter(Boolean),{actor:a.id,target:target.id,action:'agentCarryRecoveryBlocked',retryAtTick:p.recoveryRetryAtTick,relationId:A?.relationForCarrier?.(state,a)?.id||null,position:positionRef(a.position)});
    return false;
  }
  function stepCarryAgent(a,p){
    const A=agentCarryRuntime(),target=state.agents[p.targetAgent];if(!A||!target){abortAction(a,'抱持目標已不存在',{dropHeld:false});return;}
    if(p.relocationContext==='sleepSlotConflict'&&!A.relationForCarrier(state,a)&&['toTarget','pickup'].includes(p.phase)){
      const body=sleepBodyEligibility(state,a),slot=p.originalConflictSlotId&&SP.getSlot(state,p.originalConflictSlotId);
      const evidence=body.eligible&&slot?assessSleepOpportunity(state,a,slot):body.evidence;
      if(!body.eligible||!evidence.entryAllowed){deferSleepEntry(a,p,evidence,body.reason||'persistentDisturbance',{slotId:slot?.id||null});return;}
    }
    if(p.phase==='toTarget'){
      if(!moveToInteraction(a,{kind:'agent',id:target.id},`去抱起${target.name}`,'social'))return;
      p.phase='pickup';return;
    }
    if(p.phase==='pickup'){
      const pickupEventId=addEvent(`${a.name}伸手準備抱起${target.name}。`,'normal',[],{actor:a.id,target:target.id,action:'agentPickup',method:p.method,position:positionRef(a.position)});
      const result=A.establishCarry(state,a,target,{method:p.method,cooperative:p.cooperative===true});
      if(!result.ok){addEvent(`${a.name}沒有成功抱起${target.name}。`,'normal',[pickupEventId],{actor:a.id,target:target.id,action:'agentCarryRejected',reason:result.reason,method:p.method,position:positionRef(a.position)});abortAction(a,`無法建立抱持關係：${result.reason}`,{dropHeld:false});return;}
      p.pickupEventId=pickupEventId;
      p.carryEstablishedEventId=addEvent(`${a.name}抱起了${target.name}。`,'normal',[pickupEventId],{actor:a.id,target:target.id,action:'agentCarryEstablished',relationId:result.relation.id,method:result.relation.method,responderMode:result.relation.responderMode,position:positionRef(a.position)});
      p.phase='toPlacement';return;
    }
    const relation=A.relationForCarrier(state,a);if(!relation||relation.carriedAgentId!==target.id){abortAction(a,'抱持關係已失效',{dropHeld:false});return;}
    if(p.phase==='recoveryBlocked'){
      if(state.tick<Number(p.recoveryRetryAtTick||0))return;
      const recovery=A.recoveryPlacement?.(state,a,{radius:A.RECOVERY_RADIUS});
      if(!recovery){p.recoveryRetryAtTick=state.tick+CARRY_RECOVERY_RETRY_TICKS;return;}
      p.targetPlacement=recovery;p.phase='toPlacement';p.recoveryMode=true;p.recoveryRetryAtTick=null;return;
    }
    if(p.phase==='toPlacement'){
      const approach=A.bestPlacementApproach(state,a,p.targetPlacement);if(!approach){beginCarryRecovery(a,p,target,'placement-approach-unavailable');return;}
      if(!moveToExact(a,approach,p.recoveryMode?`抱著${target.name}前往安全 recovery 放置位置`:`抱著${target.name}前往放置位置`))return;
      p.phase='place';return;
    }
    if(p.phase==='place'){
      const result=A.placeCarriedAgent(state,a,p.targetPlacement);if(!result.ok){beginCarryRecovery(a,p,target,`placement-invalid:${result.reason}`);return;}
      if(p.recoveryMode){
        addEvent(`${a.name}先把${target.name}安全放到附近合法位置。`,'normal',[p.relocationFailedEventId,p.carryEstablishedEventId].filter(Boolean),{actor:a.id,target:target.id,action:'agentCarryRecoveryComplete',relationId:result.relation.id,method:result.relation.method,placementKind:result.placementKind,posture:result.posture,slot:result.slotId,relocationOutcome:'failed',recoveryOutcome:'completed',originalConflictSlot:p.originalConflictSlotId||null,position:positionRef(result.position)});
      }else{
        p.relocationOutcome='success';
        addEvent(`${a.name}把${target.name}放到合法位置。`,'normal',[p.carryEstablishedEventId].filter(Boolean),{actor:a.id,target:target.id,action:'agentPlacementComplete',relationId:result.relation.id,method:result.relation.method,placementKind:result.placementKind,posture:result.posture,slot:result.slotId,relocationOutcome:'success',relocationContext:p.relocationContext||null,position:positionRef(result.position)});
      }
      finishAction(a,{dropHeld:false});return;
    }
    abortAction(a,'未知的抱持階段',{dropHeld:false});
  }
  function ensureCarrier(a,p){const carrier=state.objects[p.carrierId];if(!carrier||!logisticsContainerCanCarry(carrier,p.resource)){abortAction(a,'原本的物流容器已經無法使用');return null;}return carrier;}
  function stepRestock(a,p){const dest=state.objects[p.destinationId],sourceTarget=targetForEndpoint(p.sourceId);if(!dest||!sourceTarget){abortAction(a,'原本的補充目標或來源已不存在');return;}if(p.strategy==='carryContainer'){if(p.phase==='toContainer'){if(!reserve(`object:${dest.id}`,a)){p.wait=(p.wait||0)+1;if(p.wait>=MAX_INTERACTION_WAIT)abortAction(a,'等不到可用的補充容器');return;}p.wait=0;if(!moveToInteraction(a,{kind:'object',id:dest.id},`去拿${dest.name}`,'pickup'))return;p.phase='takeContainer';return;}if(p.phase==='takeContainer'){if(!holdObject(a,dest.id)){abortAction(a,`沒能拿起${dest.name}`);return;}releaseReservation(`object:${dest.id}`,a);const load=containerLoad(dest.id);applyExertion(a,.10+Math.min(.12,load*.012),`拿起${dest.name}`,{thirstFactor:.14,hungerFactor:.04,load});addEvent(`${a.name}拿起${dest.name}，準備去補充${resourceName(p.resource)}。`,'normal',[],{actor:a.id,action:'takeRestockContainer',container:dest.id,load,position:positionRef(a.position)});p.phase='toSource';return;}if(p.phase==='toSource'){if(a.held!==dest.id){abortAction(a,`途中已經沒有拿著${dest.name}`);return;}if(!moveToInteraction(a,sourceTarget,`把${dest.name}帶到${endpointName(p.sourceId)}`,'fill'))return;p.phase='fill';return;}if(p.phase==='fill'){if(a.held!==dest.id||!actorCanTransfer(a,p.sourceId,dest.id,'fill')){abortAction(a,`${dest.name}沒有在可補充的位置`);return;}const wanted=Math.min(capacityLeft(dest.id),rand(18,30)),m=transferResource(p.resource,p.sourceId,dest.id,wanted);applyExertion(a,.7,`補充${dest.name}`);const e=addEvent(`${a.name}替${dest.name}補了 ${Math.round(m)} 單位${resourceName(p.resource)}。`,'good',[],{actor:a.id,action:'restockContainer',from:p.sourceId,to:dest.id,amount:m,resource:p.resource,position:positionRef(a.position)});if(m>0)setResourceCause(dest.id,p.resource,e);finishAction(a);return;}return;}const carrier=ensureCarrier(a,p);if(!carrier)return;if(p.phase==='toCarrier'){if(!reserve(`object:${carrier.id}`,a)){p.wait=(p.wait||0)+1;if(p.wait>=MAX_INTERACTION_WAIT)abortAction(a,'等不到可用的物流容器');return;}p.wait=0;if(!moveToInteraction(a,{kind:'object',id:carrier.id},`去拿${carrier.name}`,'pickup'))return;p.phase='takeCarrier';return;}if(p.phase==='takeCarrier'){if(!holdObject(a,carrier.id)){abortAction(a,`沒能拿起${carrier.name}`);return;}releaseReservation(`object:${carrier.id}`,a);addEvent(`${a.name}拿起${carrier.name}，準備搬運${resourceName(p.resource)}。`,'normal',[],{actor:a.id,action:'takeLogisticsContainer',carrier:carrier.id,position:positionRef(a.position)});p.phase='toSource';return;}if(p.phase==='toSource'){if(a.held!==carrier.id){abortAction(a,`途中已經沒有拿著${carrier.name}`);return;}if(!moveToInteraction(a,sourceTarget,`拿著${carrier.name}去${endpointName(p.sourceId)}取${resourceName(p.resource)}`,'takeResource'))return;p.phase='loadCarrier';return;}if(p.phase==='loadCarrier'){if(a.held!==carrier.id||!actorCanTransfer(a,p.sourceId,carrier.id,'takeResource')){abortAction(a,`${carrier.name}沒有在能裝取資源的位置`);return;}const wanted=Math.min(rand(12,20),capacityLeft(carrier.id),capacityLeft(dest.id)),m=transferResource(p.resource,p.sourceId,carrier.id,wanted);if(m<=0){abortAction(a,'沒有搬到任何資源');return;}const load=containerLoad(carrier.id);applyExertion(a,.55,`裝載${carrier.name}`,{thirstFactor:.18,hungerFactor:.06,load});addEvent(`${a.name}把 ${Math.round(m)} 單位${resourceName(p.resource)}裝進${carrier.name}。`,'normal',[],{actor:a.id,action:'loadLogisticsContainer',from:p.sourceId,to:carrier.id,carrier:carrier.id,amount:m,resource:p.resource,load});p.phase='toDestination';return;}if(p.phase==='toDestination'){if(a.held!==carrier.id){abortAction(a,`途中已經沒有拿著${carrier.name}`);return;}if(!moveToInteraction(a,{kind:'object',id:dest.id},`把${carrier.name}帶到${dest.name}`,'deposit'))return;p.phase='deposit';return;}if(p.phase==='deposit'){if(a.held!==carrier.id||!actorCanTransfer(a,carrier.id,dest.id,'deposit')){abortAction(a,`${carrier.name}沒有在能卸貨的位置`);return;}const m=transferResource(p.resource,carrier.id,dest.id,amountAt(carrier.id,p.resource));addEvent(`${a.name}把${carrier.name}裡的 ${Math.round(m)} 單位${resourceName(p.resource)}倒進${dest.name}。`,'good',[],{actor:a.id,action:'restockContainer',from:p.sourceId,to:dest.id,carrier:carrier.id,amount:m,resource:p.resource});finishAction(a);return;}}
  function stepClean(a,p){
    const local=localCleanFloorOpportunity(a);
    if(!p.targetTile||!local||!SP.nodeSame(state,p.targetTile,local.targetTile)){
      abortAction(a,'清理目標已不在腳下或地面已不濕',{dropHeld:false});
      return;
    }
    if(p.phase==='move'){p.phase='clean';return;}
    if(p.phase!=='clean'){abortAction(a,'未知的清理階段',{dropHeld:false});return;}
    const env=SP.environmentAt(state,p.targetTile,{create:false});
    if(!env||env.kind!=='floor'){abortAction(a,'清理的地面節點已失效',{dropHeld:false});return;}
    const endpoint=SP.environmentEndpointId(state,p.targetTile),causes=new Set();
    let total=0;
    for(const [resource,amount] of Object.entries({...env.contents})){
      if(RESOURCE_TYPES[resource]?.phase!=='liquid'||amount<=0)continue;
      const removed=SP.takeEnvironmentResource(state,p.targetTile,resource,Math.min(amount,rand(8,18)));
      if(removed<=0)continue;
      total+=removed;
      const cause=resourceCause(endpoint,resource)||resourceCause(tileEndpointId(env.owner),resource);
      if(cause)causes.add(cause);
    }
    if(total<=0){abortAction(a,'地面已無可清理液體',{dropHeld:false});return;}
    applyExertion(a,.65,'清理地面');
    addEvent(a.name+'清理了 ('+local.targetTile.x+', '+local.targetTile.y+') 的濕地。','good',[...causes],{actor:a.id,action:'cleanFloor',amount:total,position:local.nodeKey,effectNode:local.nodeKey,environmentEndpoint:endpoint});
    finishAction(a,{dropHeld:false});
  }
  function stepGroom(a){let ingested=0;for(const [r,v] of Object.entries({...a.contacts.paws})){const m=v*rand(.45,.75);a.contacts.paws[r]-=m;if(a.contacts.paws[r]<.001)delete a.contacts.paws[r];ingested+=m;if(m>0)applyIngestion(a,r,m,[]);}a.needs.groomingNeed=clamp(a.needs.groomingNeed-rand(18,30));applyExertion(a,.08,'舔毛');addEvent(`${a.name}舔了舔腳掌和身上的毛。${ingested>0?'也因此吞下了一些沾在毛上的東西。':''}`,'good',[],{actor:a.id,action:'groom',amount:ingested});finishAction(a,{dropHeld:false});}
  const READ_SEAT_MIN_QUALITY=.45,READ_SEAT_QUALITY_WEIGHT=20;
  function readingSeat(a,excluded=[]){
    const seats=SP.restTargets(state,a).filter(seat=>seat.kind==='slot'&&seat.posture==='sitting'&&seat.quality>=READ_SEAT_MIN_QUALITY&&!excluded.includes(seat.id));
    const costs=SP.traversalCosts(state,a,seats.map(seat=>seat.position));
    return seats.map((seat,i)=>({seat,score:costs[i]-READ_SEAT_QUALITY_WEIGHT*seat.quality})).filter(x=>Number.isFinite(x.score))
      .sort((x,y)=>x.score-y.score||x.seat.id.localeCompare(y.seat.id))[0]?.seat||null;
  }
  // Fetch the book, sit down where it is comfortable, read, then leave it within reach of the seat.
  function stepRead(a,p){
    const E=window.SimEngine,object=state.objects?.[p.targetObject],target=object?{kind:'object',id:object.id}:null;
    if(a.kind!=='human'||!object?.affordances?.includes('read')){abortAction(a,'原本的閱讀物件已經無法閱讀',{dropHeld:!!object&&a.held===object.id});return;}
    if(p.phase==='toBook'){
      if(a.held===object.id){p.phase='chooseSeat';return;}
      if(holderOf(object.id)||!reserve('object:'+object.id,a)){abortAction(a,'書正被別人使用',{dropHeld:false});return;}
      if(!moveToInteraction(a,target,'前往拿'+object.name,'pickup'))return;
      const from=object.containedBy||object.supportId||'floor';
      if(!holdObject(a,object.id)){abortAction(a,'無法在合法位置拿取物件',{dropHeld:false});return;}
      releaseReservation('object:'+object.id,a);p.phase='chooseSeat';
      recordMaterialCause(object.id,addEvent(a.name+'拿起了'+object.name+'，準備閱讀。','normal',[materialCause(object)],{actor:a.id,action:'takeForReading',objectId:object.id,from,position:positionRef(a.position)}));return;
    }
    if(a.held!==object.id){abortAction(a,'手上已經沒有要讀的書',{dropHeld:false});return;}
    if(p.phase==='chooseSeat'){
      const seat=readingSeat(a,p.excludedSeats);
      if(!seat){p.phase='reading';return;}
      if(!reserve('slot:'+seat.id,a)){(p.excludedSeats??=[]).push(seat.id);return;}
      p.seat={id:seat.id,position:{...seat.position}};p.phase='toSeat';return;
    }
    if(p.phase==='toSeat'){
      const slot=SP.getSlot(state,p.seat.id),leaveSeat=()=>{releaseReservation('slot:'+p.seat.id,a);(p.excludedSeats??=[]).push(p.seat.id);p.phase='chooseSeat';};
      if(!slot){leaveSeat();return;}
      if(!atCurrentSlotApproach(a,slot)&&!moveToExact(a,p.seat.position,'拿書前往座位'))return;
      if(!SP.slotAvailable(state,slot.id,a.id)||!SP.slotPoseFits?.(slot,a,'sitting')){leaveSeat();return;}
      sitOn(a,slot);p.phase='reading';return;
    }
    if(p.phase==='reading'){
      a.metrics.lastReadTick=state.tick;
      p.feedbackUnits=(p.feedbackUnits||0)+1;
      const stoppedFor=p.feedbackUnits<p.feedbackGoal?E.readingStopNeed(a):null;
      if(p.feedbackUnits<p.feedbackGoal&&!stoppedFor)return;
      const seatId=a.posture?.slotId||null,readEventId=addEvent(stoppedFor?`${a.name}覺得${stoppedFor==='hunger'?'餓':'渴'}了，先不讀${object.name}。`:`${a.name}讀了一會兒${object.name}。`,'good',[],{actor:a.id,action:'read',target:object.id,feedbackUnits:p.feedbackUnits,stoppedFor,seatId,entities:[`object:${object.id}`],position:positionRef(a.position)});
      const placement=SP.releaseHeldObjectBesideSeat(state,a)||releaseHeld(a);
      recordMaterialCause(object.id,addEvent(`${a.name}把${object.name}留在${placement.supportId?endpointName(placement.supportId):'附近的地上'}。`,'normal',[readEventId],{actor:a.id,action:'leaveReading',objectId:object.id,supportId:placement.supportId,position:positionRef(placement.node)}));
      finishAction(a,{dropHeld:false});return;
    }
    abortAction(a,'未知的閱讀階段');
  }
  function stepWander(a,p){if(!p.targetTile){finishAction(a,{dropHeld:false});return;}if(moveToExact(a,p.targetTile,'閒晃'))finishAction(a,{dropHeld:false});}

  // Hunger motivates autonomous food recovery; it is not a work-stop condition
  // for that purpose. Explicit R3 keeps its original physical work limits.
  function physicalSupplyNeedsTooHigh(a,{autonomousFoodRecovery=false}={}){
    const needs=a.needs||{};
    return needs.fatigue>88||needs.sleepNeed>96||needs.thirst>94||
      (autonomousFoodRecovery!==true&&needs.hunger>94);
  }
  function stepPhysicalIngredientSupply(a,p){
    const source=state.offMapIngredientSources?.[p.sourceId],exit=SP.getExit?.(state,p.exitId),carrier=state.objects?.[p.carrierId];
    if(!source||source.id!==p.sourceId||source.exitId!==p.exitId||!exit||!carrier||carrier.portable!==true
      ||carrier.objectContainment!==true||carrier.resourceContainer===true)
      throw new Error('Physical Ingredient Supply lost its canonical source, exit or ordinary Object carrier.');
    if(!['toCarrier','takeCarrier','toExit','exit','work','return'].includes(p.phase))
      throw new Error('Unknown Physical Ingredient Supply phase: '+String(p.phase));
    if(a.offMap!==['work','return'].includes(p.phase))
      throw new Error('Physical Ingredient Supply off-map/phase mismatch.');
    // Autonomous supply is optional work, not an obligation to leave after
    // the decision. Retain the other physical work limits before departure.
    // Never abort off-map through the indoor release lifecycle.
    if(p.autonomous&&!a.offMap&&physicalSupplyNeedsTooHigh(a,{autonomousFoodRecovery:true})){
      abortAction(a,'身體狀況已不適合外出取得食材');return;
    }
    if(!a.offMap&&!SP.exitStructurallyAvailable?.(state,exit)){
      abortAction(a,'外出食材供應出口暫時不可使用');return;
    }
    if(p.phase==='toCarrier'){
      if(!reserve('object:'+carrier.id,a)){
        p.wait=(p.wait||0)+1;
        if(p.wait>=MAX_INTERACTION_WAIT)abortAction(a,'等待實體搬運容器逾時');
        return;
      }
      p.wait=0;
      if(!moveToInteraction(a,{kind:'object',id:carrier.id},'前往取得實體食材搬運籃','pickup'))return;
      p.phase='takeCarrier';return;
    }
    if(p.phase==='takeCarrier'){
      if(p.autonomous){
        const observed=inspectAndRemember(a,carrier.id);
        if(!observed){abortAction(a,'無法合法檢視搬運容器');return;}
        if(observed.objectIds.some(id=>I.hasIngredient(state.objects[id])||F.hasMeal(state.objects[id]))){
          abortAction(a,'已在搬運容器發現食物',{dropHeld:false});return;
        }
        let sampleId='inspection-sample';while(Object.prototype.hasOwnProperty.call(state.objects,sampleId))sampleId+=':';
        const sample=I.createIngredientObject({id:sampleId,typeId:source.ingredientTypeId,containedBy:carrier.id});
        if(!S.storageLegality({...state,objects:{...state.objects,[sampleId]:sample}},carrier.id,sampleId)){
          abortAction(a,'已檢視的搬運容器沒有足夠容量',{dropHeld:false});return;
        }
      }
      if(!holdObject(a,carrier.id)){abortAction(a,'無法合法拿起實體搬運籃');return;}
      releaseReservation('object:'+carrier.id,a);
      p.phase='toExit';
      addEvent(a.name+'拿起'+carrier.name+'準備外出取得實體食材。','normal',[],{actor:a.id,action:'takeSupplyCarrier',carrier:carrier.id,mode:p.mode});
      return;
    }
    if(a.held!==carrier.id)throw new Error('Physical Ingredient Supply lost its held ordinary carrier.');
    if(p.phase==='toExit'){
      if(!moveToExact(a,exit.access,'攜帶普通籃子前往場景出口'))return;
      p.phase='exit';return;
    }
    if(p.phase==='exit'){
      a.offMap=true;standUp(a);p.phase='work';
      p.exitEventId=addEvent(a.name+'帶著'+carrier.name+'離開場景尋找實體食材。','normal',p.decisionObservationEventIds||[],{
        actor:a.id,action:'physicalIngredientSupplyExit',carrier:carrier.id,sourceId:source.id,exitId:exit.id});
      return;
    }
    if(p.phase==='work'){
      if(source.availableUnits===0){rememberSourceExhausted(a,p);p.phase='return';return;}
      if(physicalSupplyNeedsTooHigh(a,{autonomousFoodRecovery:p.autonomous===true})||(p.unitLimit!==null&&p.acquiredIds.length>=p.unitLimit)){
        p.phase='return';return;
      }
      if(!Number.isSafeInteger(source.availableUnits)||source.availableUnits<0
        ||!Number.isSafeInteger(source.nextSerial)||source.nextSerial<1
        ||!Number.isSafeInteger(source.workTicksPerUnit)||source.workTicksPerUnit<1)
        throw new Error('Physical Ingredient Supply source state is corrupt.');
      const id='ingredient:offmap:'+source.id+':'+source.nextSerial;
      if(Object.prototype.hasOwnProperty.call(state.objects,id))throw new Error('Physical Ingredient Supply Object ID collision: '+id);
      const candidate=I.createIngredientObject({id,typeId:source.ingredientTypeId,containedBy:carrier.id});
      // Pure candidate view: canonical state changes only after the storage check passes.
      const view={...state,objects:{...state.objects,[id]:candidate}};
      if(!S.storageLegality(view,carrier.id,id)){p.phase='return';return;}
      applyExertion(a,1.05,'場景外取得食材',{thirstFactor:.33,hungerFactor:.10});
      p.workLeft--;
      if(p.workLeft>0)return;
      // An acquired unit has one Object, one stock decrement and one canonical Event.
      // Advance before listener dispatch so an exception cannot duplicate an acquisition.
      state.objects[id]=candidate;
      source.availableUnits--;
      source.nextSerial++;
      p.acquiredIds.push(id);
      p.workLeft=source.workTicksPerUnit;
      if(source.availableUnits===0||(p.unitLimit!==null&&p.acquiredIds.length>=p.unitLimit))p.phase='return';
      p.lastAcquisitionEventId=addEvent(a.name+'取得一件實體'+candidate.name+'，裝進'+carrier.name+'。','good',
        [p.lastAcquisitionEventId||p.exitEventId].filter(Boolean),{
          actor:a.id,action:'physicalIngredientAcquired',sourceId:source.id,ingredientId:id,
          carrier:carrier.id,objectId:id,amountGrams:I.massGrams(candidate),
          sourceRemainingUnits:source.availableUnits,entities:['object:'+id,'object:'+carrier.id]});
      recordMaterialCause(id,p.lastAcquisitionEventId);
      rememberOwnTransfer(a,id,null,carrier.id);
      containerKnowledge(a)?.recordSourceExperience(state,a,source.id,'acquired',p.lastAcquisitionEventId);
      if(source.availableUnits===0)rememberSourceExhausted(a,p);
      return;
    }
    // Reentry waits for the same exit to reopen; it cannot teleport a carried basket.
    if(!SP.exitStructurallyAvailable?.(state,exit))return;
    a.offMap=false;a.position={...exit.access};
    const acquiredIds=[...p.acquiredIds],causeIds=[p.lastAcquisitionEventId||p.exitEventId].filter(Boolean);
    if(p.autonomous){
      if(!inspectAndRemember(a,carrier.id))for(const id of acquiredIds)rememberOwnTransfer(a,id,null,carrier.id);
    }
    const canContinue=p.autonomous&&acquiredIds.length&&!physicalSupplyNeedsTooHigh(a,{autonomousFoodRecovery:true})&&a.activeIntent?.id===p.intentId&&a.activeIntent?.kind==='replenishSupply';
    if(!canContinue)finishAction(a); // explicit R3 and urgent return retain canonical release
    const returnEventId=addEvent(a.name+'帶著'+carrier.name+'及'+acquiredIds.length+'件實體食材返回場景。','good',causeIds,{
      actor:a.id,action:'physicalIngredientSupplyReturn',sourceId:source.id,exitId:exit.id,
      carrier:carrier.id,ingredientIds:acquiredIds,entities:['object:'+carrier.id,...acquiredIds.map(id=>'object:'+id)],
      position:positionRef(a.position)});
    for(const id of acquiredIds)recordMaterialCause(id,returnEventId);
    if(canContinue){
      const choice=window.SimEngine.physicalUnloadingOption?.(state,a,{sourceId:carrier.id,returnEventId});
      const next=choice?.id==='transferContainedObjects'?buildAction(a,choice):null;
      if(!next){finishAction(a);return;}
      const priorDecisionId=p.decisionId||null,intent=a.activeIntent;
      finishAction(a,{dropHeld:false});
      next.intentId=intent.id;next.returnEventId=returnEventId;
      a.action=next;
      window.SimEngine.adoptDecisionEvidence(state,a,next,{source:{type:'supplyContinuation',tick:state.tick,intentKind:intent.kind},contributors:choice.decisionContributors,utility:choice.score,priorDecisionId});
    }
  }

  function stepExternalSupply(a,p){if(p.mode==='physicalIngredient'){stepPhysicalIngredientSupply(a,p);return;}if(p.mode!==undefined)throw new Error('Unknown externalSupply mode: '+String(p.mode));const exit=SP.getExit?.(state,p.exitId),dest=state.objects[p.destinationId],carrier=state.objects[p.carrierId];if(!exit||!SP.exitStructurallyAvailable?.(state,exit)||!dest||!carrier||!logisticsContainerCanCarry(carrier,p.resource)){abortAction(a,'外出補給的出口、入庫點或物流容器已失效');return;}if(p.phase==='toCarrier'){if(!reserve(`object:${carrier.id}`,a)){p.wait=(p.wait||0)+1;if(p.wait>=MAX_INTERACTION_WAIT)abortAction(a,'等不到可用的物流容器');return;}p.wait=0;if(!moveToInteraction(a,{kind:'object',id:carrier.id},`去拿${carrier.name}準備外出`,'pickup'))return;p.phase='takeCarrier';return;}if(p.phase==='takeCarrier'){if(!holdObject(a,carrier.id)){abortAction(a,`沒能拿起${carrier.name}`);return;}releaseReservation(`object:${carrier.id}`,a);addEvent(`${a.name}拿起${carrier.name}，準備帶它外出補給。`,'normal',[],{actor:a.id,action:'takeSupplyCarrier',carrier:carrier.id,position:positionRef(a.position)});p.phase='toExit';return;}if(p.phase==='toExit'){if(a.held!==carrier.id){abortAction(a,`途中已經沒有拿著${carrier.name}`);return;}if(!moveToExact(a,exit.access,'拿著物流容器準備外出補給'))return;p.phase='exit';return;}if(p.phase==='exit'){if(a.held!==carrier.id){abortAction(a,`沒有帶著${carrier.name}，無法外出搬貨`);return;}a.offMap=true;standUp(a);addEvent(`${a.name}帶著${carrier.name}從出口外出補給${resourceName(p.resource)}。`,'normal',[],{actor:a.id,carrier:carrier.id,action:'supplyExit'});p.phase='work';return;}if(p.phase==='work'){if(a.needs.fatigue>88||a.needs.sleepNeed>96||a.needs.thirst>94||a.needs.hunger>94){a.offMap=false;a.position={...exit.access};abortAction(a,'身體狀況太差，提早帶著物流容器回家');return;}applyExertion(a,1.05,'外出補給工作',{thirstFactor:.33,hungerFactor:.10});p.workLeft--;if(p.workLeft<=0){const requested=rand(32,46),m=putResource(carrier.id,p.resource,requested);p.produced=m;a.offMap=false;a.position={...exit.access};p.phase='toDestination';addEvent(`${a.name}完成外出補給，${carrier.name}裡裝了 ${Math.round(m)} 單位${resourceName(p.resource)}，並帶回出口。`,'good',[],{actor:a.id,carrier:carrier.id,action:'supplyReturn',amount:m,resource:p.resource,load:containerLoad(carrier.id)});}return;}if(p.phase==='toDestination'){if(a.held!==carrier.id){abortAction(a,`回家途中已經沒有拿著${carrier.name}`);return;}if(!moveToInteraction(a,{kind:'object',id:dest.id},`把${carrier.name}帶到${dest.name}`,'deposit'))return;p.phase='deposit';return;}if(p.phase==='deposit'){if(a.held!==carrier.id||!actorCanTransfer(a,carrier.id,dest.id,'deposit')){abortAction(a,`${carrier.name}沒有在能入庫的位置`);return;}const m=transferResource(p.resource,carrier.id,dest.id,amountAt(carrier.id,p.resource));state.supply.trips++;state.supply.totalProduced+=m;addEvent(`${a.name}把${carrier.name}裡的 ${Math.round(m)} 單位${resourceName(p.resource)}放進${dest.name}。`,'good',[],{actor:a.id,carrier:carrier.id,action:'supplyDeposit',from:carrier.id,to:dest.id,amount:m,resource:p.resource});finishAction(a);return;}}


  // One physical transfer owner; autonomous callers only select a known class.
  function stepTransferContainedObjects(a,p){
    const source=state.objects?.[p.sourceId],target=SP.objectContainerTarget(state,p.destinationId);
    if(!source||source.portable!==true||source.objectContainment!==true||source.resourceContainer===true
      ||!target||target.entity.objectContainment!==true||p.sourceId===p.destinationId||a.offMap){
      abortAction(a,'容器轉移的來源或目的地失效');return;
    }
    const destination={kind:target.kind,id:target.id},targetAffordance=target.kind==='object'?'receive':'default';
    const keys=['object:'+source.id,(target.kind==='object'?'object:':'furniture:')+target.id];
    const destinationOwner=reservationOwner(keys[1]);
    if(p.autonomous&&a.held===source.id&&p.phase==='toDestination'&&target.kind==='furniture'&&destinationOwner&&destinationOwner.id!==a.id){
      // Someone else is using the storage place: keep carrying, go there and wait a limited time.
      if(physicalSupplyNeedsTooHigh(a,{autonomousFoodRecovery:true})){abortAction(a,'身體狀況已不適合卸貨');return;}
      if(!reserve(keys[0],a)){abortAction(a,'容器預約失效');return;}
      // The user may also stand on the only access cell, so this wait has its own
      // limit; moveToInteraction clears p.wait whenever the actor moves or arrives.
      p.wait=Math.min(p.wait||0,MAX_INTERACTION_WAIT-2);
      const arrived=moveToInteraction(a,destination,'攜帶容器前往卸貨點',targetAffordance);
      if(a.action!==p||(!arrived&&!p.wait))return;
      p.destinationWaitTicks=(p.destinationWaitTicks||0)+1;
      if(p.destinationWaitTicks>=BUSY_STORAGE_WAIT_TICKS)abortAction(a,'等待收納處使用逾時');
      return;
    }
    if(p.destinationWaitTicks){p.destinationWaitTicks=0;p.wait=0;}
    if(keys.some(key=>reservationOwner(key)?.id&&reservationOwner(key).id!==a.id)
      ||(target.kind==='object'&&holderOf(target.id))){
      abortAction(a,'容器已有其他持有者或預約');return;
    }
    if(p.autonomous){
      const assignment=window.SimTidyingState.knownAssignments(state,a).find(x=>x.id===p.storageAssignmentId);
      if(assignment?.objectClass!==p.objectClass||p.objectClass!=='ingredient'||assignment?.target.id!==target.id||target.kind!=='furniture'){
        abortAction(a,'已知收納指定失效');return;
      }
      if(physicalSupplyNeedsTooHigh(a,{autonomousFoodRecovery:true})){abortAction(a,'身體狀況已不適合卸貨');return;}
      // Keep ownership of the placed carrier and the destination through cleanup.
      if(keys.some(key=>!reserve(key,a))){abortAction(a,'容器預約失效');return;}
    }
    if(p.phase==='toSource'){
      const holder=holderOf(source.id);
      if(holder&&holder.id!==a.id){abortAction(a,'來源容器已被其他人持有');return;}
      if(!moveToInteraction(a,{kind:'object',id:source.id},'前往拿取收納容器','pickup'))return;
      p.phase='takeSource';return;
    }
    if(p.phase==='takeSource'){
      if(!reserve('object:'+source.id,a)){p.wait++;if(p.wait>=MAX_INTERACTION_WAIT)abortAction(a,'來源容器預約逾時');return;}
      if(p.autonomous&&!SP.isAtInteraction(state,a,{kind:'object',id:source.id},'pickup')){p.phase='toSource';return;}
      if(!holdObject(a,source.id)){abortAction(a,'不能合法拿起來源容器');return;}
      if(!p.autonomous)releaseReservation('object:'+source.id,a);p.phase='toDestination';return;
    }
    if(p.phase==='toDestination'){
      if(a.held!==source.id){abortAction(a,'搬運中失去來源容器',{dropHeld:false});return;}
      if(!moveToInteraction(a,destination,'攜帶容器前往卸貨點',targetAffordance))return;
      if(p.autonomous&&!inspectAndRemember(a,target.id)){abortAction(a,'無法合法檢視入庫容器');return;}
      p.phase=O.availableSupportHands(state,a)>=1?'inspectHeld':'placeSource';return;
    }
    if(p.phase==='placeSource'){
      if(a.held!==source.id){abortAction(a,'放下前已失去來源容器',{dropHeld:false});return;}
      const placement=stepIntentionalNearbyPlacement(a,p);
      if(!placement)return;
      if(p.intentionalPlacement){delete p.intentionalPlacement;delete p.spatialGoal;delete p.locomotionStep;delete p.locomotionCredit;clearLocomotionState(a);}
      p.releaseEventId=addEvent(a.name+'放下'+source.name+'以騰出雙手卸貨。','normal',[],{
        actor:a.id,action:'releaseCargoCarrier',objectId:source.id,sourceId:source.id,position:positionRef(placement.node)});
      p.phase='inspectPlaced';return;
    }
    if(p.phase==='inspectHeld'||p.phase==='inspectPlaced'){
      const held=p.phase==='inspectHeld';
      if(held&&a.held!==source.id){abortAction(a,'無法持籃檢視',{dropHeld:false});return;}
      if(!held&&!moveToInteraction(a,{kind:'object',id:source.id},'接觸已放下的容器','pickup'))return;
      const observed=inspectAndRemember(a,source.id);
      if(!observed){abortAction(a,'無法在合法位置檢視容器內容');return;}
      p.observedIds=p.autonomous?observed.objectIds.filter(id=>I.hasIngredient(state.objects[id])):[...observed.objectIds];p.nextIndex=0;
      p.phase=held?'transferHeld':'takePlaced';
      if(!p.observedIds.length)finishAction(a,{dropHeld:held});
      return;
    }
    if(p.phase==='transferHeld'){
      if(a.held!==source.id||O.availableSupportHands(state,a)<1){
        abortAction(a,'已無可操作內容物的空手',{dropHeld:false});return;
      }
      const objectId=p.observedIds[p.nextIndex];
      if(!objectId){finishAction(a);return;}
      const observed=inspectContainedObjects(a,source.id);
      const transferred=observed&&transferContainedObject(a,objectId,target.id,observed,[p.lastTransferEventId]);
      if(!transferred){if(p.autonomous)inspectAndRemember(a,target.id);abortAction(a,'物件轉移的接觸、容量或預約檢查失敗');return;}
      p.lastTransferEventId=transferred.eventId;p.nextIndex++;
      if(p.nextIndex>=p.observedIds.length)finishAction(a);
      return;
    }
    if(p.phase==='takePlaced'){
      const objectId=p.observedIds[p.nextIndex];
      if(!objectId){finishAction(a,{dropHeld:false});return;}
      if(a.held){abortAction(a,'已有其他持有物，不能從放下的容器取物');return;}
      if(p.autonomous){
        if(!moveToInteraction(a,{kind:'object',id:source.id},'接觸已放下的容器','pickup'))return;
        const local=inspectContainedObjects(a,source.id);
        if(!local?.objectIds.includes(objectId)){inspectAndRemember(a,source.id);abortAction(a,'接觸後發現來源內容已改變');return;}
      }else if(!state.objects?.[objectId]||state.objects[objectId].containedBy!==source.id){
        abortAction(a,'檢視後來源內容已改變');return;
      }
      if(!p.autonomous&&!transferredChildFits(source.id,target.id,objectId)){
        abortAction(a,'目的地沒有足夠收納容量');return;
      }
      if(!moveToInteraction(a,{kind:'object',id:objectId},'從已放下的容器拿取物件','pickup'))return;
      const observed=inspectContainedObjects(a,source.id);
      if(p.autonomous&&observed?.objectIds.includes(objectId)){
        const memory=containerKnowledge(a)?.readContainer(state,a,target.id),capacity=S.storageOf(target.entity).capacityCubicMeters;
        if(memory?.fresh&&memory.items.reduce((sum,x)=>sum+x.volumeCubicMeters,0)+S.physicalVolumeCubicMeters(state.objects[objectId])>capacity+Math.max(1e-12,capacity*1e-9)){
          abortAction(a,'已檢視的入庫容器沒有足夠容量');return;
        }
      }
      if(!observed?.objectIds.includes(objectId)||!O.canHoldObject(state,a,objectId)){
        abortAction(a,'目前無法合法接觸或拿取內容物');return;
      }
      if(!reserve('object:'+objectId,a)){p.wait++;if(p.wait>=MAX_INTERACTION_WAIT)abortAction(a,'內容物預約逾時');return;}
      if(!takeContainedObject(a,objectId)){abortAction(a,'物件取出失敗');return;}
      p.itemId=objectId;
      p.pickupEventId=addEvent(a.name+'從'+source.name+'取出'+endpointName(objectId)+'。','normal',
        [p.lastTransferEventId,p.releaseEventId,materialCause(objectId)].filter(Boolean),
        {actor:a.id,action:'takeContainerCargo',objectId,from:source.id,entities:['object:'+source.id,'object:'+objectId]});
      recordMaterialCause(objectId,p.pickupEventId);
      p.phase='carryChild';return;
    }
    if(p.phase==='carryChild'){
      if(!p.itemId||a.held!==p.itemId){abortAction(a,'搬運中已失去取出的物件',{dropHeld:false});return;}
      if(!moveToInteraction(a,destination,'將物件送往收納處',targetAffordance))return;
      p.phase='storeChild';return;
    }
    if(p.phase==='storeChild'){
      if(a.held!==p.itemId||!SP.isAtInteraction(state,a,destination,targetAffordance)
        ||!containHeldObject(a,target.id)){
        if(p.autonomous)inspectAndRemember(a,target.id);abortAction(a,'無法合法將物件存入目的地');return;
      }
      p.lastTransferEventId=addEvent(a.name+'把'+endpointName(p.itemId)+'從'+source.name+'收進'+endpointName(target.id)+'。','good',
        [p.pickupEventId].filter(Boolean),{actor:a.id,action:'objectContainerTransfer',
          objectId:p.itemId,from:source.id,to:target.id,sourceId:source.id,destinationId:target.id,method:'placedSourcePickup',
          entities:['object:'+p.itemId,'object:'+source.id,(target.kind==='object'?'object:':'furniture:')+target.id]});
      recordMaterialCause(p.itemId,p.lastTransferEventId);
      releaseReservation('object:'+p.itemId,a);
      p.itemId=null;p.pickupEventId=null;p.nextIndex++;p.phase='takePlaced';return;
    }
    abortAction(a,'未知的容器轉移階段');
  }
  // One tick of washing the held dishware. Returns null away from the source, true once it is clean.
  function stepWashHeld(a,p){
    const object=state.objects[a.held];
    if(!SP.isAtInteraction(state,a,{kind:'source',id:p.washSourceId},'fill')){delete p.washTicks;return null;}
    p.washTicks=(p.washTicks||0)+1;
    if(p.washTicks<window.SimDishware.washTicks(object))return false;
    const poured={},causes=[];
    for(const [r,amount] of Object.entries({...object.contents})){
      const cause=resourceCause(object.id,r);if(cause)causes.push(cause);
      poured[r]=takeResource(object.id,r,amount);setResourceCause(object.id,r,null);
    }
    delete object.needsWash;delete p.washTicks;
    addEvent(a.name+'洗好了'+object.name+'。','good',causes,{actor:a.id,action:'washObject',objectId:object.id,source:p.washSourceId,poured,position:positionRef(a.position)});
    return true;
  }
  function putAwayDestinationValid(assignment,dest){return assignment?.mode==='support'?dest?.supportsObjects===true:dest?.objectContainment===true;}
  function noteBookPutAway(a,object){if(object.affordances?.includes('read'))a.metrics.lastBookPutAwayTick=state.tick;}
  function stepPutAwayObject(a,p){
    const fail=(reason,options)=>{window.SimTidyingState.deferPutAway(state,a,p.storageAssignmentId);abortAction(a,reason,options);};
    const assignment=state.objectStorageAssignments?.find(item=>item.id===p.storageAssignmentId);
    const object=state.objects?.[p.targetObject],dest=state.furniture?.[p.destinationId];
    if(!assignment||assignment.objectId!==p.targetObject||assignment.target?.id!==p.destinationId||!a.knownObjectStorageAssignmentIds?.includes(assignment.id)||!putAwayDestinationValid(assignment,dest)){
      fail('指定收納關係或位置已失效');return;
    }
    if(p.phase==='toObject'||p.phase==='take'){
      if(!object||!['free','supported'].includes(SP.objectLocationState(state,object.id))||holderOf(object.id)||!O.canHoldObject(state,a,object)){
        fail('物件目前已無法拿取');return;
      }
      if(p.phase==='toObject'){
        if(!moveToInteraction(a,{kind:'object',id:object.id},'前往收拾物件','pickup'))return;
        p.phase='take';return;
      }
      if(!reserve('object:'+object.id,a)){
        p.wait=(p.wait||0)+1;
        if(p.wait>=MAX_INTERACTION_WAIT)fail('等待物件使用權逾時');
        return;
      }
      if(!SP.isAtInteraction(state,a,{kind:'object',id:object.id},'pickup')||!holdObject(a,object.id)){fail('無法在合法位置拿取物件');return;}
      releaseReservation('object:'+object.id,a);
      recordMaterialCause(object.id,addEvent(a.name+'拿起了'+endpointName(object.id)+'，準備歸位。','normal',[materialCause(object)],{actor:a.id,objectId:object.id,storageAssignmentId:assignment.id,action:'takeForPutAway'}));
      if(window.SimDishware.needsWash(object)){
        const source=window.SimDishware.washSource(state,a);
        if(!source){fail('目前沒有可用的清洗位置');return;}
        p.washSourceId=source.id;p.phase='toWash';return;
      }
      p.phase='toStorage';return;
    }
    if(a.held!==p.targetObject){fail('搬運中失去目標物件',{dropHeld:false});return;}
    if(p.phase==='toWash'||p.phase==='wash'){
      if(!state.sources[p.washSourceId]){fail('清洗位置已不存在');return;}
      if(p.phase==='toWash'){
        if(!moveToInteraction(a,{kind:'source',id:p.washSourceId},'帶餐具去清洗','fill'))return;
        p.phase='wash';return;
      }
      const washed=stepWashHeld(a,p);
      if(washed===null){p.phase='toWash';return;}
      if(washed)p.phase='toStorage';
      return;
    }
    if(p.phase==='toStorage'){
      if(assignment.mode==='support'?!approachWorkspaceSupport(a,p,dest.id,'前往指定檯面',fail):!moveToInteraction(a,{kind:'furniture',id:dest.id},'前往指定收納處'))return;
      p.phase='store';return;
    }
    if(p.phase==='store'&&assignment.mode==='support'){
      const placement=SP.releaseHeldObjectOnSupport(state,a,dest.id);
      if(!placement){fail('指定檯面目前放不下物件');return;}
      noteBookPutAway(a,object);recordMaterialCause(object.id,addEvent(a.name+'把'+endpointName(object.id)+'放回'+endpointName(dest.id)+'。','good',[materialCause(object)],{actor:a.id,objectId:object.id,storageAssignmentId:assignment.id,destinationId:dest.id,supportId:dest.id,position:positionRef(placement.node),action:'putAwayObject'}));
      finishAction(a,{dropHeld:false});return;
    }
    if(p.phase==='store'){
      if(!SP.isAtInteraction(state,a,{kind:'furniture',id:dest.id},'default')||!containHeldObject(a,dest.id)){fail('無法在指定收納處放入物件');return;}
      noteBookPutAway(a,object);recordMaterialCause(object.id,addEvent(a.name+'把'+endpointName(object.id)+'收進'+endpointName(dest.id)+'。','good',[materialCause(object)],{actor:a.id,objectId:object.id,storageAssignmentId:assignment.id,destinationId:dest.id,action:'putAwayObject'}));
      finishAction(a,{dropHeld:false});return;
    }
    fail('未知的收納階段');
  }
  // Action-local workspace preparation, not a second Object or occupancy owner.
  // One bounded preparation attempt; the existing B2 bound still applies per relocation.
  const WORKSPACE_CLEARING_VERSION='workspace-clearing-v1',WORKSPACE_PREPARATION_MAX_TICKS=96;
  function atWorkspaceSupport(a,supportId){
    const here=SP.nodeForAgent(state,a);
    return !!here&&SP.supportContactNodes(state,supportId,a).some(node=>SP.nodeSame(state,node,here));
  }
  function approachWorkspaceSupport(a,p,supportId,reason,giveUp=message=>abortAction(a,message)){
    if(atWorkspaceSupport(a,supportId))return true;
    const goal=SP.bestCandidateNodeResult(state,a,SP.supportContactNodes(state,supportId,a),{mode:locomotionRuntime()?'auto':'walk'})?.node;
    if(!goal){p.wait=(p.wait||0)+1;if(p.wait>=MAX_INTERACTION_WAIT)giveUp('無法接近指定工作面');return false;}
    p.wait=0;p.spatialGoal={...goal};
    moveToward(a,goal,reason);return false;
  }
  function workspaceObjectInUse(a,object){
    // Protect actual ongoing contact use not covered by object reservations.
    // This is an execution safety guard, not observation of another private plan.
    return Object.values(state.agents).some(other=>{
      if(other.id===a.id||other.offMap)return false;
      const action=other.action;
      if(['drinkWater','drinkAlcohol'].includes(action?.kind)&&action.phase==='drink'&&action.targetObject===object.id)
        return SP.isAtInteraction(state,other,{kind:'object',id:object.id},'drinkFrom');
      if(action?.kind==='eat'&&['eatingMeal','serveMeal'].includes(action.phase)){
        const meal=state.objects[action.foodSource];
        if(meal&&(meal.id===object.id||meal.containedBy===object.id))
          return SP.isAtInteraction(state,other,{kind:'object',id:meal.id},action.phase==='serveMeal'?'serve':'eatFrom');
      }
      return false;
    });
  }
  function workspaceBlockerAvailable(a,w,object,cellKey){
    if(!object||w.protectedIds.includes(object.id)||object.supportId!==w.supportId||object.containedBy||
      holderOf(object.id)||!O.canHoldObject(state,a,object))return false;
    const node=SP.objectNode(state,object.id);
    if(!node||SP.nodeKey(state,node)!==cellKey)return false;
    const owner=reservationOwner('object:'+object.id);
    return (!owner||owner.id===a.id)&&!workspaceObjectInUse(a,object);
  }
  function workspaceObjectObserved(a,object){
    const target={kind:'object',id:object.id},P=window.SimPerception;
    // Explicit local inspection at actual pickup contact, or current visual evidence.
    // A furniture-level contact alone does not reveal every Object identity.
    return SP.isAtInteraction(state,a,target,'pickup')||
      (!P?.lacksVisualPoseEnvelopeForSupportedLocomotion?.(a)&&P?.classifyObjectPointVisualAvailability?.(state,a,object)?.visualAvailable===true);
  }
  function workspaceCellPlan(a,w,prep){
    const L=window.SimSurfacePlacement;
    const nodes=SP.supportPlacementCells(state,w.requirement,prep.id,{intrinsicOnly:true});
    for(const node of nodes){
      const key=SP.nodeKey(state,node);
      if(w.cellKey&&w.cellKey!==key)continue;
      const status=L.surfacePlacementStatus(state.objects,prep,node,w.requirement);
      if(status.reason!=='surface-area-exceeded')continue;
      const candidates=Object.values(state.objects).filter(o=>!w.attemptedIds.includes(o.id)&&
        (!w.candidateIds||w.candidateIds.includes(o.id))&&workspaceBlockerAvailable(a,w,o,key)&&workspaceObjectObserved(a,o))
        .sort((x,y)=>x.id.localeCompare(y.id));
      // Pure, query-local projection: use B1 to establish whether observed movable
      // blockers could make the cell legal. Never mutate World to test a plan.
      const projected={...state.objects};
      for(const o of candidates)delete projected[o.id];
      if(candidates.length&&L.surfacePlacementStatus(projected,prep,node,w.requirement).ok)
        return {cellKey:key,candidateIds:candidates.map(o=>o.id)};
    }
    return null;
  }
  function stepWorkspacePreparation(a,p){
    const w=p.workspace,prep=state.furniture[w?.supportId];
    if(!w||!prep||state.tick-w.started>=WORKSPACE_PREPARATION_MAX_TICKS){
      abortAction(a,'清理工作面未能在有限嘗試內完成',{causeIds:[w?.lastEventId].filter(Boolean)});return;
    }
    if(w.pickupEventId){
      if(a.held!==w.blockerId){abortAction(a,'清理期間持物已改變',{dropHeld:false,causeIds:[w.pickupEventId]});return;}
      if(state.reservations['object:'+w.blockerId]!==a.id){abortAction(a,'清理物件預約已失效',{causeIds:[w.pickupEventId]});return;}
      const placement=stepIntentionalNearbyPlacement(a,p,{excludedNodeKeys:[w.cellKey],preferredSupportId:prep.id});
      if(!placement)return;
      w.lastEventId=addEvent(a.name+'移開了妨礙工作面的'+endpointName(w.blockerId)+'。','normal',[w.pickupEventId],{
        actor:a.id,action:'workspaceRelocate',activity:p.kind,objectId:w.blockerId,workspaceSupportId:prep.id,
        supportId:placement.supportId,position:positionRef(placement.node),
        entities:['object:'+w.blockerId,'furniture:'+prep.id]});
      recordMaterialCause(w.blockerId,w.lastEventId);
      releaseReservation('object:'+w.blockerId,a);
      w.blockerId=null;w.pickupEventId=null;
      delete p.intentionalPlacement;delete p.spatialGoal;delete p.locomotionStep;delete p.locomotionCredit;clearLocomotionState(a);
      return;
    }
    if(a.held){abortAction(a,'清理工作面前必須有空手',{dropHeld:false});return;}
    // Recheck the requested space before any additional pickup, including when
    // another actor has already cleared it between selection and execution.
    if(atWorkspaceSupport(a,prep.id)&&SP.supportPlacementCells(state,w.requirement,prep.id).length){
      if(w.blockerId)releaseReservation('object:'+w.blockerId,a);
      return true;
    }
    if(w.blockerId){
      const object=state.objects[w.blockerId];
      if(state.reservations['object:'+w.blockerId]!==a.id||!workspaceBlockerAvailable(a,w,object,w.cellKey)){
        releaseReservation('object:'+w.blockerId,a);w.blockerId=null;return;
      }
      if(!moveToInteraction(a,{kind:'object',id:object.id},'前往拿起工作面阻礙物','pickup'))return;
      if(!workspaceBlockerAvailable(a,w,object,w.cellKey)||!holdObject(a,object.id)){
        releaseReservation('object:'+object.id,a);w.blockerId=null;return;
      }
      w.pickupEventId=addEvent(a.name+'拿起妨礙工作面的'+endpointName(object.id)+'。','normal',[w.lastEventId,materialCause(object)].filter(Boolean),{
        actor:a.id,action:'workspacePickup',activity:p.kind,objectId:object.id,workspaceSupportId:prep.id,
        entities:['object:'+object.id,'furniture:'+prep.id]});
      recordMaterialCause(object.id,w.pickupEventId);
      return;
    }
    if(!approachWorkspaceSupport(a,p,prep.id,'前往確認備料工作面'))return;
    if(SP.supportPlacementCells(state,w.requirement,prep.id).length)return true;
    const plan=workspaceCellPlan(a,w,prep);
    if(!plan){abortAction(a,'指定工作面沒有可安全移開且足夠的阻礙物',{dropHeld:false,causeIds:[w.lastEventId].filter(Boolean)});return;}
    if(!w.cellKey){
      w.cellKey=plan.cellKey;w.candidateIds=plan.candidateIds;
      w.lastEventId=addEvent(a.name+'確認工作面需要清出空間。','normal',[],{
        actor:a.id,action:'workspaceObstruction',activity:p.kind,workspaceSupportId:prep.id,
        entities:['furniture:'+prep.id]});
    }
    const id=plan.candidateIds[0];w.attemptedIds.push(id);
    if(reserve('object:'+id,a))w.blockerId=id;
  }

  function stepPantryCooking(a,p){
    const pantry=state.furniture?.[p.storageSourceId],prep=state.furniture?.[p.sourceId];
    const station=state.furniture?.[p.stationId],pot=state.objects?.[p.potId];
    const keys=['furniture:'+p.storageSourceId,'furniture:'+p.sourceId,'furniture:'+p.stationId,'object:'+p.potId];
    if(a.offMap||pantry?.objectContainment!==true||prep?.supportsObjects!==true||prep.cookingStation===true||
      station?.cookingStation!==true||!pot||!C.potsOnStation(state,p.stationId).some(x=>x.id===p.potId)||
      keys.some(key=>reservationOwner(key)?.id&&reservationOwner(key).id!==a.id)){
      abortAction(a,'取料來源、檯面、料理設備或預約已失效',{dropHeld:!!a.held&&(a.held===p.ingredientId||a.held===p.workspace?.blockerId)});return;
    }
    if(p.phase==='prepareWorkspace'){
      if(keys.some(key=>state.reservations[key]!==a.id)||state.reservations['object:'+p.ingredientId]!==a.id){abortAction(a,'備料預約已失效');return;}
      if(stepWorkspacePreparation(a,p)===true){p.workspaceEventId=p.workspace.lastEventId;delete p.workspace;p.phase='returnForIngredient';}
      return;
    }
    if(p.phase==='toStorage'||p.phase==='returnForIngredient'){
      if(a.held){abortAction(a,'取料前必須有空手',{dropHeld:false});return;}
      if(!keys.every(key=>reserve(key,a))){abortAction(a,'無法預約取料位置及設備',{dropHeld:false});return;}
      if(!moveToInteraction(a,{kind:'furniture',id:pantry.id},'前往固定收納處檢視','default'))return;
      const observed=inspectAndRemember(a,pantry.id);
      const ingredient=observed?.objectIds.map(id=>state.objects[id]).find(item=>(p.phase!=='returnForIngredient'||item?.id===p.ingredientId)&&window.SimEngine.stagingIngredientEligible(state,a,item,pantry.id,station.id,pot.id,prep.id));
      if(!ingredient){abortAction(a,'收納處沒有已檢視且可合法料理的食材',{dropHeld:false});return;}
      if(p.phase==='toStorage'&&(!atWorkspaceSupport(a,prep.id)||!SP.supportPlacementCells(state,ingredient,prep.id).length)){
        if(!reserve('object:'+ingredient.id,a)){abortAction(a,'無法預約已檢視的食材',{dropHeld:false});return;}
        p.ingredientId=ingredient.id;
        p.workspace={started:state.tick,supportId:prep.id,protectedIds:[ingredient.id,p.potId],requirement:{id:ingredient.id,placementFootprint:{...ingredient.placementFootprint}},attemptedIds:[],cellKey:null,candidateIds:null,blockerId:null,pickupEventId:null,lastEventId:null};
        p.phase='prepareWorkspace';return;
      }
      if(!SP.isAtInteraction(state,a,{kind:'object',id:ingredient.id},'pickup')||
        !reserve('object:'+ingredient.id,a)||!takeContainedObject(a,ingredient.id)){
        abortAction(a,'無法在目前接觸位置取出食材',{dropHeld:false});return;
      }
      p.ingredientId=ingredient.id;
      p.storagePickupEventId=addEvent(a.name+'從'+endpointName(pantry.id)+'取出'+endpointName(ingredient.id)+'。','normal',[materialCause(ingredient)],
        {actor:a.id,action:'takeContainerCargo',objectId:ingredient.id,from:pantry.id,entities:['furniture:'+pantry.id,'object:'+ingredient.id]});
      recordMaterialCause(ingredient.id,p.storagePickupEventId);
      p.phase='stageIngredient';return;
    }
    if(p.phase==='stageIngredient'){
      if(a.held!==p.ingredientId||keys.some(key=>state.reservations[key]!==a.id)||state.reservations['object:'+p.ingredientId]!==a.id||
        C.eligible(state,p.ingredientId,p.stationId,{actorId:a.id,potId:p.potId})?.location!=='carried'){
        abortAction(a,'搬運食材期間持物、容量或預約已失效',{dropHeld:a.held===p.ingredientId});return;
      }
      if(!approachWorkspaceSupport(a,p,prep.id,'將食材搬到指定檯面'))return;
      if(!SP.supportPlacementCells(state,state.objects[p.ingredientId],prep.id).length){
        p.wait=(p.wait||0)+1;
        if(p.wait>=MAX_INTERACTION_WAIT)abortAction(a,'指定檯面沒有足夠的合法放置空間');
        return;
      }
      const placement=SP.releaseHeldObjectOnSupport(state,a,prep.id);
      if(!placement){
        const contacts=SP.supportContactNodes(state,prep.id,a);
        const goal=SP.bestCandidateNodeResult(state,a,contacts,{mode:locomotionRuntime()?'auto':'walk'})?.node;
        if(!goal||SP.nodeSame(state,SP.nodeForAgent(state,a),goal)){
          p.wait=(p.wait||0)+1;
          if(p.wait>=MAX_INTERACTION_WAIT)abortAction(a,'無法在指定合法檯面放置食材');
          return;
        }
        p.wait=0;p.spatialGoal={...goal};
        if(a.posture?.slotId){standUp(a,goal);return;}
        moveToward(a,goal,'將食材搬到指定檯面');return;
      }
      p.preparationEventId=addEvent(a.name+'將食材放在'+endpointName(prep.id)+'。','normal',[p.storagePickupEventId,p.workspaceEventId].filter(Boolean),{
        actor:a.id,action:'objectSupportPlacement',objectId:p.ingredientId,supportId:prep.id,sourceId:pantry.id,
        position:positionRef(placement.node),entities:['object:'+p.ingredientId,'furniture:'+prep.id]});
      recordMaterialCause(p.ingredientId,p.preparationEventId);
      releaseReservation('furniture:'+pantry.id,a);
      releaseReservation('furniture:'+prep.id,a);
      p.phase='toStation';return;
    }
  }
  // Continue an already loaded whole Ingredient. The plan rests on this actor's
  // evidence; live contents are read only by the actual inspection at contact.
  function stepLoadedInput(a,p){
    if(a.held){abortAction(a,'接續料理前必須有空手',{dropHeld:false});return;}
    if(a.offMap||!C.potsOnStation(state,p.stationId).some(pot=>pot.id===p.potId)){
      abortAction(a,'預定使用的鍋具或爐具已失效',{dropHeld:false});return;
    }
    if(!reserve('object:'+p.potId,a)||!reserve('furniture:'+p.stationId,a)){
      p.wait=(p.wait||0)+1;
      if(p.wait>=MAX_INTERACTION_WAIT)abortAction(a,'料理設備仍由他人使用',{dropHeld:false});
      return;
    }
    if(!moveToInteraction(a,{kind:'object',id:p.potId},'前往確認鍋內食材','pickup'))return;
    const observed=inspectAndRemember(a,p.potId);
    const context=observed?.objectIds.length===1&&observed.objectIds[0]===p.ingredientId
      ?C.eligible(state,p.ingredientId,p.stationId,{actorId:a.id,potId:p.potId}):null;
    if(context?.location!=='loaded'||!reserve('object:'+p.ingredientId,a)){
      abortAction(a,'到場檢視後，鍋內沒有預期且可用的完整食材',{dropHeld:false});return;
    }
    const inspection=containerKnowledge(a)?.readContainer(state,a,p.potId)?.sourceEventId;
    p.inputEventId=addEvent(a.name+'確認鍋內的完整食材，準備接續料理。','normal',[materialCause(p.ingredientId),inspection].filter(Boolean),{
      actor:a.id,action:'cookMeal',phase:'confirmLoadedInput',attemptStartedTick:p.started,ingredientId:p.ingredientId,
      potId:p.potId,stationId:p.stationId,unit:'g',inputMassGrams:context.inputMassGrams,
      entities:['object:'+p.ingredientId,'object:'+p.potId,'furniture:'+p.stationId]
    });
    recordMaterialCause(p.ingredientId,p.inputEventId);
    p.wait=0;p.phase='toCookingContact';
  }
  function stepCookMeal(a,p){
    if(p.phase==='toLoadedPot'){stepLoadedInput(a,p);return;}
    if(['toStorage','prepareWorkspace','returnForIngredient','stageIngredient'].includes(p.phase)){stepPantryCooking(a,p);return;}
    const context=C.eligible(state,p.ingredientId,p.stationId,{actorId:a.id,potId:p.potId});
    if(!context||context.pot.id!==p.potId){
      abortAction(a,'料理所需食材、鍋具或爐具已失效',{dropHeld:a.held===p.ingredientId});return;
    }
    if(a.held&&a.held!==p.ingredientId){
      abortAction(a,'料理時不能同時搬運其他物件',{dropHeld:false});return;
    }
    if(['toStation','toIngredient'].includes(p.phase)&&(context.location!=='exposed'||context.sourceId!==p.sourceId)){
      abortAction(a,'料理材料的原始來源已改變',{dropHeld:false});return;
    }
    if(p.phase==='toStation'){
      if(!reserve('object:'+p.ingredientId,a)||!reserve('object:'+p.potId,a)||!reserve('furniture:'+p.stationId,a)){
        p.wait=(p.wait||0)+1;
        if(p.wait>=MAX_INTERACTION_WAIT)abortAction(a,'料理設備或食材仍由他人使用',{dropHeld:false});
        return;
      }
      if(!moveToInteraction(a,{kind:'furniture',id:p.stationId},'前往瓦斯爐','default'))return;
      p.phase='toIngredient';return;
    }
    if(state.reservations['object:'+p.ingredientId]!==a.id||state.reservations['object:'+p.potId]!==a.id||state.reservations['furniture:'+p.stationId]!==a.id){
      abortAction(a,'料理預約已失效',{dropHeld:a.held===p.ingredientId});return;
    }
    if(p.phase==='toIngredient'){
      if(context.location!=='exposed'){
        abortAction(a,'料理材料不在可拿取的檯面',{dropHeld:false});return;
      }
      if(!moveToInteraction(a,{kind:'object',id:p.ingredientId},'前往拿取食材','pickup'))return;
      if(!holdObject(a,p.ingredientId)){
        abortAction(a,'無法拿取料理材料',{dropHeld:false});return;
      }
      p.pickupEventId=addEvent(a.name+'從合法支撐表面取得完整料理食材。','normal',[p.preparationEventId,materialCause(p.ingredientId)].filter(Boolean),{
        actor:a.id,action:'cookMeal',phase:'pickupIngredient',ingredientId:p.ingredientId,
        sourceId:p.sourceId,potId:p.potId,stationId:p.stationId,
        entities:['object:'+p.ingredientId,'furniture:'+p.sourceId,'object:'+p.potId,'furniture:'+p.stationId]
      });
      recordMaterialCause(p.ingredientId,p.pickupEventId);
      p.phase='toPot';return;
    }
    if(p.phase==='toPot'){
      if(context.location!=='carried'||a.held!==p.ingredientId){
        abortAction(a,'料理材料不再由自己持有',{dropHeld:a.held===p.ingredientId});return;
      }
      if(!moveToInteraction(a,{kind:'object',id:p.potId},'將食材放入鍋具','receive'))return;
      if(!containHeldObject(a,p.potId)){
        abortAction(a,'鍋具無法合法收納料理材料',{dropHeld:true});return;
      }
      p.inputEventId=addEvent(a.name+'將完整食材放入料理鍋。','normal',[p.pickupEventId].filter(Boolean),{
        actor:a.id,action:'cookMeal',phase:'loadPot',attemptStartedTick:p.started,ingredientId:p.ingredientId,
        potId:p.potId,stationId:p.stationId,unit:'g',inputMassGrams:context.inputMassGrams,
        entities:['object:'+p.ingredientId,'object:'+p.potId,'furniture:'+p.stationId]
      });
      recordMaterialCause(p.ingredientId,p.inputEventId);
      p.phase='toCookingContact';return;
    }
    if(p.phase==='toCookingContact'){
      if(context.location!=='loaded'||a.held){
        abortAction(a,'料理材料尚未合法放入鍋中',{dropHeld:false});return;
      }
      if(!moveToInteraction(a,{kind:'furniture',id:p.stationId},'返回瓦斯爐料理','default'))return;
      p.phase='cooking';p.progressTicks=0;return;
    }
    if(p.phase==='cooking'){
      if(context.location!=='loaded'||a.held){
        abortAction(a,'鍋內材料已被取走',{dropHeld:false});return;
      }
      if(!SP.isAtInteraction(state,a,{kind:'furniture',id:p.stationId},'default')){
        p.phase='toCookingContact';return;
      }
      p.progressTicks++;
      if(p.progressTicks<C.REQUIRED_TICKS)return;
      const result=C.complete(state,a,p,addEvent);
      if(!result.completed){
        abortAction(a,'料理完成時材料重驗失敗：'+result.reason,{dropHeld:false});return;
      }
      rememberOwnTransfer(a,p.ingredientId,p.potId,null);
      rememberOwnTransfer(a,result.mealId,null,p.potId);
      finishAction(a,{dropHeld:false});return;
    }
    abortAction(a,'未知料理階段',{dropHeld:a.held===p.ingredientId});
  }
  function recoverPostPickupPosture(a,p){
    if(p.postPickupRecovery!==true)return false;
    delete p.postPickupRecovery;
    if(a.kind!=='human'||!a.held||!['kneeling','prone'].includes(a.posture?.kind))return false;
    const node=SP.nodeForAgent?.(state,a);
    if(node?.surfaceId!=='floor'||!SP.floorNodeFitsMode?.(state,node,a,'walk'))return false;
    const L=locomotionRuntime();
    if(!L?.modeFromPosture||!L?.transitionTicks)throw new Error('Floor pickup recovery requires canonical Locomotion mode transition.');
    if(L.transitionTicks(L.modeFromPosture(a),'walk')!==1)throw new Error('Unexpected Floor pickup recovery transition timing.');
    if(!adoptLocomotionPosture(a,'walk'))return false;
    setLocomotionState(a,'walk','transition');
    return true;
  }
  function stepInspectContainer(a,p){
    const target=SP.objectContainerTarget(state,p.sourceId);
    if(!target||target.kind!==p.containerKind||target.entity.objectContainment!==true||a.offMap||a.held
      ||(target.kind==='object'&&(holderOf(target.id)||![null,a.id].includes(state.reservations['object:'+target.id]||null)
        ||!sameInspectionPlacement(p,inspectionPlacement(state,target))))){
      abortAction(a,'檢視目標或接觸條件失效',{dropHeld:false});return;
    }
    if(state.tick>p.deadline){recordInspectionFailure(a,p);abortAction(a,'前往檢視容器逾時',{dropHeld:false});return;}
    const before=SP.nodeForAgent(state,a),posture=a.posture?.kind,slotId=a.posture?.slotId,wait=p.wait;
    if(!moveToInteraction(a,{kind:target.kind,id:target.id},'前往檢視容器',target.kind==='object'?'pickup':'default')){
      if(a.action!==p){if(p.wait>=MAX_INTERACTION_WAIT)recordInspectionFailure(a,p);return;}
      // moveToInteraction clears wait whenever a goal exists, even if no step was taken.
      const stalled=a.locomotion?.phase==='idle'&&posture===a.posture?.kind&&slotId===a.posture?.slotId&&SP.nodeSame(state,before,SP.nodeForAgent(state,a));
      p.wait=stalled?wait+1:0;
      if(p.wait>=MAX_INTERACTION_WAIT){recordInspectionFailure(a,p);abortAction(a,'前往檢視容器持續沒有進展',{dropHeld:false});}
      return;
    }
    if(!inspectAndRemember(a,target.id)){recordInspectionFailure(a,p,true);abortAction(a,'無法合法檢視容器',{dropHeld:false});return;}
    finishAction(a,{dropHeld:false});
  }
  function stepAction(a){const p=a.action;if(!p)return;if(recoverPostPickupPosture(a,p))return;if(locomotionRuntime())clearLocomotionState(a);switch(p.kind){case'eat':stepEat(a,p);break;case'drinkWater':case'drinkAlcohol':stepDrink(a,p);break;case'rest':stepRest(a,p);break;case'sleep':stepSleep(a,p);break;case'talk':case'petAnimal':case'seekHuman':stepSocial(a,p);break;case'carryAgent':stepCarryAgent(a,p);break;case'restockContainer':stepRestock(a,p);break;case'cleanFloor':stepClean(a,p);break;case'groom':stepGroom(a,p);break;case'read':stepRead(a,p);break;case'cookMeal':stepCookMeal(a,p);break;case'putAwayObject':stepPutAwayObject(a,p);break;case'observeArea':stepObservation(a,p);break;case'inspectContainer':stepInspectContainer(a,p);break;case'transferContainedObjects':stepTransferContainedObjects(a,p);break;case'wander':stepWander(a,p);break;case'externalSupply':stepExternalSupply(a,p);break;default:finishAction(a);}}
  function needDrift(){for(const a of Object.values(state.agents)){const sleeping=isSleeping(a),metabolic=sleeping?.12:1,socialNeedGain=.75+T.value(a,'social')*.5;a.needs.hunger=clamp(a.needs.hunger+rand(...NEED_DRIFT_PER_TICK.hunger)*metabolic);a.needs.thirst=clamp(a.needs.thirst+rand(...NEED_DRIFT_PER_TICK.thirst)*metabolic);if(!sleeping){a.needs.fatigue=clamp(a.needs.fatigue+rand(...NEED_DRIFT_PER_TICK.fatigue));a.needs.sleepNeed=clamp(a.needs.sleepNeed+sleepProfile(a).sleepNeedGainPerTick);a.needs.social=clamp(a.needs.social+rand(...NEED_DRIFT_PER_TICK.social)*socialNeedGain);}else a.needs.social=clamp(a.needs.social+rand(...NEED_DRIFT_PER_TICK.social)*.12*socialNeedGain);if(a.kind==='cat')a.needs.groomingNeed=clamp(a.needs.groomingNeed+rand(...NEED_DRIFT_PER_TICK.groomingNeed)*metabolic);a.status.intoxication=clamp(a.status.intoxication-rand(...NEED_DRIFT_PER_TICK.intoxicationRecovery));}}
  function decayNoise(){state.noiseEvents=state.noiseEvents.map(n=>({...n,ttl:n.ttl-1})).filter(n=>n.ttl>0);}
  function dayRollover(){if(state.minute<1440)return;state.minute-=1440;state.day++;for(const a of Object.values(state.agents))a.metrics.exertionToday=0;for(const source of Object.values(state.offMapIngredientSources||{}))if(source.availableUnits<source.dailyRestockUnits)source.availableUnits=source.dailyRestockUnits;}
  function tick(){coreTickDepth++;try{state.tick++;state.minute+=TIME.MINUTES_PER_TICK;dayRollover();decayNoise();needDrift();const A=agentCarryRuntime();for(const a of shuffle(Object.values(state.agents))){if(A?.isCarried?.(state,a))continue;if(a.offMap&&a.action?.kind!=='externalSupply')continue;if(!a.action){if(A?.relationForCarrier?.(state,a))continue;const c=choose(a);if(c)startAction(a,c);continue;}stepAction(a);}return state;}finally{coreTickDepth--;}}

  function actionLabel(a){const extension=resolveActionLabel(a);if(extension)return extension;const p=a.action;if(!p)return'目前沒有進行中的行動';const motion=a.locomotion?.phase&&a.locomotion.phase!=='idle'?(a.locomotion.phase==='transition'?(a.locomotion.mode==='walk'?'・起身準備步行':`・切換為${locomotionRuntime()?.modeLabel?.(a.locomotion.mode)||a.locomotion.mode}姿勢`):`・${locomotionRuntime()?.modeLabel?.(a.locomotion.mode)||a.locomotion.mode}中`):'';const moveTarget=(p.spatialGoal?`・目標 (${p.spatialGoal.x},${p.spatialGoal.y})`:'')+motion;switch(p.kind){case'eat':{if(p.phase==='toMeal')return '吃東西・前往'+endpointName(p.foodSource)+moveTarget;if(p.phase==='eatingMeal')return '吃東西・'+endpointName(p.foodSource)+'・逐步進食中';if(p.phase==='toMealSeat')return '吃東西・前往可接觸餐點的座位'+moveTarget;if(p.phase==='sitMeal')return '吃東西・準備坐下用餐';const plate=p.container?endpointName(p.container):'餐盤';if(['toMealDish','takeMealDish'].includes(p.phase))return`吃東西・去拿盛餐餐盤${moveTarget}`;if(['toMealServe','serveMeal'].includes(p.phase))return`吃東西・將餐點盛入餐盤${moveTarget}`;if(p.phase==='toMealDining')return`吃東西・端著餐點前往用餐位置${moveTarget}`;if(p.phase==='placeMealDish')return`吃東西・尋找合法餐盤放置位置${moveTarget}`;if(p.phase==='toDish'||p.phase==='takeDish')return`吃東西・去拿${plate}${moveTarget}`;if(p.phase==='toFood'||p.phase==='serve')return`吃東西・用${plate}盛食物${moveTarget}`;if(p.phase==='chooseSeat')return`吃東西・端著${plate}找座位`;if(p.phase==='toSeat'||p.phase==='sit')return`吃東西・端著${plate}前往座位${moveTarget}`;if(p.phase==='standEat')return`吃東西・準備站著吃`;if(p.phase==='eatingPlate')return`吃東西・${plate}・進食中`;if(p.phase==='toDirectFood')return`吃東西・前往${p.foodSource?endpointName(p.foodSource):'食物'}${moveTarget}`;if(p.phase==='claimDirect'||p.phase==='eatingDirect')return`吃東西・${p.foodSource?endpointName(p.foodSource):'食物'}・進食中`;return`吃東西${moveTarget}`;}case'drinkWater':case'drinkAlcohol':return `${ZH[p.kind]}・${p.phase==='toVessel'?'去拿容器':p.phase==='toSource'?'前往來源':p.phase==='fill'?'裝取中':p.phase==='drink'?'飲用中':p.phase==='move'?'前往飲用來源':'準備中'}${p.container?`・${endpointName(p.container)}`:''}${moveTarget}`;case'rest':return p.phase==='resting'?`休息・${a.posture.kind==='sitting'?'坐著':a.posture.kind==='lying'?'躺／蜷著':'站著'}`:p.restTarget?`休息・前往${p.restTarget.kind==='slot'?targetLabel({kind:'slot',id:p.restTarget.id}):'休息位置'}`:'休息・尋找位置';case'sleep':return p.phase==='sleeping'?`睡眠・${p.sleepTarget?targetLabel({kind:'slot',id:p.sleepTarget.id}):'睡眠位置'}・熟睡中`:p.sleepTarget?`睡眠・前往${targetLabel({kind:'slot',id:p.sleepTarget.id})}${moveTarget}`:'睡眠・尋找位置';case'talk':return`找人聊天・${state.agents[p.targetAgent]?.name||''}${moveTarget}`;case'petAnimal':return`摸${state.agents[p.targetAgent]?.name||'動物'}${moveTarget}`;case'seekHuman':return`找人撒嬌${moveTarget}`;case'carryAgent':return p.phase==='recoveryBlocked'?`搬移${state.agents[p.targetAgent]?.name||'角色'}・安全放置受阻，持續抱持等待`:`搬移${state.agents[p.targetAgent]?.name||'角色'}・${p.recoveryMode?'安全 recovery・':''}${p.phase}${moveTarget}`;case'cleanFloor':return`清理地面${moveTarget}`;case'groom':return'舔毛清潔';case'wander':return`閒晃${moveTarget}`;case'restockContainer':return`補充資源・${endpointName(p.destinationId)}・${resourceName(p.resource)}・${p.carrierId?`${endpointName(p.carrierId)}・`:''}${p.phase}${moveTarget}`;case'observeArea':return p.phase==='approach'?'觀察周圍・前往'+state.furniture[p.sourceId]?.name+moveTarget:'觀察周圍・確認目前視野';case'inspectContainer':return'檢視容器・'+(state.furniture[p.sourceId]?.name||endpointName(p.sourceId))+moveTarget;case'externalSupply':return`${p.mode==='physicalIngredient'?'外出取得實體食材':'外出補給'}・${p.carrierId?endpointName(p.carrierId)+'・':''}${p.phase}${moveTarget}`;default:return ZH[p.kind]||p.kind;}}
  function phaseLabel(p){return p?.phase||'';}
  function getEntity(type,id){if(type==='agent')return state.agents[id];if(type==='object')return state.objects[id];if(type==='source')return state.sources[id];if(type==='furniture')return state.furniture[id];if(type==='room')return state.map.rooms[id];return null;}
  function causeTree(id,depth=0,seen=new Set()){if(!id||seen.has(id)||depth>8)return'';seen.add(id);const e=state.causes[id];if(!e)return'';const line=`${'  '.repeat(depth)}${e.time} ${e.text}`,kids=(e.causeIds||[]).map(c=>causeTree(c,depth+1,seen)).filter(Boolean);return [line,...kids].join('\n');}
  function supplyStatus(){const worker=activeSupplyActor();return {stock:foodStock(),trigger:state.supply.trigger,workerId:worker?.id||null,workerName:worker?.name||null,trips:state.supply.trips,totalProduced:state.supply.totalProduced};}
  function reset(seed=DEFAULT_SEED){eventSeq=0;const normalizedSeed=normalizeSeed(seed);state=resetStateSource.createState(normalizedSeed);addEvent(`${VERSION} 初始化：活動疲勞、睡眠需求、物種節律、睡眠中互動刺激、物流容器與 Interaction Geometry 使用單一 core state。`,'system',[],{seed:state.seed});return state;}

  window.SimEngine={VERSION,WORKSPACE_CLEARING_VERSION,OBSERVATION_ACQUISITION_VERSION,OBSERVATION_RETRY_TICKS,registerObservationPurpose,hasObservationPurpose:id=>observationPurposes.has(id),observationRetryAllowed,CONTAINER_INSPECTION_PURPOSE,containerInspectionRetryAllowed,RESOURCE_TYPES,ZH,DATA_ZH,PREVIEW_MODE:false,PREVIEW_FINGERPRINT:null,CARRY_RECOVERY_RETRY_TICKS,configureResetStateSource,currentResetStateSource,clamp,rand,getState:()=>state,takeContainedObject,containHeldObject,inspectContainedObjects,transferContainedObject,reset,tick,timeStr,addEvent,registerEventCreatedListener,listEventCreatedListeners,addNoise,resourceName,resourceIcon,contentSummary,endpointName,amountAt,capacityLeft,transferResource,resourceLoad,containerLoad,effectiveCarryLoad,movementExertion,actorCanTransfer,coordination,applyExertion,restRecoveryInfo,sleepRecoveryInfo,sleepProfile,SLEEP_DISTURBANCE_VERSION,evaluateSleepDisturbance,sleepBodyEligibility,assessSleepOpportunity,sleepOpportunityTargets,assessSleepAdmission,deferSleepEntry,circadianPatternName,circadianSleepBias,sleepPropensity,naturalWakeDrive,isSleeping,observeAgentContext,attentionStimulusData,performAttentionInteraction,interactionWakeChance,tryWakeFromInteraction,foodStock,supplyStatus,actionLabel,phaseLabel,getEntity,causeTree,tileEndpointId,positionRef,reservationOwner,holderOf,buildAction,physicalSupplyNeedsTooHigh,NEED_START_THRESHOLDS,PET_ANIMAL_SOCIAL_FLOOR,PET_ANIMAL_APPEAL_RECOVERY_TICKS,applyPetAnimalRelief,baseUtilityForAction,localCleanFloorOpportunity,speciesProfile,isAnimalAgent,canPetAnimal,nearestPettableAnimal,canSatisfyHunger,canDrinkResource,decisionContributorsForAction,registerDecisionOptionProvider,listDecisionOptionProviders,registerNeedDrivenIntentChainProvider,evaluateNeedDrivenIntentChain,needDrivenIntentCandidateScore,applyNeedDrivenIntentChains,NEED_CHAIN_LIMITS,setCandidateFeasibilityDiagnosticSink,candidateFeasibilityTracing,noteCandidateFeasibility,registerActionLabelResolver,listActionLabelResolvers,CORE_ADD_EVENT:addEvent,CORE_ACTION_LABEL:actionLabel};
})();