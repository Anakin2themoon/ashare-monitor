import {rankHistoricalPairs} from './summary.mjs';
import {compareFunding,DAY} from './core.mjs';
export function historicalPaperCandidates(catalog,now){
 const map=new Map(),venues=new Set(['Binance','Gate','Bitget','trade.xyz','Lighter']);
 for(const days of [30,90]){
  const rows=Object.entries(catalog?.assets??{}).flatMap(([asset,value])=>(value.pairsByDays?.[String(days)]??(days===30?value.pairs:[])??[]).filter(p=>p.asset===asset&&/^[A-Z0-9._-]{1,40}$/.test(asset)&&venues.has(p.long)&&venues.has(p.short)&&p.long!==p.short&&Number.isFinite(p.end)&&p.end<=now&&now-p.end<=6*3600000));
  for(const [i,p]of rankHistoricalPairs(rows,days,10).entries()){
   const key=[p.asset,p.long,p.short].join('|'),old=map.get(key)??{asset:p.asset,long:p.long,short:p.short,sources:[],asOf:p.end};old.sources.push({days,rank:i+1,asOf:p.end});old.asOf=Math.min(old.asOf,p.end);map.set(key,old);
  }
 }
 return [...map.values()];
}
export function replayFundingThirtyDays(series,candidate){
 const end=candidate.asOf,start=end-30*DAY,long=series.find(s=>s.asset===candidate.asset&&s.venue===candidate.long),short=series.find(s=>s.asset===candidate.asset&&s.venue===candidate.short);
 if(!long||!short||!long.unitVerified||!short.unitVerified||long.mapping!=='verified'||short.mapping!=='verified')throw Error('历史双腿身份、映射或费率单位未核实');
 const p=compareFunding(long,short,{start,end,offsetMinutes:480,costU:null});
 return {asset:candidate.asset,long:candidate.long,short:candidate.short,start,end,capital:10000,legNotional:5000,covered:p.monthlyCovered,rateDifference:p.rateDifference,fundingBenchmarkU:p.benchmarkU,simpleReturn:p.rateDifference===null?null:p.rateDifference/2,daily:p.daily.map(d=>({...d,benchmarkU:d.difference===null?null:5000*d.difference,cumulativeBenchmarkU:d.cumulative===null?null:5000*d.cumulative})),feesU:null,pricePnlU:null,netPnlU:null,executionVerified:false,selectionBias:true,selectionAsOf:candidate.asOf};
}
