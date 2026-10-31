import {DAY,selectFixedDirection,historyRateWindows} from './core.mjs';
/** @param {any[]} series @param {number} days @param {number|null} asOf */
export function historyPairSummaries(series,days=30,asOf=null){
 if(![30,60,90].includes(days))throw Error('Unsupported ranking period');
 const out=[];if(series.length<2)return out;
 const end=asOf??Math.floor(Math.max(...series.map(s=>s.end))/DAY)*DAY,start=end-days*DAY;
 for(let i=0;i<series.length;i++)for(let j=i+1;j<series.length;j++){
  const p=selectFixedDirection(series[i],series[j],{start,end,costU:null});
  const long=series.find(s=>s.venue===p.long),short=series.find(s=>s.venue===p.short),otherDays=days===30?90:30,other=historyRateWindows(long,short,end).find(w=>w.days===otherDays);
  out.push({asset:p.asset,long:p.long,short:p.short,days,start,end,monthlyCovered:p.monthlyCovered,rateDifference:p.rateDifference,sampleApr:p.rateDifference===null?null:p.rateDifference/2*365/days,benchmarkU:p.benchmarkU,positiveDayRatio:p.positiveDayRatio,maxPositiveDayShare:p.maxPositiveDayShare,completeDays:p.completeDays,minimumDays:p.minimumDays,positiveWeeks:p.positiveWeeks,minimumPositiveWeeks:p.minimumPositiveWeeks,recentRate:p.recentRate,longestNegativeDays:p.longestNegativeDays,maxDrawdownRate:p.maxDrawdownRate,validationDifference:p.selection.validationDifference,selectionVerified:p.selection.verified,otherDays,otherDifference:other?.difference??null,comparisonWindows:historyRateWindows(long,short,end),reasons:p.reasons.filter(r=>r!=='开平成本尚未核实'),consistent:p.monthlyCovered&&p.rateDifference!==null&&p.rateDifference>0&&p.reasons.every(r=>r==='开平成本尚未核实')&&p.selection.verified&&p.selection.validationPositive});
 }
 return out;
}
export function rankHistoricalPairs(pairs,days,limit=10){
 return pairs.filter(p=>(p.days??30)===days&&p.monthlyCovered&&p.selectionVerified&&Number.isFinite(p.rateDifference)&&p.rateDifference>0).toSorted((a,b)=>Number(b.consistent)-Number(a.consistent)||(b.sampleApr??b.rateDifference/2*365/days)-(a.sampleApr??a.rateDifference/2*365/days)||(b.positiveDayRatio??0)-(a.positiveDayRatio??0)||(a.maxDrawdownRate??Infinity)-(b.maxDrawdownRate??Infinity)||(a.asset+a.long+a.short).localeCompare(b.asset+b.long+b.short)).slice(0,limit);
}
