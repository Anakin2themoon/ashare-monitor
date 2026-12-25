import {liveRate} from './funding-comparison.ts';
import {DATA_POLICY} from '../scripts/data-policy.mjs';
import type {Market,Settings,Snapshot} from './market-types';
import {calculatePairs,latestCrossBook,vwap,pairLevels,type LiquidityPolicy} from './spread-engine.ts';
import {tradingFee} from '../scripts/trading-fees.mjs';
import {marketCapacity,capacityLevels} from './market-capacity.ts';
export const FUNDING_CAPITAL=10000;
export const FUNDING_LEG_BUDGET=5000;
// Fixed capital, no compounding; costs cover one complete annual round trip.
export function annualFunding(hourly:number|null,capital:number|null,costs:number|null){
 const valid=capital!==null&&Number.isFinite(capital)&&capital>0&&hourly!==null&&Number.isFinite(hourly);
 const projected=valid?hourly*24*365:null;
 const annualIncome=projected!==null&&Number.isFinite(projected)?projected:null;
 const apr=valid&&annualIncome!==null?annualIncome/capital!:null;
 const costRate=valid&&costs!==null&&Number.isFinite(costs)?costs/capital!:null;
 const netApr=apr!==null&&costRate!==null?apr-costRate:null;
 return {annualIncome,apr,costRate,netApr,annualNet:annualIncome!==null&&costs!==null?annualIncome-costs:null};
}
export function calculateAnnualFundingPairs(snap:Snapshot,s:Settings,now=Date.now()){
 snap={...snap,markets:snap.markets.map(m=>latestCrossBook(m,now))};
 return calculateFundingPairs(snap,{...s,budget:FUNDING_LEG_BUDGET,holdHours:365*24},now).map(p=>{
  // Recheck sizes independently: equal U budgets need not imply equal share quantities.
  const sizingReasons=new Set(['不支持的数量步长','目标规模深度不足','小于最小下单量','市价单限额为0，IOC路径待核','超过单笔数量限制','小于最小名义金额','当前反向平仓深度不足']);
  const reasons=p.reasons.filter(r=>!sizingReasons.has(r)&&!r.startsWith('容量·'));
  const capacity={long:marketCapacity(p.long,snap,'LONG',FUNDING_LEG_BUDGET,now),short:marketCapacity(p.short,snap,'SHORT',FUNDING_LEG_BUDGET,now)};
  for(const [m,c]of [[p.long,capacity.long],[p.short,capacity.short]] as const)for(const r of c.reasons)reasons.push('容量·'+m.venue+'：'+r);
  const factor=(m:Market,receipt:boolean)=>m.quote==='USDT'?1:snap.fx?(receipt?snap.fx.bid:snap.fx.ask):null;
  const leg=(m:Market,isLong:boolean)=>{
   const entryLevels=capacityLevels(m,isLong),exitLevels=capacityLevels(m,!isLong);
   const entryFX=factor(m,!isLong),exitFX=factor(m,isLong),step=m.quantityStep;
   const top=entryLevels[0]?.price;
   let shares=top&&entryFX&&step?Math.floor((FUNDING_LEG_BUDGET/(top*entryFX)+1e-10)/step)*step:0;
   let entry=vwap(entryLevels,shares);
   if(entry&&entryFX&&step&&shares*entry*entryFX>FUNDING_LEG_BUDGET){shares=Math.floor((FUNDING_LEG_BUDGET/(entry*entryFX)+1e-10)/step)*step;entry=vwap(entryLevels,shares);}
   const exit=vwap(exitLevels,shares);
   if(!step||Math.abs(Math.log10(step)-Math.round(Math.log10(step)))>1e-8)reasons.push(m.venue+'数量步长待核');
   if(entry===null||shares<=0)reasons.push(m.venue+'5000U开仓深度不足');
   if(exit===null)reasons.push(m.venue+'当前反向平仓深度不足');
   if(shares<(m.minShares??0))reasons.push(m.venue+'小于最小下单量');
   if(m.maxShares===0||shares>(m.maxShares??Infinity))reasons.push(m.venue+'超过单笔数量限制');
   if(entry!==null&&entry*shares<(m.minNotional??0))reasons.push(m.venue+'小于最小名义金额');
   const amount=entry!==null&&entryFX?shares*entry*entryFX:null;
   const exitAmount=exit!==null&&exitFX?shares*exit*exitFX:null;
   const fee=tradingFee(m,s.feeBps/10000),feeRate=fee.rate,feeEstimated=fee.estimated;
   const openFee=amount!==null?amount*feeRate:null,closeFee=exitAmount!==null?exitAmount*feeRate:null;
   const fees=openFee!==null&&closeFee!==null?openFee+closeFee:null;
   const spread=amount!==null&&exitAmount!==null?(isLong?amount-exitAmount:exitAmount-amount):null;
   const sign=isLong?-1:1,rate=m.funding,base=m.fundingBase==='index'?m.index:m.mark,conversion=factor(m,(rate??0)*sign>=0);
   const hourly=liveRate(m,now)&&shares>0&&base&&rate!==null&&m.fundingHours&&m.fundingHours>0&&conversion?sign*shares*base*rate*conversion/m.fundingHours:null;
   return {shares,amount,exitAmount,entryPrice:entry,exitPrice:exit,entryFX,exitFX,feeRate,feeEstimated,feeNote:fee.note,feeEvidence:fee.evidence,openFee,closeFee,fees,spread,hourly};
  };
  const longLeg=leg(p.long,true),shortLeg=leg(p.short,false);
  const totalNotional=longLeg.amount!==null&&shortLeg.amount!==null?longLeg.amount+shortLeg.amount:null;
  const feeTotal=longLeg.fees!==null&&shortLeg.fees!==null?longLeg.fees+shortLeg.fees:null;
  const spreadTotal=longLeg.spread!==null&&shortLeg.spread!==null?longLeg.spread+shortLeg.spread:null;
  const quotedCost=feeTotal!==null&&spreadTotal!==null?feeTotal+spreadTotal:null;
  const reserveBase=totalNotional!==null?totalNotional/2:null;
  const residualReserve=reserveBase!==null?reserveBase*s.residualBps/10000:null;
  const exitReserve=reserveBase!==null?reserveBase*s.exitBps/10000:null;
  const bufferReserve=reserveBase!==null?reserveBase*s.bufferBps/10000:null;
  const reserveTotal=residualReserve!==null&&exitReserve!==null&&bufferReserve!==null?residualReserve+exitReserve+bufferReserve:null;
  const allCosts=quotedCost!==null&&reserveTotal!==null?quotedCost+reserveTotal:null;
  const hourly=longLeg.hourly!==null&&shortLeg.hourly!==null?longLeg.hourly+shortLeg.hourly:null;
  const maxLegU=capacity.long.maxU!==null&&capacity.short.maxU!==null?Math.min(capacity.long.maxU,capacity.short.maxU):null;
  return {...p,capacity,longLeg,shortLeg,maxLegU,totalCapacityU:maxLegU===null?null:2*maxLegU,totalNotional,feeTotal,spreadTotal,quotedCost,reserveBase,residualReserve,exitReserve,bufferReserve,reserveTotal,allCosts,hourly,capital:FUNDING_CAPITAL,shareExposure:longLeg.shares-shortLeg.shares,...annualFunding(hourly,FUNDING_CAPITAL,allCosts),reasons:[...new Set(reasons)]};
 }).sort((a,b)=>(a.reasons.length?1:0)-(b.reasons.length?1:0)||(b.netApr??-Infinity)-(a.netApr??-Infinity));
}
export function settlementCount(next:number|null|undefined,hours:number|null,holdHours:number,now:number):number|null{
 if(!next||!hours||hours<=0||!Number.isFinite(next)||next<=now||next-now>hours*3600000+60000)return null;
 const end=now+holdHours*3600000;return next>end?0:Math.floor((end-next)/(hours*3600000))+1;
}
export function calculateFundingPairs(snap:Snapshot,s:Settings,now=Date.now(),liquidity:LiquidityPolicy='legacy'){
 return calculatePairs(snap,s,now,liquidity).map(p=>{
  const reasons=[...p.reasons],notes:string[]=[];const long=p.buy,short=p.sell;
  for(const m of [long,short]){
   if(m.fundingKind!=='predicted')reasons.push(m.venue+'缺少下一期预估费率');
   if(!m.fundingObservedAt||now-m.fundingObservedAt>DATA_POLICY.fundingTtlMs||m.fundingObservedAt>now)reasons.push(m.venue+'费率采集过期/缺失');
   else if(!liveRate(m,now))reasons.push(m.venue+'费率或结算时间无效');
  }
  const fx=(m:Market,receipt:boolean)=>m.quote==='USDT'?1:snap.fx?(receipt?snap.fx.bid:snap.fx.ask):null;
  const basis=(m:Market)=>m.fundingBase==='index'?m.index:m.mark;
  const signedNotional=(m:Market,side:1|-1)=>{
   if(!liveRate(m,now))return null;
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
  const closeLong=vwap(pairLevels(long,false,liquidity),p.shares),closeShort=vwap(pairLevels(short,true,liquidity),p.shares);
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
