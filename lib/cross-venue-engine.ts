import {tradingFee} from '../scripts/trading-fees.mjs';
import {pairLevels,type LiquidityPolicy} from './spread-engine.ts';
import {DATA_POLICY} from '../scripts/data-policy.mjs';
import type {Market,Settings,Snapshot} from './market-types';
import {calculateFundingPairs,settlementCount} from './funding-engine.ts';
import {vwap, marketMid} from './spread-engine.ts';

// Use one whole book per leg for both VWAP and capacity. A newer top of book
// cannot be spliced onto old depth. If it is too thin, report insufficient depth.
export function latestCrossBook(m:Market,now:number):Market {
 const b=m.researchBook;
 if(!b)return m;
 if(m.sourceTime&&m.sourceTime<=now&&m.sourceTime>b.sourceAt&&m.bids.length&&m.asks.length){
  return {...m,researchBook:undefined};
 }
 return {...m,bids:b.bids,asks:b.asks,sourceTime:b.sourceAt};
}

// Equal share exposure on both legs. These are conditional exit scenarios,
// not an assertion that an opening basis is an immediately realizable profit.
export function calculateCrossVenuePairs(snap:Snapshot,s:Settings,now=Date.now(),liquidity:LiquidityPolicy='legacy'){
 if(liquidity==='visible50'){
  snap={...snap,markets:snap.markets.map(m=>latestCrossBook(m,now))};
  s={...s,ttlSeconds:Math.min(s.ttlSeconds,DATA_POLICY.quoteTtlMs/1000)};
 }
 return calculateFundingPairs(snap,s,now,liquidity).filter(p=>p.buy.venue!==p.sell.venue).map(p=>{
  const reasons=[...p.reasons];
  if([p.buy,p.sell].some(m=>m.quote==='USDC')&&(snap.fx?.sourceTime??0)>now+5000)reasons.push('兑换行情时钟超前');
  const usesFx=[p.buy,p.sell].some(m=>m.quote==='USDC');
  if(usesFx&&snap.fx?.referenceOnly)reasons.push('参考汇率不可用于开仓');
  if([p.buy.sourceTime,p.sell.sourceTime,usesFx?snap.fx?.sourceTime:null].some(t=>t!=null&&t>now))reasons.push('报价源时间晚于测算时刻');
  const cex=p.buy.venue==='trade.xyz'?p.sell:p.buy;
  const dex=cex===p.buy?p.sell:p.buy;
  const freshMid=(m:Market)=>m.mapping==='verified'&&m.sourceTime!==null&&m.sourceTime<=now&&
    now-m.sourceTime<=Math.min(s.ttlSeconds*1000,DATA_POLICY.quoteTtlMs)?marketMid(m,snap,now):null;
  const cexMid=freshMid(cex),dexMid=freshMid(dex);
  const indicativeGap=cexMid!==null&&dexMid!==null&&dex.venue==='trade.xyz'?(cexMid/dexMid-1)*100:null;
  const skewMs=p.buy.sourceTime&&p.sell.sourceTime?Math.abs(p.buy.sourceTime-p.sell.sourceTime):null;
  const fx=(m:Market,receipt:boolean)=>m.quote==='USDT'?1:snap.fx?(receipt?snap.fx.bid:snap.fx.ask):null;
  const leg=(m:Market,isLong:boolean)=>{
   const entry=isLong?p.buyPrice:p.sellPrice,close=vwap(pairLevels(m,!isLong,liquidity),p.shares),conversion=fx(m,isLong);
   const exit=close!==null&&conversion!==null?close*conversion:null;
   const fee=tradingFee(m,s.feeBps/10000),feeRate=fee.rate;
   const openFee=entry!==null?p.shares*entry*feeRate:null,closeFee=exit!==null?p.shares*exit*feeRate:null;
   const base=m.fundingBase==='index'?m.index:m.mark,rate=m.funding,hours=m.fundingHours;
   const sign=isLong?-1:1,fundingFX=fx(m,sign*(rate??0)>=0);
   const perSettlement=base!==null&&base>0&&rate!==null&&Number.isFinite(rate)&&fundingFX!==null?sign*p.shares*base*rate*fundingFX:null;
   const hourly=perSettlement!==null&&hours!==null&&Number.isFinite(hours)&&hours>0?perSettlement/hours:null;
   const payments=settlementCount(m.fundingNext,hours,s.holdHours,now);
   const scheduled=perSettlement!==null&&payments!==null?perSettlement*payments:null;
   return {entry,exit,feeRate,feeEstimated:fee.estimated,openFee,closeFee,perSettlement,hourly,payments,scheduled};
  };
  const longLeg=leg(p.buy,true),shortLeg=leg(p.sell,false);
  if(longLeg.hourly===null||shortLeg.hourly===null)reasons.push('资金费计价基准或周期异常');
  if(longLeg.scheduled===null||shortLeg.scheduled===null)reasons.push('结算时间不完整，不能确认持仓期现金流');
  const funding=longLeg.scheduled!==null&&shortLeg.scheduled!==null?longLeg.scheduled+shortLeg.scheduled:null;
  const hourly=longLeg.hourly!==null&&shortLeg.hourly!==null?longLeg.hourly+shortLeg.hourly:null;
  const fees=[longLeg.openFee,longLeg.closeFee,shortLeg.openFee,shortLeg.closeFee].every(n=>n!==null)?longLeg.openFee!+longLeg.closeFee!+shortLeg.openFee!+shortLeg.closeFee!:null;
  const closingBasis=longLeg.exit!==null&&shortLeg.exit!==null?p.shares*(shortLeg.exit-longLeg.exit):null;
  const spread=p.gross!==null&&closingBasis!==null?closingBasis-p.gross:null;
  const base=p.totalNotional!==null?p.totalNotional/2:null;
  const reserves=p.costs.residual+p.costs.exit+p.costs.buffer;
  const carryCosts=spread!==null&&fees!==null?spread+fees+reserves:null;
  const convergenceCosts=fees!==null?fees+reserves:null;
  const net=p.gross!==null&&funding!==null&&convergenceCosts!==null?p.gross+funding-convergenceCosts:null;
  const carryNet=funding!==null&&carryCosts!==null?funding-carryCosts:null;
  // Haircut receipts separately; discounting net funding would understate payables.
  const stressFunding=longLeg.scheduled!==null&&shortLeg.scheduled!==null?[longLeg.scheduled,shortLeg.scheduled].reduce((a,v)=>a+(v>0?v*.5:v),0):null;
  const stressNet=p.gross!==null&&stressFunding!==null&&convergenceCosts!==null?p.gross+stressFunding-convergenceCosts:null;
  const stressCarryNet=stressFunding!==null&&carryCosts!==null?stressFunding-carryCosts:null;
  const maxClosingBasis=p.gross!==null&&funding!==null&&fees!==null?p.gross+funding-fees-p.costs.exit-p.costs.buffer:null;
  const maxClosingBps=maxClosingBasis!==null&&base!==null&&base>0?maxClosingBasis/base*10000:null;
  const carryBreakEvenHours=hourly!==null&&hourly>0&&carryCosts!==null?carryCosts/hourly:null;
  const netApr=hourly!==null&&carryCosts!==null&&p.totalNotional!==null&&p.totalNotional>0?(hourly*8760-carryCosts)/p.totalNotional:null;
  const neededFunding=carryCosts;
  const roundTrip=spread!==null&&fees!==null?-spread-fees:null;
  return {...p,skewMs,indicativeGap,cexMid,dexMid,roundTrip,fees,funding,net,hourly,longLeg,shortLeg,closingBasis,spread,carryCosts,carryNet,stressFunding,stressNet,stressCarryNet,maxClosingBasis,maxClosingBps,carryBreakEvenHours,netApr,neededFunding,reasons:[...new Set(reasons)]};
 }).sort((a,b)=>(a.reasons.length?1:0)-(b.reasons.length?1:0)||(b.net??-Infinity)-(a.net??-Infinity));
}
export type CrossVenuePair=ReturnType<typeof calculateCrossVenuePairs>[number];
