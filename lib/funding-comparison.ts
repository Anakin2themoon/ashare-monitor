import {DAY,covered,selectFixedDirection} from '../scripts/funding-history/core.mjs';

type Pair = {
  asset:string; days:number; start:number; end:number; long:string; short:string;
  monthlyCovered:boolean; selectionVerified:boolean; sampleApr:number; validationDifference:number;
};
export type Catalog = Record<string,{rankingAsOf?:number; pairsByDays?:Record<string,Pair[]>}>;
export type Series = {
  asset:string; venue:string; mapping:string; unitVerified:boolean;
  events:{at:number; rate:number; kind?:string}[];
  coverage:{start:number; end:number; verified:boolean}[];
};
const venues = ['Binance','trade.xyz'];
function eligible(pair:Pair,id:string,days:number){
  return pair.asset===id && pair.days===days && pair.start===pair.end-days*DAY &&
    pair.long!==pair.short && venues.includes(pair.long) && venues.includes(pair.short) &&
    pair.monthlyCovered && pair.selectionVerified && Number.isFinite(pair.sampleApr) &&
    Number.isFinite(pair.validationDifference);
}

// During a rolling archive refresh never mix rankings from different UTC days.
export function archiveEnd(catalog:Catalog,days:number,now:number){
  const today=Math.floor(now/DAY)*DAY;
  let latest=0, fallback=0;
  for(const [id,entry] of Object.entries(catalog)){
    const at=entry.rankingAsOf;
    if(at && at<=today && at%DAY===0) fallback=Math.max(fallback,at);
    for(const p of entry.pairsByDays?.[days]??[]){
      if(p.end<=today && p.end%DAY===0 && eligible(p,id,days)) latest=Math.max(latest,p.end);
    }
  }
  return latest||fallback||today;
}
export function archivePair(catalog:Catalog,id:string,days:number,end:number){
  return catalog[id]?.pairsByDays?.[days]?.find(p=>p.end===end && eligible(p,id,days));
}

export function comparisonSeries(series:Series[],asset:string,days:number,end:number){
  const [left,right]=venues.map(venue=>{
    const matches=series.filter(s=>s.venue===venue && s.asset===asset && s.mapping==='verified' && s.unitVerified===true);
    if(matches.length>1) throw Error('重复的平台记录');
    // An absent venue has no coverage, so its rates and all paired metrics stay null.
    return matches[0]??{asset,venue,coverage:[],events:[]};
  });
  const pair=selectFixedDirection(left,right,{start:end-days*DAY,end,costU:null});
  let binanceTotal:number|null=0, xyzTotal:number|null=0;
  const data=pair.daily.map((day:typeof pair.daily[number],i:number)=>{
    const leftLong=pair.long===left.venue;
    const binance=covered(left,day.start,day.end)?(leftLong?day.longRate:day.shortRate):null;
    const xyz=covered(right,day.start,day.end)?(leftLong?day.shortRate:day.longRate):null;
    binanceTotal=binance===null||binanceTotal===null?null:binanceTotal+binance;
    xyzTotal=xyz===null||xyzTotal===null?null:xyzTotal+xyz;
    const week=pair.daily.slice(Math.max(0,i-6),i+1);
    const mean=week.length===7 && week.every(d=>d.verified)?week.reduce((sum,d)=>sum+(d.difference??0),0)/7:null;
    return {at:day.at,binance,xyz,binanceTotal,xyzTotal,mean,difference:day.difference,
      gross:day.cumulative===null?null:day.cumulative*5000};
  });
  return {pair,data,apr:pair.rateDifference===null?null:pair.rateDifference/2*365/days};
}
