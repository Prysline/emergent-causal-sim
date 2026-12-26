(() => {
  const W=window.SimWorld,A=window.SimWorldAuthoring;
  if(!W?.registerInitialStateInitializer)throw new Error('systems/daily-life/tidying-state.js requires world.js initial-state pipeline.');
  if(!['world-authoring-v20','world-authoring-v21','world-authoring-v22','world-authoring-v23','world-authoring-v24','world-authoring-v25','world-authoring-v26','world-authoring-v27','world-authoring-v28','world-authoring-v29','world-authoring-v30','world-authoring-v31','world-authoring-v32','world-authoring-v33','world-authoring-v34','world-authoring-v35'].includes(A?.VERSION))throw new Error('Tidying requires World Authoring v20 through v32.');
  const VERSION='tidying-put-away-v4-wash-dishware';
  const PUT_AWAY_RETRY_TICKS=W.TIME.ticksFromReference(30);
  const clone=value=>JSON.parse(JSON.stringify(value));
  function project(st,{authoring}={}){
    A.assertValidAuthoring(authoring);
    st.objectStorageAssignments=clone(authoring.objectStorageAssignments||[]);
    for(const [id,agent] of Object.entries(st.agents||{})){
      agent.knownObjectStorageAssignmentIds=[...(authoring.residents?.[id]?.initial?.knownObjectStorageAssignmentIds||[])];
      agent.putAwayRetryAfter={};
      agent.misplacedNotices={};
    }
    return st;
  }
  function knownAssignments(st,a){
    if(!a||!st)return[];
    const index=new Map((st.objectStorageAssignments||[]).map(x=>[x.id,x]));
    return (a.knownObjectStorageAssignmentIds||[]).map(id=>{
      const found=index.get(id);
      if(!found)throw new Error('Unresolved private storage assignment ref: '+id);
      return found;
    });
  }
  // Agent-private memory of an own failed attempt, not a claim about the storage itself.
  function deferPutAway(st,a,assignmentId){(a.putAwayRetryAfter??={})[assignmentId]=st.tick+PUT_AWAY_RETRY_TICKS;}
  function putAwayDeferred(st,a,assignmentId){return st.tick<(a?.putAwayRetryAfter?.[assignmentId]??0);}
  function isInPlace(object,assignment){
    return assignment.mode==='support'?object.supportId===assignment.target.id:object.containedBy===assignment.target.id;
  }
  const placeKey=object=>[object.supportId||'floor',object.position?.x,object.position?.y,object.position?.z||0].join('|');
  // Agent-private: where this resident last saw the Object lying out of place, since when,
  // and whether they were the one who put it there. Never reads another resident's memory.
  function noteHandled(a,assignmentId,own){a.misplacedNotices[assignmentId]={own,key:null,sinceTick:null};}
  function noteSeen(st,a,assignment,object){
    if(isInPlace(object,assignment)&&!window.SimDishware.needsWash(object)){delete a.misplacedNotices[assignment.id];return;}
    const previous=a.misplacedNotices[assignment.id],key=placeKey(object);
    if(previous?.key===key)return;
    a.misplacedNotices[assignment.id]={own:previous?.own===true&&previous.key===null,key,sinceTick:st.tick};
  }
  function misplacedNotice(a,assignment,object){
    const notice=a?.misplacedNotices?.[assignment.id];
    return notice?.key&&notice.key===placeKey(object)?notice:null;
  }
  W.registerInitialStateInitializer('tidying.schema',project,1492);
  window.SimTidyingState=Object.freeze({VERSION,PUT_AWAY_RETRY_TICKS,knownAssignments,deferPutAway,putAwayDeferred,isInPlace,noteHandled,noteSeen,misplacedNotice});
})();
