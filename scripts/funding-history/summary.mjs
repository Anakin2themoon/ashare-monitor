import {DAY,selectFixedDirection} from './core.mjs';
export function historyPairSummaries(series){
 const out=[];if(series.length<2)return out;
 const end=Math.max(...series.map(s=>s.end)),start=end-30*DAY;
 for(let i=0;i<series.length;i++)for(let j=i+1;j<series.length;j++){
  const p=selectFixedDirection(series[i],series[j],{start,end,costU:null});
  out.push({asset:p.asset,long:p.long,short:p.short,start,end,monthlyCovered:p.monthlyCovered,rateDifference:p.rateDifference,benchmarkU:p.benchmarkU,positiveDayRatio:p.positiveDayRatio,maxPositiveDayShare:p.maxPositiveDayShare,completeDays:p.completeDays,positiveWeeks:p.positiveWeeks,recentRate:p.recentRate,longestNegativeDays:p.longestNegativeDays,maxDrawdownRate:p.maxDrawdownRate,validationDifference:p.selection.validationDifference,selectionVerified:p.selection.verified,consistent:p.monthlyCovered&&p.completeDays>=21&&(p.positiveDayRatio??0)>=.7&&(p.maxPositiveDayShare??1)<=.5&&p.positiveWeeks>=3&&(p.recentRate??-1)>=0&&p.selection.verified&&p.selection.validationPositive});
 }
 return out;
}
