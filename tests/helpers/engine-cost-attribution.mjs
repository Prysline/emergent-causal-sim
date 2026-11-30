// Pure diagnostic policy: no browser/runtime dependency.
export function parseCallerTicks(args){
  if(args.length===0)return 10;
  if(args.length===1&&['--ticks=10','--ticks=100'].includes(args[0]))return Number(args[0].slice(8));
  throw new RangeError('Caller attribution accepts only --ticks=10 or --ticks=100');
}

export function rankCallerTicks(rows,calls={},limit=5){
  const rank=score=>rows.map(row=>({tick:row.after,value:score(row)}))
    .filter(row=>Number.isFinite(row.value)&&row.value>0)
    .sort((a,b)=>b.value-a.value||a.tick-b.tick).slice(0,limit);
  return {engine:rank(r=>r.engineMs),feasibility:rank(r=>calls[r.after]?.feasibility),passage:rank(r=>calls[r.after]?.passage)};
}

export function callerPeakTicks(...rankings){
  return [...new Set(rankings.flatMap(r=>Object.values(r).flatMap(list=>list.map(x=>x.tick))))].sort((a,b)=>a-b);
}

// Scopes are emitted in postorder. Propagate exclusive counts exactly once
// to each ancestor; do not sum nested inclusive time.
export function callerTickAttribution(scopes,tick){
  const rows=scopes.filter(x=>x.tick===tick),byId=new Map(rows.map(x=>[x.id,x]));
  const totals=new Map(rows.map(x=>[x.id,{feasibility:x.feasibility,passage:x.passage}]));
  for(const x of rows){
    if(x.parent===null)continue;
    const p=totals.get(x.parent),v=totals.get(x.id);
    if(!p)throw new Error('Missing diagnostic parent '+x.parent);
    p.feasibility+=v.feasibility;p.passage+=v.passage;
  }
  const describe=({edgeKeys,...x})=>({...x,subtreeQueries:totals.get(x.id),parents:(()=>{
    const out=[];let p=byId.get(x.parent);
    while(p){out.push({kind:p.kind,meta:p.meta});p=byId.get(p.parent);}
    return out;
  })()});
  const interesting=rows.filter(x=>x.kind!=='core');
  const top=interesting.slice().sort((a,b)=>b.inclusiveMs-a.inclusiveMs||a.id-b.id).slice(0,12).map(describe);
  const topByQueries=interesting.slice().sort((a,b)=>totals.get(b.id).feasibility-totals.get(a.id).feasibility||totals.get(b.id).passage-totals.get(a.id).passage||a.id-b.id).slice(0,12).map(describe);
  return {roots:rows.filter(x=>x.parent===null).map(describe),top,topByQueries};
}
