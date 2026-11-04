import type {Market,Snapshot} from './market-types.ts';
import type {PaperSuite,SuiteFrame,SuiteLeg,SuitePosition} from './paper-suite.ts';
import {makerTradingFee} from '../scripts/trading-fees.mjs';
import {marketCapacity,capacityLevels} from './market-capacity.ts';
import {vwap} from './spread-engine.ts';

// Paper executor only. An exchange adapter and signed balances are deliberately not implied.
export const FUNDING_AUTO_POLICY={version:1,capital:10000,legBudget:5000,horizonHours:720,minNetApr:.05,minNetU:10,
 confirmations:3,minObservationMs:120000,ttlMs:150000,entryTtlMs:300000,hedgeTtlMs:120000,
 exitTtlMs:180000,unknownExitMs:300000,haircut:.5,reserveBps:40,cooldownMs:1800000};
export type FundingStage='MAKER_PENDING'|'HEDGING'|'HOLDING'|'EXIT_PENDING'|'EXCEPTION'|'CLOSED'|'CANCELLED';
export type FundingEvidence={asset:string;long:string;short:string;asOf:number;days7:number|null;days30:number|null};
export type FundingSample={at:number;longAt:number;shortAt:number;hourly:number;regime:string};
export type FundingPlan={key:string;asset:string;long:Market;short:Market;qty:number;step:number;prices:number[];fx:number[];
 notionals:number[];feeRates:number[];hourly:number|null;grossApr:number|null;netApr:number|null;netU:number|null;
 conservativeHourly:number|null;costU:number|null;feesU:number|null;spreadFxU:number|null;reserveU:number|null;
 breakEvenHours:number|null;history:FundingEvidence|null;confirmations:number;reasons:string[]};
export type FundingIntent={id:string;marketId:string;side:'LONG'|'SHORT';purpose:'OPEN'|'CLOSE';qty:number;filled:number;price:number;
 feeRate:number;createdAt:number;expiresAt:number;sourceAt:number;lastSourceAt:number;status:'WORKING'|'FILLED'|'CANCELLED'};
export type FundingFill={id:string;orderId:string;marketId:string;side:'LONG'|'SHORT';purpose:'OPEN'|'CLOSE';qty:number;price:number;fx:number;feeRate:number;feeU:number;at:number};
export type FundingRun={id:string;asset:string;key:string;stage:FundingStage;createdAt:number;updatedAt:number;endedAt?:number;
 long:Market;short:Market;step:number;targetQty:number;firstMarketId:string;plan:Omit<FundingPlan,'long'|'short'>;
 orders:FundingIntent[];fills:FundingFill[];reason?:string;unhedgedSince?:number;unknownSince?:number;
 negativeSamples:number;lastRateStamp?:string;lastLongRateAt?:number;lastShortRateAt?:number;residualQty:number;reconciled?:boolean};
export type FundingAutomation={version:1;runs:FundingRun[];samples:Record<string,FundingSample[]>;candidates:Omit<FundingPlan,'long'|'short'>[]};
export type FundingExecutionSummary={runId:string;stage:FundingStage;openFees:number;closeFees:number;realizedPrice:number;
 estimatedCloseFees:number;residualQty:number;fillCount:number;reason?:string;reconciled:boolean};
const good=(x:unknown):x is number=>typeof x==='number'&&Number.isFinite(x);
const pos=(x:unknown):x is number=>good(x)&&x>0;
const fresh=(x:unknown,now:number)=>pos(x)&&x<=now+5000&&now-x<=FUNDING_AUTO_POLICY.ttlMs;
const direction=(side:'LONG'|'SHORT')=>side==='LONG'?1:-1;
const other=(side:'LONG'|'SHORT')=>side==='LONG'?'SHORT' as const:'LONG' as const;
const active=(r:FundingRun)=>r.stage!=='CLOSED'&&r.stage!=='CANCELLED';
function conversion(m:Market,s:Snapshot|undefined,receipt:boolean,now:number){
 if(m.quote==='USDT')return 1;
 return s?.fx&&fresh(s.fx.sourceTime,now)&&pos(s.fx.bid)&&pos(s.fx.ask)&&s.fx.bid<=s.fx.ask?(receipt?s.fx.bid:s.fx.ask):null;
}
function nativeHourly(m:Market,now:number){
 const base=m.fundingBase==='index'?m.index:m.mark;
 return m.mapping==='verified'&&m.status==='trading'&&m.fundingKind==='predicted'&&good(m.funding)&&Math.abs(m.funding)<=1&&pos(m.fundingHours)&&fresh(m.fundingObservedAt,now)&&pos(base)?base*m.funding/m.fundingHours:null;
}
function bookValid(m:Market|undefined,now:number):m is Market{
 return !!m&&m.mapping==='verified'&&m.status==='trading'&&fresh(m.sourceTime,now)&&
 [m.bids,m.asks].every((rows,i)=>rows.length>0&&rows.every((l,j)=>pos(l.price)&&pos(l.shares)&&(j===0||(i===0?l.price<rows[j-1].price:l.price>rows[j-1].price))))&&m.bids[0].price<m.asks[0].price&&m.researchBook?.timeVerified!==false;
}
function stepValid(m:Market){return pos(m.quantityStep)&&Math.abs(Math.log10(m.quantityStep)-Math.round(Math.log10(m.quantityStep)))<1e-8;}
const floor=(qty:number,step:number)=>Math.floor((qty+1e-10)/step)*step;
const baseQty=(r:FundingRun,id:string,purpose:'OPEN'|'CLOSE')=>r.fills.filter(f=>f.marketId===id&&f.purpose===purpose).reduce((n,f)=>n+f.qty,0);
const remaining=(r:FundingRun,id:string)=>Math.max(0,baseQty(r,id,'OPEN')-baseQty(r,id,'CLOSE'));
const residual=(r:FundingRun)=>remaining(r,r.long.id)-remaining(r,r.short.id);
export function fundingReservations(s:PaperSuite){
 return (s.fundingAutomation?.runs??[]).filter(active).flatMap(r=>[r.long,r.short].map(m=>({
  marketId:m.id,qty:Math.max(0,r.targetQty-baseQty(r,m.id,'OPEN'))
 })));
}
function reserved(s:PaperSuite,id:string,excludeRun?:string){
 const positions=Object.values(s.books).flatMap(b=>b.positions.filter(p=>p.status==='OPEN'&&(!excludeRun||p.execution?.runId!==excludeRun)).flatMap(p=>p.legs));
 return positions.filter(l=>l.marketId===id).reduce((n,l)=>n+(l.openQty??l.qty),0)+
 (s.orders??[]).filter(o=>o.status==='WORKING'&&o.purpose==='OPEN').flatMap(o=>o.legs).filter(l=>l.marketId===id).reduce((n,l)=>n+l.qty,0);
}
function specifications(m:Market,qty:number,price:number){
 const max=m.limitMaxShares??m.maxShares;
 return stepValid(m)&&pos(m.priceTick)&&Math.abs(price/m.priceTick-Math.round(price/m.priceTick))<1e-5&&
 good(m.minShares)&&m.minShares>=0&&good(m.minNotional)&&m.minNotional>=0&&good(max)&&max>=qty&&
 qty>0&&qty>=m.minShares&&qty*price>=m.minNotional&&Math.abs(qty/m.quantityStep!-Math.round(qty/m.quantityStep!))<1e-6;
}
function plan(s:PaperSuite,snap:Snapshot,long:Market,short:Market,now:number,evidence:FundingEvidence[],samples:Record<string,FundingSample[]>):FundingPlan{
 const c=FUNDING_AUTO_POLICY,reasons:string[]=[],key=long.id+'>'+short.id,markets=[long,short];
 if(long.venue===short.venue||long.asset!==short.asset||long.id===short.id)reasons.push('需要相同标的、不同平台的已核实线性合约');
 if(!markets.every(m=>bookValid(m,now)))reasons.push('盘口、源时间、映射或交易状态未通过');
 if(Math.abs((long.sourceTime??0)-(short.sourceTime??0))>5000)reasons.push('两所盘口不同步（超过5秒）');
 const prices=[long.bids[0]?.price??0,short.asks[0]?.price??0],fxs=[conversion(long,snap,false,now)??0,conversion(short,snap,true,now)??0];
 const feeRates=markets.map(m=>makerTradingFee(m).rate),step=Math.max(long.quantityStep??0,short.quantityStep??0);
 const qty=markets.every(stepValid)&&prices.every(pos)&&fxs.every(pos)?floor(Math.min(...prices.map((p,i)=>c.legBudget/(p*fxs[i]*(1+2*feeRates[i]+c.reserveBps/10000)))),step):0;
 const notionals=prices.map((p,i)=>qty*p*fxs[i]);
 markets.forEach((m,i)=>{if(!specifications(m,qty,prices[i]))reasons.push(m.venue+'最小金额、数量步长、价格步长或限价上限未通过');
  const cap=marketCapacity(m,snap,i===0?'LONG':'SHORT',notionals[i],now,{limit:true,reservedShares:reserved(s,m.id)});
  reasons.push(...cap.reasons.map(r=>m.venue+'：'+r));if(qty>cap.maxShares+1e-9)reasons.push(m.venue+'可用容量不足');
  if(!fxs[i])reasons.push(m.venue+'换汇缺失/过期');
  if(!pos(m.fundingNext)||m.fundingNext-now<60000||!pos(m.fundingHours)||m.fundingNext-now>m.fundingHours*3600000+60000)reasons.push(m.venue+'下次结算时间待核或距结算不足60秒');
 });
 const rates=markets.map(m=>nativeHourly(m,now)),rateFX=markets.map((m,i)=>conversion(m,snap,(i===0?-1:1)*(m.funding??0)>=0,now));
 const hourly=rates.every(good)&&rateFX.every(pos)&&qty>0?qty*(-rates[0]!*rateFX[0]!+rates[1]!*rateFX[1]!):null;
 if(hourly===null)reasons.push('预估费率、原生周期或名义金额基准缺失/过期');
 const history=evidence.find(e=>e.asset===long.asset&&e.long===long.venue&&e.short===short.venue&&e.asOf<=now&&now-e.asOf<=36*3600000)??null;
 if(!history||!good(history.days7))reasons.push('缺少完整且新鲜的同方向7日费差证据');
 else if(history.days7<=0)reasons.push('同方向7日费差非正');
 if(history&&good(history.days30)&&history.days30<0)reasons.push('同方向30日费差为负');
 const regime=long.fundingHours+':'+short.fundingHours;
 let observed=(samples[key]??[]).filter(x=>x.regime===regime);
 const sourceValid=hourly!==null&&fresh(long.fundingObservedAt,now)&&fresh(short.fundingObservedAt,now)&&!reasons.some(r=>/盘口|不同步|基准缺失|换汇/.test(r));
 if(!sourceValid){observed=[];samples[key]=[];}
 else {
  const last=observed.at(-1);if(!last||now-last.at>=60000&&long.fundingObservedAt!>last.longAt&&short.fundingObservedAt!>last.shortAt){
   observed=[...observed,{at:now,longAt:long.fundingObservedAt!,shortAt:short.fundingObservedAt!,hourly:hourly!,regime}].filter(x=>now-x.at<=10*60000).slice(-c.confirmations);samples[key]=observed;
  }
 }
 observed=observed.filter(x=>now-x.at<=10*60000);const stable=observed.length>=c.confirmations&&observed.at(-1)!.at-observed[0].at>=c.minObservationMs&&observed.every(x=>x.hourly>0)&&Math.min(...observed.map(x=>x.hourly))>=Math.max(...observed.map(x=>x.hourly))*.5;
 if(!stable)reasons.push('费差稳定性确认 '+observed.length+'/'+c.confirmations+'（至少2分钟、双所独立更新、波动受限）');
 const conservativeHourly=hourly!==null?Math.min(hourly,...observed.map(x=>x.hourly))*c.haircut:null;
 const exits=markets.map((m,i)=>vwap(capacityLevels(m,i!==0),qty)),exitFX=markets.map((m,i)=>conversion(m,snap,i===0,now));
 const feesU=exits.every(pos)&&exitFX.every(pos)?markets.reduce((n,_,i)=>n+(notionals[i]+qty*exits[i]!*exitFX[i]!)*feeRates[i],0):null;
 const spreadFxU=exits.every(pos)&&exitFX.every(pos)?qty*(prices[0]*fxs[0]-exits[0]!*exitFX[0]!+exits[1]!*exitFX[1]!-prices[1]*fxs[1]):null;
 const reserveU=qty>0?(notionals[0]+notionals[1])/2*c.reserveBps/10000:null;
 const costU=feesU!==null&&spreadFxU!==null&&reserveU!==null?feesU+Math.max(0,spreadFxU)+reserveU:null;
 const netU=conservativeHourly!==null&&costU!==null?conservativeHourly*c.horizonHours-costU:null;
 const grossApr=hourly===null?null:hourly*8760/c.capital,netApr=netU===null?null:netU/c.capital*8760/c.horizonHours;
 if(netU===null||netU<c.minNetU||netApr===null||netApr<c.minNetApr)reasons.push('30日保守净收益未达到10U且净APR≥5%');
 if(notionals.reduce((a,b)=>a+b,0)+(costU??Infinity)>s.books.FUNDING.balance)reasons.push('虚拟余额不足以预留双边名义金额及完整进出成本');
 return {key,asset:long.asset,long,short,qty,step,prices,fx:fxs,notionals,feeRates,hourly,grossApr,netApr,netU,conservativeHourly,costU,feesU,spreadFxU,reserveU,breakEvenHours:conservativeHourly&&conservativeHourly>0&&costU!==null?costU/conservativeHourly:null,history,confirmations:stable?c.confirmations:observed.length,reasons:[...new Set(reasons)]};
}
const lean=({long,short,...p}:FundingPlan)=>p;
const identity=(m:Market):Market=>{const {bids,asks,researchBook,openInterest,...meta}=m;return {...meta,bids:[],asks:[]};};
export function evaluateFundingPlans(s:PaperSuite,snap:Snapshot,now:number,evidence:FundingEvidence[],samples:Record<string,FundingSample[]>){
 const out:FundingPlan[]=[];
 for(const long of snap.markets)for(const short of snap.markets)if(long.asset===short.asset&&long.venue!==short.venue&&long.id!==short.id)out.push(plan(s,snap,long,short,now,evidence,samples));
 return out.sort((a,b)=>Number(a.reasons.length>0)-Number(b.reasons.length>0)||(b.netApr??-Infinity)-(a.netApr??-Infinity)||a.key.localeCompare(b.key));
}
export function advanceFundingAutomation(s:PaperSuite,f:SuiteFrame){
 const now=f.now,c=FUNDING_AUTO_POLICY,b=s.books.FUNDING,state=s.fundingAutomation??={version:1,runs:[],samples:{},candidates:[]};
 const emit=(type:string,message:string)=>s.events.push({id:++s.sequence,at:now,book:'FUNDING',type,message});
 const cancel=(r:FundingRun)=>{for(const o of r.orders)if(o.status==='WORKING')o.status='CANCELLED';};
 const exception=(r:FundingRun,reason:string)=>{cancel(r);if(r.stage!=='EXCEPTION'||r.reason!==reason)emit('FUNDING_EXCEPTION',r.asset+'：'+reason+'；禁止加仓，仅尝试限价减仓');r.stage='EXCEPTION';r.reason=reason;r.updatedAt=now;};
 const snap=f.funding,market=(id:string)=>snap?.markets.find(m=>m.id===id);
 const runMarket=(r:FundingRun,id:string)=>{const m=market(id),original=id===r.long.id?r.long:r.short;return m&&m.asset===r.asset&&m.symbol===original.symbol&&m.venue===original.venue&&m.quote===original.quote?m:undefined;};
 function place(r:FundingRun,m:Market,side:'LONG'|'SHORT',qty:number,purpose:'OPEN'|'CLOSE'){
  const price=side==='LONG'?m.bids[0]?.price:m.asks[0]?.price;
  if(!bookValid(m,now)||!pos(price)||!specifications(m,qty,price)||!conversion(m,snap,side==='SHORT',now))return false;
  if(purpose==='OPEN'){
   const factor=conversion(m,snap,side==='SHORT',now)!,fee=makerTradingFee(m).rate;
   const cap=marketCapacity(m,snap!,side,qty*price*factor,now,{limit:true,reservedShares:reserved(s,m.id,r.id)});
   if(cap.reasons.length||cap.maxShares+1e-9<qty||qty*price*factor*(1+fee)>c.legBudget)return false;
  }else if(qty>remaining(r,m.id)+1e-9)return false;
  const fee=makerTradingFee(m);r.orders.push({id:'funding-limit-'+(++s.sequence),marketId:m.id,side,purpose,qty,filled:0,price,feeRate:fee.rate,createdAt:now,
   expiresAt:now+(purpose==='CLOSE'?c.exitTtlMs:r.fills.length?c.hedgeTtlMs:c.entryTtlMs),sourceAt:m.sourceTime!,lastSourceAt:m.sourceTime!,status:'WORKING'});
  emit('FUNDING_LIMIT',r.asset+' '+m.venue+' '+(side==='LONG'?'买':'卖')+' '+qty+' @ '+price+' · POST_ONLY'+(purpose==='CLOSE'?' · 只减仓':''));return true;
 }
 function fill(r:FundingRun,o:FundingIntent){
  const m=runMarket(r,o.marketId);if(!bookValid(m,now)||m.sourceTime!<=Math.max(o.createdAt,o.lastSourceAt))return;
  o.lastSourceAt=m.sourceTime!;
  const buy=o.side==='LONG',levels=(buy?m.asks:m.bids).filter(l=>buy?l.price<o.price:l.price>o.price);
  let qty=Math.min(o.qty-o.filled,floor(levels.reduce((n,l)=>n+l.shares*.25,0),m.quantityStep??r.step));
  if(o.purpose==='CLOSE')qty=Math.min(qty,remaining(r,o.marketId));
  if(qty<=1e-9)return;const factor=conversion(m,snap,!buy,now);if(!factor)return;
  // A passive order remains at its original price. Changed account rules never fabricate a fill.
  // Exchange order minima apply to the submitted order, not to each partial fill.
  if(!stepValid(m)||Math.abs(qty/m.quantityStep!-Math.round(qty/m.quantityStep!))>1e-6)return;
  if(o.purpose==='OPEN'&&(baseQty(r,m.id,'OPEN')+qty)*o.price*factor>c.legBudget){exception(r,'成交报价换汇后超出单平台5000U预算');return;}
  const feeU=qty*o.price*factor*o.feeRate;
  r.fills.push({id:'funding-fill-'+(++s.sequence),orderId:o.id,marketId:m.id,side:o.side,purpose:o.purpose,qty,price:o.price,fx:factor,feeRate:o.feeRate,feeU,at:now});
  o.filled+=qty;if(o.qty-o.filled<1e-9)o.status='FILLED';b.balance-=feeU;b.fees+=feeU;
  if(o.purpose==='CLOSE'){
   const opens=r.fills.filter(x=>x.marketId===m.id&&x.purpose==='OPEN'),total=opens.reduce((n,x)=>n+x.qty,0),entryU=opens.reduce((n,x)=>n+x.qty*x.price*x.fx,0)/total;
   b.balance+=direction(m.id===r.long.id?'LONG':'SHORT')*qty*(o.price*factor-entryU);
  }
  emit('FUNDING_FILL',r.asset+' '+m.venue+' 限价模拟成交 '+qty+'；按成交量核账');
 }
 function reduce(r:FundingRun){
  for(const original of [r.long,r.short]){const qty=remaining(r,original.id);if(qty<=1e-9)continue;
   const existing=r.orders.find(o=>o.status==='WORKING'&&o.purpose==='CLOSE'&&o.marketId===original.id);
   if(existing){if(now<existing.expiresAt)continue;existing.status='CANCELLED';}
   const m=runMarket(r,original.id);if(!m||!place(r,m,original.id===r.long.id?'SHORT':'LONG',qty,'CLOSE')){
    if(!r.reason?.includes('减仓规格/盘口待核'))r.reason=(r.reason??'')+' · 减仓规格/盘口待核';
   }
  }
 }
 for(const r of state.runs.filter(active)){
  r.updatedAt=now;const was=r.stage;
  // Resting orders can fill even after a signal disappears or an operator pauses.
  for(const o of r.orders.filter(o=>o.status==='WORKING')){if(o.status==='WORKING')fill(r,o);}
  r.residualQty=residual(r);
  project(r);b.equity=b.balance+b.positions.filter(p=>p.status==='OPEN').reduce((n,p)=>n+p.unrealized,0);
  const hasExposure=[r.long,r.short].some(m=>remaining(r,m.id)>1e-9);
  if(!hasExposure&&r.fills.length){cancel(r);r.stage='CLOSED';r.endedAt=now;r.reconciled=true;b.cooldown[r.asset]=now+c.cooldownMs;if(s.study)s.study.closed.FUNDING++;emit('FUNDING_CLOSED',r.asset+' 两边剩余数量为0，模拟账本已对账');}
  else if(r.stage==='MAKER_PENDING'){
   if(r.fills.length){
    cancel(r);r.targetQty=baseQty(r,r.firstMarketId,'OPEN');r.unhedgedSince=now;
    const m=runMarket(r,r.firstMarketId===r.long.id?r.short.id:r.long.id),side=m?.id===r.long.id?'LONG':'SHORT';
    if(!s.enabled||!b.enabled||b.halted)exception(r,'首边已成交时账户暂停/风控');
    else if(!m||!place(r,m,side,r.targetQty,'OPEN'))exception(r,'首边成交量无法按第二平台规格、余额或深度对冲');
    else {r.stage='HEDGING';emit('FUNDING_HEDGE',r.asset+' 首边实际成交 '+r.targetQty+'，仅挂等效数量对冲');}
   }else{
    const p=snap?plan(s,snap,runMarket(r,r.long.id)??r.long,runMarket(r,r.short.id)??r.short,now,f.fundingHistoryEvidence??[],state.samples):null;
    const invalid=!s.enabled||!b.enabled||b.halted||b.dayStart-b.equity>=200||!p||p.reasons.length>0||now-r.createdAt>=c.entryTtlMs;
    if(invalid){cancel(r);r.stage='CANCELLED';r.endedAt=now;r.reason='未成交入场单：信号/数据/账户门槛失效或到期';emit('FUNDING_CANCEL',r.asset+' '+r.reason);}
   }
  }else if(r.stage==='HEDGING'){
   if(Math.abs(r.residualQty)<1e-8&&remaining(r,r.long.id)>0){cancel(r);r.stage='HOLDING';delete r.unhedgedSince;delete r.reason;emit('FUNDING_HEDGED',r.asset+' 双边等量对冲完成');}
   else if(!s.enabled||!b.enabled||b.halted||now-(r.unhedgedSince??r.createdAt)>=c.hedgeTtlMs||!bookValid(runMarket(r,r.long.id),now)||!bookValid(runMarket(r,r.short.id),now))exception(r,'第二边未完成：暂停、盘口失效或对冲超过120秒');
  }
  if(r.stage==='HOLDING'){
   const ml=runMarket(r,r.long.id),ms=runMarket(r,r.short.id),a=ml?nativeHourly(ml,now):null,z=ms?nativeHourly(ms,now):null;
   const lf=ml?conversion(ml,snap,-(ml.funding??0)>=0,now):null,sf=ms?conversion(ms,snap,(ms.funding??0)>=0,now):null;
   const hourly=a!==null&&z!==null&&lf!==null&&sf!==null?-remaining(r,r.long.id)*a*lf+remaining(r,r.short.id)*z*sf:null;
   const stamp=String(ml?.fundingObservedAt)+':'+String(ms?.fundingObservedAt);
   if(hourly===null){r.unknownSince??=now;r.negativeSamples=0;}
   else {delete r.unknownSince;if(stamp!==r.lastRateStamp&&(!r.lastLongRateAt||ml!.fundingObservedAt!>r.lastLongRateAt)&&(!r.lastShortRateAt||ms!.fundingObservedAt!>r.lastShortRateAt)){
    const closeCost=[ml!,ms!].reduce((n,m,i)=>{const q=remaining(r,m.id),exit=vwap(capacityLevels(m,i===1),q),factor=conversion(m,snap,i===0,now);return exit&&factor?n+q*exit*factor*makerTradingFee(m).rate:Infinity;},0);
    r.negativeSamples=hourly*c.haircut*c.horizonHours-closeCost<=0?r.negativeSamples+1:0;r.lastRateStamp=stamp;r.lastLongRateAt=ml!.fundingObservedAt!;r.lastShortRateAt=ms!.fundingObservedAt!;
   }}
   const p=b.positions.find(p=>p.id===r.id),marked=p?p.gross+p.unrealized-p.fees+p.funding:0;
   const reason=!s.enabled||!b.enabled?'账户暂停退出':b.halted?'账户熔断退出':b.dayStart-b.equity>=200?'日亏损200U退出':marked< -200?'组合亏损达到2%':
    r.negativeSamples>=3?'未来30日净资金费连续3次不足覆盖退出费':r.unknownSince&&now-r.unknownSince>=c.unknownExitMs?'费率连续5分钟无法核实':now-r.createdAt>=365*86400000?'一年持有期结束':null;
   if(reason){cancel(r);r.stage='EXIT_PENDING';r.reason=reason;r.unhedgedSince=now;emit('FUNDING_EXIT',r.asset+' '+reason);}
  }
  if(r.stage==='EXIT_PENDING'||r.stage==='EXCEPTION'){
   if(r.stage==='EXIT_PENDING'&&Math.abs(r.residualQty)>1e-8&&now-(r.unhedgedSince??now)>=c.exitTtlMs)exception(r,'限价退出超时，仍有单边敞口');
   reduce(r);
  }
  project(r);
  if(was!==r.stage)r.updatedAt=now;
 }
 function project(r:FundingRun){
  if(!r.fills.length)return;
  let p=b.positions.find(p=>p.id===r.id);
  if(!p){p={id:r.id,asset:r.asset,openedAt:r.fills[0].at,status:'OPEN',policyVersion:10,legs:[],fees:0,gross:0,unrealized:0,stale:false,funding:0,benchmark:0,entryGap:null,entryApr:r.plan.netApr,currentApr:null,negativeSamples:0};b.positions.push(p);}
  let realized=0,floating=0,closeEstimate=0;p.stale=false;
  const legs:SuiteLeg[]=[];
  for(const original of [r.long,r.short]){
   const opens=r.fills.filter(x=>x.marketId===original.id&&x.purpose==='OPEN'),closes=r.fills.filter(x=>x.marketId===original.id&&x.purpose==='CLOSE');if(!opens.length)continue;
   const qty=opens.reduce((n,x)=>n+x.qty,0),entry=opens.reduce((n,x)=>n+x.qty*x.price,0)/qty,notional=opens.reduce((n,x)=>n+x.qty*x.price*x.fx,0),side=original.id===r.long.id?'LONG' as const:'SHORT' as const;
   const prior=p.legs.find(l=>l.marketId===original.id),left=remaining(r,original.id),m=runMarket(r,original.id),exit=m&&bookValid(m,now)?vwap(capacityLevels(m,side!=='LONG'),left):null,factor=m?conversion(m,snap,side==='LONG',now):null;
   const realizedLeg=closes.reduce((n,x)=>n+direction(side)*x.qty*(x.price*x.fx-notional/qty),0);realized+=realizedLeg;
   const lastPrice=left===0?closes.reduce((n,x)=>n+x.qty*x.price,0)/qty:exit&&factor?exit:prior?.lastPrice??entry;
   const lastFX=left===0?closes.reduce((n,x)=>n+x.qty*x.price*x.fx,0)/(qty*lastPrice):exit&&factor?factor:prior?.lastFX??notional/(qty*entry),last=lastPrice*lastFX;
   const rate=m?makerTradingFee(m).rate:opens[0].feeRate;
   if(left>0){if(!exit||!factor)p.stale=true;floating+=direction(side)*left*(last-notional/qty);closeEstimate+=left*last*rate;}
   const l:SuiteLeg={marketId:original.id,venue:original.venue,symbol:original.symbol,quote:original.quote,side,qty,openQty:left,entry,entryFX:notional/(qty*entry),notional,
    feeRate:opens.reduce((n,x)=>n+x.feeU,0)/notional,exitFeeRate:rate,feeNote:'POST_ONLY模拟成交；账户实际费率未连接',lastPrice,lastFX,lastAt:exit&&m?m.sourceTime!:prior?.lastAt??opens.at(-1)!.at,funding:prior?.funding??0,benchmark:prior?.benchmark??0,settlements:prior?.settlements??{}};
   for(const e of f.prints){
    if(e.kind!=='Regular'||!e.verified||e.asset!==r.asset||e.venue!==l.venue||e.symbol!==l.symbol||e.at<=p.openedAt||e.at>now||!good(e.rate)||Math.abs(e.rate)>1)continue;
    const atQty=Math.max(0,opens.filter(x=>x.at<e.at).reduce((n,x)=>n+x.qty,0)-closes.filter(x=>x.at<=e.at).reduce((n,x)=>n+x.qty,0));if(atQty<=1e-9)continue;
    const key=e.at+':Regular',benchmark=-direction(side)*atQty*(notional/qty)*e.rate;
    if(!l.settlements[key]){l.settlements[key]={benchmark,cash:null};l.benchmark+=benchmark;b.benchmark+=benchmark;}
    if(l.settlements[key].cash===null&&pos(e.markPrice)&&l.quote==='USDT'){
     const cash=-direction(side)*atQty*e.markPrice*e.rate;l.settlements[key].cash=cash;l.funding+=cash;b.funding+=cash;b.balance+=cash;emit('FUNDING_CASH',r.asset+' '+l.venue+' 核实结算 '+cash.toFixed(4)+' U');
    }
   }
   legs.push(l);
  }
  p.legs=legs;p.fees=r.fills.reduce((n,x)=>n+x.feeU,0);p.funding=legs.reduce((n,l)=>n+l.funding,0);p.benchmark=legs.reduce((n,l)=>n+l.benchmark,0);p.gross=realized;
  p.status=r.stage==='CLOSED'?'CLOSED':'OPEN';if(r.endedAt)p.closedAt=r.endedAt;else delete p.closedAt;p.unrealized=p.status==='OPEN'?floating-closeEstimate:0;
  const rates=legs.map(l=>{const m=runMarket(r,l.marketId),rate=m?nativeHourly(m,now):null,factor=m?conversion(m,snap,-direction(l.side)*(m.funding??0)>=0,now):null;return rate!==null&&factor!==null?-direction(l.side)*(l.openQty??l.qty)*rate*factor:null;});
  p.fundingHourlyU=rates.every(good)?rates.reduce((n,x)=>n+x!,0):null;p.currentApr=p.fundingHourlyU===null?null:p.fundingHourlyU*8760/c.capital;
  if((r.stage==='EXCEPTION'||r.stage==='EXIT_PENDING')&&r.reason)p.pendingExit=r.reason;else delete p.pendingExit;
  if(r.stage==='CLOSED'&&r.reason)p.exitReason=r.reason;else delete p.exitReason;
  p.negativeSamples=r.negativeSamples;
  p.execution={runId:r.id,stage:r.stage,openFees:r.fills.filter(x=>x.purpose==='OPEN').reduce((n,x)=>n+x.feeU,0),closeFees:r.fills.filter(x=>x.purpose==='CLOSE').reduce((n,x)=>n+x.feeU,0),realizedPrice:realized,estimatedCloseFees:closeEstimate,residualQty:residual(r),fillCount:r.fills.length,...(r.reason?{reason:r.reason}:{}),reconciled:r.reconciled===true};
 }
 // Closed groups still accept delayed, verified funding receipts. No second cash credit.
 for(const r of state.runs.filter(r=>!active(r)&&r.fills.length))project(r);
 if(snap){
  const candidates=evaluateFundingPlans(s,snap,now,f.fundingHistoryEvidence??[],state.samples);
  const allowed=new Set(s.indexFresh?(f.indexUniverse?.constituents??[]).map((x:any)=>x.id):[]);
  for(const p of candidates)if(snap.assets.find(a=>a.id===p.asset)?.region==='US'&&!allowed.has(p.asset))p.reasons.push('不属于新鲜NDX100/SP500白名单');
  candidates.sort((a,b)=>Number(a.reasons.length>0)-Number(b.reasons.length>0)||(b.netApr??-Infinity)-(a.netApr??-Infinity)||a.key.localeCompare(b.key));
  state.candidates=candidates.slice(0,40).map(lean);
  b.candidates=candidates.slice(0,40).map(p=>({asset:p.asset,direction:'多 '+p.long.venue+' / 空 '+p.short.venue,metric:p.netApr,reasons:p.reasons,confirmations:p.confirmations}));
  const free=!state.runs.some(active)&&!b.positions.some(p=>p.status==='OPEN')&&!(s.orders??[]).some(o=>o.book==='FUNDING'&&o.status==='WORKING');
  if(free&&s.enabled&&b.enabled&&!b.halted&&b.dayStart-b.equity<200){
   const p=candidates.find(p=>!p.reasons.length&&(b.cooldown[p.asset]??0)<=now&&(snap.assets.find(a=>a.id===p.asset)?.region!=='US'||allowed.has(p.asset)));
   if(p){
    const cap=[p.long,p.short].map((m,i)=>marketCapacity(m,snap,i===0?'LONG':'SHORT',p.notionals[i],now,{limit:true}).maxShares),first=cap[0]<=cap[1]?p.long:p.short;
    const r:FundingRun={id:'paper-FUNDING-'+(++s.sequence),asset:p.asset,key:p.key,stage:'MAKER_PENDING',createdAt:now,updatedAt:now,long:identity(p.long),short:identity(p.short),step:p.step,targetQty:p.qty,firstMarketId:first.id,plan:lean(p),orders:[],fills:[],negativeSamples:0,residualQty:0};
    if(place(r,first,first.id===p.long.id?'LONG':'SHORT',p.qty,'OPEN')){state.runs.push(r);emit('FUNDING_PREPARED',p.asset+' 净APR '+(p.netApr!*100).toFixed(2)+'%；先挂较低容量平台，双边数量 '+p.qty);}
   }
  }
 }else{state.candidates=[];state.samples={};b.candidates=[];}
 // Bounded recent state, immutable execution events remain in the Durable Object journal.
 state.runs=[...state.runs.filter(active),...state.runs.filter(r=>!active(r)).slice(-100)];
 const keys=new Set(state.candidates.map(p=>p.key));for(const key of Object.keys(state.samples))if(!keys.has(key)&&!(state.samples[key].at(-1)?.at&&now-state.samples[key].at(-1)!.at<10*60000))delete state.samples[key];
}
