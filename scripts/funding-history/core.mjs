import {MAX_HISTORY_DAYS} from './policy.mjs';
export const DAY=86400000;
const finite=n=>typeof n==='number'&&Number.isFinite(n);
export function normalizeEvents(events,start,end){
 if(!finite(start)||!finite(end)||end<=start)throw Error('Invalid window');
 const seen=new Map();
 for(const e of events){
  if(!finite(e.at)||!finite(e.rate)||e.at<=0)throw Error('Invalid settled funding event');
  if(e.at<start||e.at>=end)continue;
  const kind=e.kind??'Regular',key=e.at+':'+kind,old=seen.get(key);
  if(old&&old.rate!==e.rate)throw Error('Conflicting duplicate funding event');
  seen.set(key,{...e,kind});
 }
 return [...seen.values()].sort((a,b)=>a.at-b.at);
}
// Coverage is separate evidence from the fetching/schedule-validation layer.
// A non-empty history, zero rate, or latest timestamp never implies coverage.
export function covered(series,start,end){
 let cursor=start;
 const intervals=(series.coverage??[]).filter(x=>x.verified===true&&finite(x.start)&&finite(x.end)&&x.end>x.start).sort((a,b)=>a.start-b.start);
 for(const x of intervals){if(x.end<=cursor)continue;if(x.start>cursor)return false;cursor=Math.max(cursor,x.end);if(cursor>=end)return true;}
 return false;
}
const sum=events=>events.filter(e=>e.kind==='Regular').reduce((a,e)=>a+e.rate,0);
/** @param {any} long @param {any} short @param {{start:number,end:number,offsetMinutes?:number,costU?:number|null,criteria?:{positiveRatio?:number,maxDayShare?:number,maxNegativeDays?:number,maxDrawdownRate?:number}}} options */
export function compareFunding(long,short,{start,end,offsetMinutes=0,costU=null,criteria={}}){
 if(!finite(start)||!finite(end)||end-start<7*DAY||end-start>MAX_HISTORY_DAYS*DAY)throw Error('Comparison window must be 7 to 90 days');
 if(long.asset!==short.asset||long.venue===short.venue)throw Error('Must compare same security on distinct venues');
 if(!Number.isInteger(offsetMinutes)||Math.abs(offsetMinutes)>840)throw Error('Invalid timezone offset');
 if(costU!==null&&(!finite(costU)||costU<0))throw Error('Invalid cost');
 const positiveRatio=criteria.positiveRatio??.7,maxDayShare=criteria.maxDayShare??.5;
 if(!finite(positiveRatio)||positiveRatio<0||positiveRatio>1||!finite(maxDayShare)||maxDayShare<=0||maxDayShare>1)throw Error('Invalid research thresholds');
 if(criteria.maxNegativeDays!==undefined&&(!Number.isInteger(criteria.maxNegativeDays)||criteria.maxNegativeDays<0||criteria.maxNegativeDays>MAX_HISTORY_DAYS)||criteria.maxDrawdownRate!==undefined&&(!finite(criteria.maxDrawdownRate)||criteria.maxDrawdownRate<0))throw Error('Invalid risk thresholds');
 const l=normalizeEvents(long.events,start,end),s=normalizeEvents(short.events,start,end),shift=offsetMinutes*60000;
 const monthlyCovered=covered(long,start,end)&&covered(short,start,end);
 const daily=[];let observed=0,cumulative=0,broken=false;
 for(let day=Math.floor((start+shift)/DAY)*DAY-shift;day<end;day+=DAY){
  const a=Math.max(start,day),b=Math.min(end,day+DAY),le=l.filter(e=>e.at>=a&&e.at<b),se=s.filter(e=>e.at>=a&&e.at<b);
  const fullDay=a===day&&b===day+DAY,verified=covered(long,a,b)&&covered(short,a,b);
  const raw=sum(se)-sum(le);observed+=raw;
  if(!verified)broken=true;else cumulative+=raw;
  daily.push({at:day,start:a,end:b,fullDay,verified,longCount:le.length,shortCount:se.length,longRate:sum(le),shortRate:sum(se),difference:verified?raw:null,observedDifference:raw,cumulative:broken?null:cumulative,observedCumulative:observed});
 }
 const full=daily.filter(d=>d.fullDay&&d.verified),positive=full.filter(d=>d.difference>0).length;
 let streak=0,longestNegative=0,peak=0,balance=0,drawdown=0;
 for(const d of daily){if(!d.verified){streak=0;continue;}if(d.fullDay){streak=d.difference<0?streak+1:0;longestNegative=Math.max(longestNegative,streak);}balance+=d.difference;peak=Math.max(peak,balance);drawdown=Math.max(drawdown,peak-balance);}
 const rateDifference=monthlyCovered?sum(s)-sum(l):null;
 const benchmarkU=rateDifference===null?null:5000*rateDifference;
 const netBenchmarkU=benchmarkU===null||costU===null?null:benchmarkU-costU;
 const lastWeekCovered=covered(long,end-7*DAY,end)&&covered(short,end-7*DAY,end);
 const recentRate=lastWeekCovered?sum(s.filter(e=>e.at>=end-7*DAY))-sum(l.filter(e=>e.at>=end-7*DAY)):null;
 const reasons=[];
 if(!monthlyCovered)reasons.push('历史覆盖未核实或存在缺口');
 if(criteria.maxNegativeDays!==undefined&&longestNegative>criteria.maxNegativeDays)reasons.push('连续负费差日超过'+criteria.maxNegativeDays+'天');
 if(criteria.maxDrawdownRate!==undefined&&(!monthlyCovered||drawdown>criteria.maxDrawdownRate))reasons.push('费差日终回撤未核实或超过上限');
 const windowDays=(end-start)/DAY,minimumDays=Math.max(21,Math.ceil(windowDays*.7)),minimumPositiveWeeks=Math.max(3,Math.ceil(Math.floor(windowDays/7)*.7));
 if(full.length<minimumDays)reasons.push('完整共同观察日不足'+minimumDays+'天');
 if(!full.length||positive/full.length<positiveRatio)reasons.push('正费差日占比不足'+Math.round(positiveRatio*100)+'%');
 const positiveTotal=daily.reduce((v,d)=>v+Math.max(0,d.difference??0),0),maxPositiveDayShare=monthlyCovered&&positiveTotal>0?Math.max(...daily.map(d=>Math.max(0,d.difference??0)))/positiveTotal:null;
 if(maxPositiveDayShare===null||maxPositiveDayShare>maxDayShare)reasons.push('单日正费差贡献未知或超过'+Math.round(maxDayShare*100)+'%');
 const weeks=[];
 for(let a=start;a+7*DAY<=end;a+=7*DAY){const b=a+7*DAY,ok=covered(long,a,b)&&covered(short,a,b);weeks.push({start:a,end:b,difference:ok?sum(s.filter(e=>e.at>=a&&e.at<b))-sum(l.filter(e=>e.at>=a&&e.at<b)):null});}
 const positiveWeeks=weeks.filter(w=>w.difference!==null&&w.difference>0).length;
 if(positiveWeeks<minimumPositiveWeeks)reasons.push('正费差7日块不足'+minimumPositiveWeeks+'个');
 if(recentRate===null||recentRate<0)reasons.push('最近7天未覆盖或净差为负');
 if(costU===null)reasons.push('开平成本尚未核实');else if(netBenchmarkU===null||netBenchmarkU<=0)reasons.push('扣成本后基准收益非正');
 return {asset:long.asset,long:long.venue,short:short.venue,start,end,windowDays,minimumDays,minimumPositiveWeeks,daily,weeks,positiveWeeks,monthlyCovered,rateDifference,benchmarkU,netBenchmarkU,totalCapital:10000,basis:'固定每腿5000名义费率基准，非固定股数实际收益；未计历史币种兑换',completeDays:full.length,positiveDays:positive,positiveDayRatio:full.length?positive/full.length:null,maxPositiveDayShare,longestNegativeDays:longestNegative,maxDrawdownRate:monthlyCovered?drawdown:null,recentRate,reasons,eligible:!reasons.length};
}
export function historyRateWindows(long,short,end){
 return [7,14,30,60,90].map(days=>{const start=end-days*DAY,verified=covered(long,start,end)&&covered(short,start,end);return {days,verified,difference:verified?sum(normalizeEvents(short.events,start,end))-sum(normalizeEvents(long.events,start,end)):null};});
}
export function selectFixedDirection(left,right,options){
 const {start,end}=options;if(end-start<14*DAY)throw Error('Holdout selection requires at least 14 days');
 const split=end-7*DAY,ok=covered(left,start,split)&&covered(right,start,split);
 const first=series=>sum(normalizeEvents(series.events,start,split));
 const trainingDifference=ok?first(right)-first(left):null;
 // The final seven days never select or flip the direction. Unknown training
 // coverage leaves the caller's stable ordering and marks selection unknown.
 const reverse=trainingDifference!==null&&trainingDifference<0,long=reverse?right:left,short=reverse?left:right;
 const comparison=compareFunding(long,short,options),validation=compareFunding(long,short,{...options,start:split});
 return {...comparison,selection:{method:'前段选方向，末7天固定方向验证',split,trainingDifference:trainingDifference===null?null:Math.abs(trainingDifference),verified:ok,validationDifference:validation.rateDifference,validationBenchmarkU:validation.benchmarkU,validationPositive:validation.rateDifference!==null&&validation.rateDifference>0}};
}

// The dashboard never fits its displayed direction to returns in that window.
// Preserve the same order even if a storage read returns the two venues reversed.
export function presetDirection(left,right,options){
 const [long,short]=left.venue==='trade.xyz'&&right.venue==='Binance'?[right,left]:[left,right];
 const comparison=compareFunding(long,short,options);
 return {...comparison,selection:{
  method:'固定平台方向',split:options.end-7*DAY,verified:comparison.monthlyCovered,
  validationDifference:comparison.recentRate,
  validationPositive:comparison.recentRate!==null&&comparison.recentRate>0
 }};
}
