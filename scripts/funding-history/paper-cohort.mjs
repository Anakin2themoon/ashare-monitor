import {rankHistoricalPairs} from './summary.mjs';
import {compareFunding,DAY} from './core.mjs';
// Use all verified comparisons, not only a retrospectively selected top ten.
export function prospectiveFundingEvidence(catalog,now){
 const result=new Map();
 for(const [asset,value]of Object.entries(catalog?.assets??{}))for(const p of value.pairsByDays?.['30']??value.pairs??[]){
  if(p.asset!==asset||!Number.isFinite(p.end)||p.end>now||now-p.end>36*3600000||p.long===p.short)continue;
  for(const reverse of [false,true]){
   const window=days=>{const w=p.comparisonWindows?.find(w=>w.days===days);return w?.verified&&Number.isFinite(w.difference)?w.difference*(reverse?-1:1):null;};
   const row={asset,long:reverse?p.short:p.long,short:reverse?p.long:p.short,asOf:p.end,days7:window(7),days30:window(30)};
   result.set([asset,row.long,row.short].join('|'),row);
  }
 }
 return [...result.values()];
}
export function historicalPaperCandidates(catalog,now){
 return rankedCandidates(catalog,now,6*3600000);
}
export function archivedReplayCandidates(catalog,now=Date.now()){
 let cutoff=0;
 for(const entry of Object.values(catalog?.assets??{}))for(const days of [30,90]){
  for(const p of entry.pairsByDays?.[String(days)]??(days===30?entry.pairs:[])??[]){
   if(Number.isFinite(p.end)&&p.end<=now)cutoff=Math.max(cutoff,p.end);
  }
 }
 return rankedCandidates(catalog,cutoff,0);
}
function rankedCandidates(catalog,now,maxAge){
 const map=new Map(),venues=new Set(['Binance','Gate','Bitget','trade.xyz','Lighter']);
 for(const days of [30,90]){
  const rows=Object.entries(catalog?.assets??{}).flatMap(([asset,value])=>(value.pairsByDays?.[String(days)]??(days===30?value.pairs:[])??[]).filter(p=>p.asset===asset&&/^[A-Z0-9._-]{1,40}$/.test(asset)&&venues.has(p.long)&&venues.has(p.short)&&p.long!==p.short&&Number.isFinite(p.end)&&p.end<=now&&now-p.end<=maxAge));
  for(const [i,p]of rankHistoricalPairs(rows,days,10).entries()){
   const key=[p.asset,p.long,p.short].join('|'),old=map.get(key)??{asset:p.asset,long:p.long,short:p.short,sources:[],asOf:p.end};old.sources.push({days,rank:i+1,asOf:p.end});old.asOf=Math.min(old.asOf,p.end);map.set(key,old);
  }
 }
 return [...map.values()];
}
export function replayFundingThirtyDays(series,candidate){
 const end=candidate.asOf,start=end-30*DAY,long=series.find(s=>s.asset===candidate.asset&&s.venue===candidate.long),short=series.find(s=>s.asset===candidate.asset&&s.venue===candidate.short);
 if(!long||!short||!long.unitVerified||!short.unitVerified||long.mapping!=='verified'||short.mapping!=='verified')throw Error('历史双腿身份、映射或费率单位未核实');
 const p=compareFunding(long,short,{start,end,offsetMinutes:0,costU:null});
 return {asset:candidate.asset,long:candidate.long,short:candidate.short,start,end,capital:10000,legNotional:5000,covered:p.monthlyCovered,rateDifference:p.rateDifference,fundingBenchmarkU:p.benchmarkU,simpleReturn:p.rateDifference===null?null:p.rateDifference/2,daily:p.daily.map(d=>({...d,benchmarkU:d.difference===null?null:5000*d.difference,cumulativeBenchmarkU:d.cumulative===null?null:5000*d.cumulative})),feesU:null,pricePnlU:null,netPnlU:null,executionVerified:false,selectionBias:true,selectionAsOf:candidate.asOf};
}
