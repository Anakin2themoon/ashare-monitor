import type {Snapshot,Security} from './market-types.ts';
import {marketCapacity} from './market-capacity.ts';
import type {calculateAnnualFundingPairs} from './funding-engine.ts';
type Pair=ReturnType<typeof calculateAnnualFundingPairs>[number];
export function assessFundingCapacity(snapshot:Snapshot,pairs:Pair[],assets:Security[],now:number){
 return assets.filter(a=>snapshot.markets.some(m=>m.asset===a.id)).map(asset=>{
  const choices=pairs.filter(p=>p.asset===asset.id&&p.long.venue!==p.short.venue).map(p=>{
   const long=marketCapacity(p.long,snapshot,'LONG',5000,now,{limit:true}),short=marketCapacity(p.short,snapshot,'SHORT',5000,now,{limit:true});
   const known=[long.maxU,short.maxU].filter((n):n is number=>n!==null),maxLegU=known.length===2?Math.min(...known):null;
   const capacityPassed=long.eligible&&short.eligible,utilization=maxLegU!==null&&long.maxShares>0&&short.maxShares>0?Math.max(long.targetShares/long.maxShares,short.targetShares/short.maxShares):null;
   const status=capacityPassed?(utilization!==null&&utilization>=.8?'tight':'sufficient'):known.some(n=>n<5000)?'insufficient':maxLegU===null?'unknown':'quality';
   const labels={sufficient:'容量充足',tight:'容量临界',insufficient:'容量不足',unknown:'数据待核',quality:'盘口质量不达标'};
   const weak=long.maxU===null||short.maxU===null?null:long.maxU<=short.maxU?{side:'多腿',venue:p.long.venue,reason:long.bottleneck}:{side:'空腿',venue:p.short.venue,reason:short.bottleneck};
   const warnings=[...long.reasons.map(r=>'多 '+p.long.venue+'：'+r),...short.reasons.map(r=>'空 '+p.short.venue+'：'+r)];
   for(const [m,c]of [[p.long,long],[p.short,short]] as const)if(c.levels.bid===1||c.levels.ask===1)warnings.push(m.venue+'仅一档可见深度，不能外推完整订单簿');
   if(known.length===1)warnings.push('仅一腿容量可核；组合总容量未知');
   return {pair:p,long,short,maxLegU,totalNominalUpperU:maxLegU===null?null:maxLegU*2,knownUpperBoundU:known.length?Math.min(...known):null,utilization,status,label:labels[status],weak,warnings:[...new Set(warnings)],capacityPassed,executionPassed:capacityPassed&&p.reasons.length===0&&p.netApr!==null&&p.netApr>0};
  });
  const rank=(s:string)=>s==='sufficient'||s==='tight'?0:s==='quality'?1:s==='insufficient'?2:3;
  choices.sort((a,b)=>rank(a.status)-rank(b.status)||(b.maxLegU??-1)-(a.maxLegU??-1)||a.warnings.length-b.warnings.length||a.pair.id.localeCompare(b.pair.id));
  return {asset,choices,best:choices[0]??null,pairCount:choices.length,capacityPassCount:choices.filter(p=>p.capacityPassed).length,executionPassCount:choices.filter(p=>p.executionPassed).length};
 });
}
