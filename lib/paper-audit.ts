import type {SuitePosition} from './paper-suite.ts';
import type {Snapshot} from './market-types.ts';
import {positionFeeAudit} from '../scripts/trading-fees.mjs';
export function positionAudit(p:SuitePosition){
 const fees=positionFeeAudit(p),pricePnl=p.execution?p.gross+(p.status==='OPEN'?p.legs.reduce((n,l)=>n+(l.side==='LONG'?1:-1)*(l.openQty??l.qty)*(l.lastPrice*l.lastFX-l.entry*l.entryFX),0):0):p.legs.reduce((n,l)=>n+(l.side==='LONG'?1:-1)*l.qty*(l.lastPrice*l.lastFX-l.entry*l.entryFX),0);
 const pending=p.legs.flatMap(l=>Object.values(l.settlements)).filter(s=>s.cash===null),cash=p.legs.flatMap(l=>Object.values(l.settlements)).reduce((n,s)=>n+(s.cash??0),0);
 const expectedNet=pricePnl-p.fees-fees.estimatedCloseFees+p.funding,recordedNet=p.status==='CLOSED'?p.gross-p.fees+p.funding:(p.execution?p.gross:0)+p.unrealized-p.fees+p.funding;
 const issues:string[]=[];if(!Number.isFinite(expectedNet)||Math.abs(expectedNet-recordedNet)>1e-6)issues.push('价格/费用与记录PnL不一致');if(Math.abs(cash-p.funding)>1e-6)issues.push('结算现金明细与累计资金费不一致');
 if(p.status==='OPEN'&&Math.abs(fees.openFees+(p.execution?.closeFees??0)-p.fees)>1e-6)issues.push('开仓费用明细与累计扣费不一致');
 return {pricePnl,fees,confirmedFunding:p.funding,pendingCount:pending.length,pendingBenchmark:pending.reduce((n,s)=>n+s.benchmark,0),expectedNet,recordedNet,issues};
}
// Holding cashflow uses actual fixed quantities, not a fresh 5000U entry scenario.
export function holdingFunding(p:SuitePosition,s:Snapshot|undefined,now:number){
 let hourly=0;const stamps:string[]=[];
 for(const l of p.legs){const m=s?.markets.find(m=>m.id===l.marketId),base=m?.fundingBase==='index'?m.index:m?.mark;
  if(!m||m.mapping!=='verified'||m.fundingKind!=='predicted'||m.funding==null||!Number.isFinite(m.funding)||!base||!Number.isFinite(base)||base<=0||!m.fundingHours||m.fundingHours<=0||!m.fundingObservedAt||m.fundingObservedAt>now+5000||now-m.fundingObservedAt>150000)return {hourly:null,apr:null,stamp:'',reason:'持仓费率、基准价或原生周期缺失/过期'};
  const receipt=(l.side==='SHORT'?1:-1)*m.funding>=0,fx=l.quote==='USDT'?1:s?.fx&&s.fx.sourceTime&&now-s.fx.sourceTime<=150000&&s.fx.sourceTime<=now+5000&&s.fx.bid>0&&s.fx.ask>=s.fx.bid?(receipt?s.fx.bid:s.fx.ask):null;
  if(fx===null)return {hourly:null,apr:null,stamp:'',reason:'持仓资金费换汇缺失/过期'};
  hourly+=(l.side==='SHORT'?1:-1)*l.qty*base*m.funding*fx/m.fundingHours;stamps.push(String(m.fundingObservedAt));
 }
 const capital=p.legs.reduce((n,l)=>n+l.notional,0);return {hourly,apr:capital>0?hourly*8760/capital:null,stamp:stamps.join(':'),reason:null};
}
