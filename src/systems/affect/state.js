(() => {
  const W=window.SimWorld;if(!W)return;
  if(!W.registerInitialStateInitializer)throw new Error('systems/affect/state.js requires world.js initial-state pipeline.');
  const VERSION='11.35.0-affect-responder-bias';
  const DECAY=Object.freeze({valence:W.TIME.retentionPerTick(.90),activation:W.TIME.retentionPerTick(.82),frustration:W.TIME.retentionPerTick(.86)});
  const EPSILON=.005;
  const createNeutralAffect=(tick=0)=>({valence:0,activation:0,frustration:0,lastUpdatedTick:tick,lastDecayTick:tick,source:null});
  W.registerInitialStateInitializer('affect.schema',(st)=>{
    
    for(const a of Object.values(st.agents||{}))a.affect=createNeutralAffect(st.tick||0);
    return st;
  },800);
  Object.assign(W,{AFFECT_SCHEMA_VERSION:VERSION,AFFECT_DECAY:DECAY,AFFECT_EPSILON:EPSILON,createNeutralAffect});
})();
