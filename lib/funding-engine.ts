import type {Market,Settings,Snapshot} from './market-types';
import {calculatePairs,vwap} from './spread-engine.ts';
// A comparable, unlevered capital denominator: both legs' entry notionals.
// Costs are one round trip per year, amortized daily for the APY scenario.
export function annualFunding(hourly:number|null,capital:number|null,costs:number|null){
 const valid=capital!==null&&Number.isFinite(capital)&&capital>0&&hourly!==null&&Number.isFinite(hourly);
 const annualIncome=valid?hourly*24*365:null;
 const apr=valid?annualIncome!/capital!:null;
 const costRate=valid&&costs!==null&&Number.isFinite(costs)?costs/capital!:null;
 const netApr=apr!==null&&costRate!==null?apr-costRate:null;
 const compound=(r:number|null)=>{if(r===null||r/365<=-1)return null;const v=Math.expm1(365*Math.log1p(r/365));return Number.isFinite(v)?v:null;};
 return {annualIncome,apr,costRate,netApr,apy:compound(apr),netApy:compound(netApr)};
}
export function calculateAnnualFundingPairs(snap:Snapshot,s:Settings,now=Date.now()){
 return calculateFundingPairs(snap,{...s,holdHours:365*24},now).map(p=>({...p,...annualFunding(p.hourly,p.totalNotional,p.allCosts)}))
 .sort((a,b)=>(a.reasons.length?1:0)-(b.reasons.length?1:0)||(b.netApy??-Infinity)-(a.netApy??-Infinity));
}
export function settlementCount(next:number|null|undefined,hours:number|null,holdHours:number,now:number):number|null{
 if(!next||!hours||hours<=0||!Number.isFinite(next)||next<=now||next-now>hours*3600000+60000)return null;
 const end=now+holdHours*3600000;return next>end?0:Math.floor((end-next)/(hours*3600000))+1;
}
export function calculateFundingPairs(snap:Snapshot,s:Settings,now=Date.now()){
 return calculatePairs(snap,s,now).map(p=>{
  const reasons=[...p.reasons],notes:string[]=[];const long=p.buy,short=p.sell;
  for(const m of [long,short]){
   if(m.fundingKind!=='predicted')reasons.push(m.venue+'缺少下一期预估费率');
   if(!m.fundingObservedAt||now-m.fundingObservedAt>90000||m.fundingObservedAt>now+5000)reasons.push(m.venue+'费率采集过期/缺失');
  }
  const fx=(m:Market,receipt:boolean)=>m.quote==='USDT'?1:snap.fx?(receipt?snap.fx.bid:snap.fx.ask):null;
  const basis=(m:Market)=>m.fundingBase==='index'?m.index:m.mark;
  const signedNotional=(m:Market,side:1|-1)=>{
   const value=basis(m),rate=m.funding,conversion=fx(m,(rate??0)*side>=0);
   return value&&rate!==null&&conversion?side*p.shares*value*rate*conversion:null;
  };
  const lp=signedNotional(long,-1),sp=signedNotional(short,1);
  if(!basis(long)||!basis(short))reasons.push('资金费名义金额基准缺失');
  const hourly=lp!==null&&sp!==null&&long.fundingHours&&short.fundingHours?lp/long.fundingHours+sp/short.fundingHours:null;
  const continuous=hourly===null?null:hourly*s.holdHours;
  const nl=settlementCount(long.fundingNext,long.fundingHours,s.holdHours,now),ns=settlementCount(short.fundingNext,short.fundingHours,s.holdHours,now);
  const scheduled=nl!==null&&ns!==null&&lp!==null&&sp!==null?lp*nl+sp*ns:null;
  if(scheduled===null)notes.push('结算时间不完整，仅连续费率情景');
  for(const m of [long,short])if(m.fundingNext&&m.fundingNext>now&&m.fundingNext-now<60000)reasons.push(m.venue+'距结算不足60秒，入场持仓资格不确定');
  const closeLong=vwap(long.bids,p.shares),closeShort=vwap(short.asks,p.shares);
  if(closeLong===null||closeShort===null)reasons.push('当前反向平仓深度不足');
  const bidFX=fx(long,true),askFX=fx(short,false);
  const spread=closeLong!==null&&closeShort!==null&&bidFX&&askFX&&p.buyPrice!==null&&p.sellPrice!==null?p.shares*(p.buyPrice-closeLong*bidFX+closeShort*askFX-p.sellPrice):null;
  const stress=p.costs.residual+p.costs.exit+p.costs.buffer;
  const costs=spread!==null&&p.fees!==null?spread+p.fees+stress:null;
  const net=costs!==null&&(scheduled??continuous)!==null?(scheduled??continuous)!-costs:null;
  const continuousNet=costs!==null&&continuous!==null?continuous-costs:null;
  const notional=p.buyPrice!==null&&p.sellPrice!==null?p.shares*(p.buyPrice+p.sellPrice):null;
  return {...p,long,short,hourly,continuous,scheduled,longPayments:nl,shortPayments:ns,spread,allCosts:costs,netFunding:net,continuousNet,breakEvenHours:hourly!==null&&hourly>0&&costs!==null?costs/hourly:null,totalNotional:notional,notes,reasons:[...new Set(reasons)]};
 }).sort((a,b)=>(a.reasons.length?1:0)-(b.reasons.length?1:0)||(b.netFunding??-Infinity)-(a.netFunding??-Infinity));
}
