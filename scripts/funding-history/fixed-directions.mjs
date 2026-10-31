import {covered,normalizeEvents,DAY} from './core.mjs';
import {registeredHistoryIdentity} from './universe.mjs';
export function fixedPairIdentity(series,asset){
 const a=series.find(s=>s.asset===asset&&s.venue==='Binance'),b=series.find(s=>s.asset===asset&&s.venue==='trade.xyz');
 if(!a||!b||![a,b].every(s=>registeredHistoryIdentity(s)&&s.unitVerified===true&&s.mapping==='verified'))throw Error('Binance/trade.xyz历史双腿身份、映射或单位未核实');
 return [a,b];
}
export function fixedPairDirections(series,asset,costU=null){
 if(costU!==null&&(!Number.isFinite(costU)||costU<0))throw Error('Invalid direction cost');
 const [a,b]=fixedPairIdentity(series,asset),end=Math.max(a.end,b.end);
 if(!Number.isFinite(end)||end<=0)throw Error('Invalid archive cutoff');
 return [7,30].map(days=>{
  const start=end-days*DAY,complete=covered(a,start,end)&&covered(b,start,end);
  const total=s=>normalizeEvents(s.events,start,end).filter(e=>e.kind==='Regular').reduce((n,e)=>n+e.rate,0);
  const binanceRate=complete?total(a):null,xyzRate=complete?total(b):null;
  const difference=complete?xyzRate-binanceRate:null,bestDifference=difference===null?null:Math.abs(difference);
  const bestLong=difference===null||difference===0?null:difference>0?'Binance':'trade.xyz',bestShort=bestLong===null?null:bestLong==='Binance'?'trade.xyz':'Binance';
  const bestFundingU=bestDifference===null?null:5000*bestDifference;
  return {asset,days,start,end,complete,binanceRate,xyzRate,difference,bestDifference,bestLong,bestShort,bestFundingU,bestApr:bestDifference===null?null:bestDifference/2*365/days,costU,bestNetScenarioU:bestFundingU===null||costU===null?null:bestFundingU-costU,actualNetPnlU:null,selection:'整窗历史回看最优，非样本外预测',updatedAt:Math.max(a.updatedAt??0,b.updatedAt??0)};
 });
}
export function rankFixedPairDirections(matches,catalog,days,desc=true,positiveOnly=false){
 const all=matches.map(m=>({...m,result:catalog?.assets?.[m.asset]?.fixedPairWindows?.find(r=>r.days===days)}));
 const end=Math.max(0,...all.map(x=>x.result?.end??0));
 const rows=all.map(x=>({...x,current:x.result?.end===end&&x.result?.complete===true}));
 return {end,rows:rows.filter(x=>!positiveOnly||x.current&&(x.result.bestFundingU??0)>0).sort((a,b)=>{
  const x=a.current?a.result?.bestFundingU:null,y=b.current?b.result?.bestFundingU:null;
  return x==null?y==null?a.asset.localeCompare(b.asset):1:y==null?-1:(x-y)*(desc?-1:1)||a.asset.localeCompare(b.asset);
 })};
}
