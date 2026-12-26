(() => {
  const W=window.SimWorld,F=window.SimFood,T=window.SimCharacterTraits;
  if(!W||!F?.isServingPlate||!T?.value)throw new Error('systems/daily-life/dishware.js requires World, Food and Character Traits.');
  const VERSION='dishware-v1-needs-wash';
  // Physical handling time at the water source, in ticks.
  const WASH_TICKS=Object.freeze({drinkVessel:2,servingPlate:4});
  // From this cleanliness a resident washes a used plate before eating from it, unless this hungry.
  const WASH_FIRST_CLEANLINESS=.4,WASH_FIRST_MAX_HUNGER=80;
  const isDrinkVessel=object=>!!object?.roles?.includes('drinkVessel');
  const isDishware=object=>isDrinkVessel(object)||F.isServingPlate(object);
  // Sparse Object truth: present only between use and washing.
  function markUsed(object){if(isDishware(object))object.needsWash=true;}
  const needsWash=object=>object?.needsWash===true;
  const washTicks=object=>isDrinkVessel(object)?WASH_TICKS.drinkVessel:WASH_TICKS.servingPlate;
  function washSource(st,agent){
    const SP=window.SimSpatial;let best=null;
    for(const source of Object.values(st.sources||{})){
      if(source.resource!=='water'||!(source.infinite||source.amount>0))continue;
      const traversalCost=SP.bestInteractionPositionResult(st,agent,{kind:'source',id:source.id},'fill')?.traversalCost;
      if(Number.isFinite(traversalCost)&&(!best||traversalCost<best.traversalCost||traversalCost===best.traversalCost&&source.id<best.id))best={id:source.id,traversalCost};
    }
    return best;
  }
  const tooHungryToWash=agent=>(agent.needs?.hunger||0)>=WASH_FIRST_MAX_HUNGER;
  function washesBeforeEating(agent,plate){return needsWash(plate)&&!tooHungryToWash(agent)&&T.value(agent,'cleanliness')>=WASH_FIRST_CLEANLINESS;}
  window.SimDishware=Object.freeze({VERSION,WASH_TICKS,WASH_FIRST_CLEANLINESS,WASH_FIRST_MAX_HUNGER,isDishware,markUsed,needsWash,washTicks,washSource,tooHungryToWash,washesBeforeEating});
})();
