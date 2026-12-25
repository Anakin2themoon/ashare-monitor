import {fundingDepth} from './funding-depth.ts';
import {DATA_POLICY} from '../scripts/data-policy.mjs';
import {dayStatus} from '../public/market-calendars.mjs';
import type { Market, Settings, Snapshot } from './market-types';
import {tradingFee} from '../scripts/trading-fees.mjs';
import {marketCapacity,capacityLevels} from './market-capacity.ts';
export type Pair = { id: string; asset: string; buy: Market; sell: Market; shares: number; buyPrice: number | null; sellPrice: number | null; gapPct: number | null; gross: number | null; fees: number | null; funding: number | null; net: number | null; reasons: string[]; capacity:{buy:ReturnType<typeof marketCapacity>;sell:ReturnType<typeof marketCapacity>}; costs: { residual: number; exit: number; buffer: number }; };
const finitePositive = (x: number) => Number.isFinite(x) && x > 0;
export function vwap(levels: {price:number; shares:number}[], shares: number): number | null {
  if (!finitePositive(shares)) return null;
  let rest=shares, value=0;
  for (const level of levels) {
    if (!finitePositive(level.price) || !finitePositive(level.shares)) return null;
    const take=Math.min(rest,level.shares); value+=take*level.price;rest-=take;
    if(rest <= Math.max(1e-10,shares*1e-10)) return value/shares;
  }
  return null;
}
export function ageSeconds(ts: number | null, now=Date.now()) { return ts === null ? Infinity : Math.max(0,(now-ts)/1000); }
export function chinaSession(now=Date.now()): string {
  const d=new Date(now+8*3600_000), m=d.getUTCHours()*60+d.getUTCMinutes();
  const status=dayStatus('CN',d.toISOString().slice(0,10));
  if(status==='weekend')return '周末参考';
  if(status==='holiday')return 'A股节假日休市';
  const note=status==='unknown'?' · 假日待核':'';
  if(m>=570&&m<690||m>=780&&m<897)return '交易时段'+note;
  if(m>=690&&m<780)return '午间休市';
  if(m>=897&&m<900)return '收盘集合竞价';
  return 'A股休市';
}
function conversion(m: Market, snap: Snapshot, now: number, ttl: number, side:'buy'|'sell'): number | null {
  if(m.quote==='USDT')return 1;
  if(!snap.fx||!snap.fx.sourceTime||snap.fx.sourceTime>now+5000||ageSeconds(snap.fx.sourceTime,now)>ttl||!finitePositive(snap.fx.bid)||!finitePositive(snap.fx.ask)||snap.fx.bid>snap.fx.ask)return null;
  return side==='buy'?snap.fx.ask:snap.fx.bid;
}
export function marketMid(m: Market, snap: Snapshot, now=Date.now()): number | null {
  if(!m.bids[0]||!m.asks[0]||m.status!=='trading'||!finitePositive(m.bids[0].price)||!finitePositive(m.asks[0].price)||m.bids[0].price>=m.asks[0].price||!m.sourceTime||m.sourceTime>now+5000)return null;
  const buy=conversion(m,snap,now,DATA_POLICY.fxTtlMs/1000,'buy'),sell=conversion(m,snap,now,DATA_POLICY.fxTtlMs/1000,'sell');
  const fx=snap.fx;
  const observedMid=fx?.referenceOnly&&Number.isFinite(fx.receivedAt)&&fx.receivedAt>0&&fx.receivedAt<=now+5000
    &&now-fx.receivedAt<=DATA_POLICY.fxTtlMs&&finitePositive(fx.bid)&&finitePositive(fx.ask)&&fx.bid<=fx.ask
    ? (fx.bid+fx.ask)/2:null;
  const factor=buy!==null&&sell!==null?(buy+sell)/2:observedMid;
  return factor ? (m.bids[0].price+m.asks[0].price)/2*factor : null;
}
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
export type LiquidityPolicy='legacy'|'visible50';
export function pairLevels(m:Market,buy:boolean,policy:LiquidityPolicy='legacy'){return policy==='legacy'?capacityLevels(m,buy):(buy?m.asks:m.bids);}
export function calculatePairs(snap: Snapshot, s: Settings, now=Date.now(),liquidity:LiquidityPolicy='legacy'): Pair[] {
  const results:Pair[]=[];
  for(const asset of snap.assets){
    const markets=snap.markets.filter(m=>m.asset===asset.id);
    for(const buy of markets)for(const sell of markets){
      if(buy.id===sell.id)continue;
      const reasons:string[]=[];
      if(buy.status!=='trading'||sell.status!=='trading')reasons.push('市场不可开仓');
      if(buy.mapping!=='verified'||sell.mapping!=='verified')reasons.push('证券/迁移规则待核');
      if(ageSeconds(buy.sourceTime,now)>s.ttlSeconds||ageSeconds(sell.sourceTime,now)>s.ttlSeconds)reasons.push('盘口过期或缺少源时间');
      if((buy.sourceTime??0)>now+5000||(sell.sourceTime??0)>now+5000)reasons.push('行情源时钟超前');
      if(buy.sourceTime&&sell.sourceTime&&Math.abs(buy.sourceTime-sell.sourceTime)>5000)reasons.push('两所报价相差超过5秒');
      const cb=conversion(buy,snap,now,s.ttlSeconds,'buy'),cs=conversion(sell,snap,now,s.ttlSeconds,'sell');
      if(cb===null||cs===null)reasons.push('USDC/USDT汇率不可用');
      if(!buy.quantityStep||!sell.quantityStep)reasons.push('数量步长待核');
      const p=buy.asks[0]?.price;
      if((buy.bids[0]&&buy.asks[0]&&buy.bids[0].price>=buy.asks[0].price)||(sell.bids[0]&&sell.asks[0]&&sell.bids[0].price>=sell.asks[0].price))reasons.push('盘口交叉或锁定');
      // Common share lattice: all supported quantities are powers of ten; reject other grids until explicitly supported.
      const steps=[buy.quantityStep,sell.quantityStep].filter((x):x is number=>!!x);
      const step=Math.max(...steps,liquidity==='legacy'?0.01:0.00000001);
      if(steps.some(x=>Math.abs(Math.log10(x)-Math.round(Math.log10(x)))>1e-8))reasons.push('不支持的数量步长');
      const otherAsk=sell.asks[0]?.price,otherFX=conversion(sell,snap,now,s.ttlSeconds,'buy');
      const reference=liquidity==='visible50'&&p&&cb&&otherAsk&&otherFX?Math.max(p*cb,otherAsk*otherFX):p&&cb?p*cb:null;
      let q=reference?Math.floor((s.budget/reference+1e-10)/step)*step:0;
      if(liquidity==='visible50'&&cb&&otherFX)for(let i=0;i<12;i++){const x=vwap(buy.asks,q),y=vwap(sell.asks,q);if(x===null||y===null)break;const highest=Math.max(x*cb,y*otherFX);if(q*highest<=s.budget+1e-9)break;const next=Math.floor((s.budget/highest+1e-10)/step)*step;if(next>=q)break;q=next;}
      let ap=vwap(pairLevels(buy,true,liquidity),q),bp=vwap(pairLevels(sell,false,liquidity),q);
      if(ap&&cb&&q*ap*cb>s.budget){q=Math.floor((s.budget/(ap*cb)+1e-10)/step)*step;ap=vwap(pairLevels(buy,true,liquidity),q);bp=vwap(pairLevels(sell,false,liquidity),q);}
      if(ap===null||bp===null||q<=0)reasons.push('目标规模深度不足');
      if(q<(buy.minShares??0)||q<(sell.minShares??0))reasons.push('小于最小下单量');
      if(buy.maxShares===0||sell.maxShares===0)reasons.push('市价单限额为0，IOC路径待核');
      else if(q>(buy.maxShares??Infinity)||q>(sell.maxShares??Infinity))reasons.push('超过单笔数量限制');
      if(ap!==null&&q*ap<(buy.minNotional??0)||bp!==null&&q*bp<(sell.minNotional??0))reasons.push('小于最小名义金额');
      const a=ap!==null&&cb!==null?ap*cb:null,b=bp!==null&&cs!==null?bp*cs:null;
      const gross=a!==null&&b!==null?(b-a)*q:null;
      const gapPct=a!==null&&b!==null?(b/a-1)*100:null;
      const notion=a!==null&&b!==null?(a+b)*q:null;
      const feeBuy=tradingFee(buy,s.feeBps/10000).rate,feeSell=tradingFee(sell,s.feeBps/10000).rate;
      const fees=a!==null&&b!==null?2*q*(a*feeBuy+b*feeSell):null;
      const knownFunding=buy.funding!==null&&sell.funding!==null&&!!buy.fundingHours&&!!sell.fundingHours;
      const funding=knownFunding&&a!==null&&b!==null?q*(-a*buy.funding!*s.holdHours/buy.fundingHours!+b*sell.funding!*s.holdHours/sell.fundingHours!):null;
      if(!knownFunding)reasons.push('资金费数据不完整');
      const base=notion!==null?notion/2:0;
      const costs={residual:base*s.residualBps/10000,exit:base*s.exitBps/10000,buffer:base*s.bufferBps/10000};
      const net=gross!==null&&fees!==null&&funding!==null?gross-fees+funding-costs.residual-costs.exit-costs.buffer:null;
      const capacity={buy:marketCapacity(buy,snap,'LONG',s.budget,now),sell:marketCapacity(sell,snap,'SHORT',q*(sell.bids[0]?.price??0)*(cs??0),now)};
      if(liquidity==='visible50')for(const [key,m] of [['buy',buy],['sell',sell]] as const){const d=fundingDepth(m,snap,now,s.budget);const errors=[...d.reasons,...(!d.buy.targetCovered||!d.sell.targetCovered?['0.5%范围内目标开仓或退出未核']:[])];capacity[key]={...capacity[key],maxU:d.buy.amountU!==null&&d.sell.amountU!==null?Math.min(d.buy.amountU,d.sell.amountU):null,bottleneck:'中间价±0.5%已观测深度（完整上限须另核覆盖）',eligible:errors.length===0,reasons:errors};}
      for(const [leg,c]of [[buy,capacity.buy],[sell,capacity.sell]] as const)for(const r of c.reasons)reasons.push('容量·'+leg.venue+'：'+r);
      results.push({id:buy.id+'>'+sell.id,asset:asset.id,buy,sell,shares:q,buyPrice:a,sellPrice:b,gapPct,gross,fees,funding,net,reasons:[...new Set(reasons)],capacity,costs});
    }
  }
  return results.sort((a,b)=>(a.reasons.length?1:0)-(b.reasons.length?1:0)||(b.net??-Infinity)-(a.net??-Infinity));
}
