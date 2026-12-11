(() => {
  const W=window.SimWorld;if(!W)return;
  if(!W.registerInitialStateInitializer)throw new Error('systems/action/state.js requires world.js initial-state pipeline.');
  const VERSION='11.92.0-observation-acquisition';
  W.registerInitialStateInitializer('action.schema',(st)=>{
    for(const a of Object.values(st.agents||{}))a.observationFailures=[];
    return st;
  },100);
  W.ACTION_SCHEMA_VERSION=VERSION;
})();
