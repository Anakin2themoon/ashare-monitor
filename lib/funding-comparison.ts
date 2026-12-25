import {DAY,covered,compareFunding} from '../scripts/funding-history/core.mjs';

import {DATA_POLICY} from '../scripts/data-policy.mjs';
import type {Market} from './market-types';

type Pair = {
  asset:string; days:number; start:number; end:number; long:string; short:string;
  monthlyCovered:boolean; selectionVerified:boolean; sampleApr:number; validationDifference:number;
};
export type Catalog = Record<string,{rankingAsOf?:number; pairsByDays?:Record<string,Pair[]>}>;
export type Series = {
  asset:string; venue:string; mapping:string; unitVerified:boolean;
  end?:number; updatedAt?:number;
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

// A delayed archive must leave visible gaps in the current period.
export function archiveEnd(now:number){
  return Math.floor(now/DAY)*DAY;
}
export function archivePair(catalog:Catalog,id:string,days:number,end:number,reverse=false){
  const p=catalog[id]?.pairsByDays?.[days]?.find(p=>p.end===end && eligible(p,id,days));
  if(!p)return;
  // Convert the archive's signed spread back to a predeclared venue order.
  // Never choose the direction from outcomes in the displayed period.
  const sign=p.long===venues[Number(reverse)]?1:-1;
  return {sampleApr:sign*p.sampleApr,validationDifference:sign*p.validationDifference};
}

// A spread needs settled records from both venues. Everything else can only be a blank row.
export function comparable(catalog:Record<string,unknown>|undefined,id:string){
  const entry=catalog?.[id] as Record<string,{count?:number}|undefined>|undefined;
  return venues.every(venue=>(entry?.[venue]?.count??0)>0);
}

export function liveRate(m:Market|undefined,now:number){
  if(!m||m.status!=='trading'||m.mapping!=='verified'||m.fundingKind!=='predicted'||
     m.funding==null||!Number.isFinite(m.funding)||Math.abs(m.funding)>1||
     !m.fundingHours||!Number.isFinite(m.fundingHours)||m.fundingHours<=0||
     !m.fundingObservedAt||!Number.isSafeInteger(m.fundingObservedAt)||m.fundingObservedAt>now||
     now-m.fundingObservedAt>DATA_POLICY.fundingTtlMs||!m.fundingNext||
     !Number.isSafeInteger(m.fundingNext)||m.fundingNext<=now||
     m.fundingNext-m.fundingObservedAt>m.fundingHours*3600000+10000)return null;
  return {rate:m.funding,hours:m.fundingHours,at:m.fundingObservedAt,next:m.fundingNext};
}

export function lastSettlement(series:Series|undefined,now:number){
  if(!series||series.mapping!=='verified'||!series.unitVerified||!series.updatedAt||
     series.updatedAt>now||!series.end||series.end>series.updatedAt)return null;
  const end=series.end;
  return series.events.filter(e=>e.at<end && e.at>0 && (e.kind??'Regular')==='Regular' &&
    Number.isFinite(e.rate)&&Math.abs(e.rate)<=1).sort((a,b)=>b.at-a.at)[0]??null;
}

export function comparisonSeries(series:Series[],asset:string,days:number,end:number,reverse=false){

  const [left,right]=venues.map(venue=>{
    const matches=series.filter(s=>s.venue===venue && s.asset===asset && s.mapping==='verified' && s.unitVerified===true);
    if(matches.length>1) throw Error('重复的平台记录');
    // An absent venue has no coverage, so its rates and all paired metrics stay null.
    return matches[0]??{asset,venue,coverage:[],events:[]};
  });
  const pair=compareFunding(reverse?right:left,reverse?left:right,{start:end-days*DAY,end,costU:null});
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
