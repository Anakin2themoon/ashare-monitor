import type {Market,Snapshot} from './market-types.ts';
import {DEFAULT_SETTINGS} from './market-types.ts';
import {referenceInUsdt,usSession} from './equity-reference.ts';
import {calculateAnnualFundingPairs} from './funding-engine.ts';
import {vwap} from './spread-engine.ts';
import {tradingFee} from '../scripts/trading-fees.mjs';

export const SUITE_POLICY={sampleMs:60000,ttlMs:150000,confirmations:3,spreadEntry:.02,spreadTarget:.002,maxGap:.1,spreadSize:2000,spreadMax:3,capital:10000,fundingLeg:5000,minApr:.05,fee:.0009,slippage:.0005,stopLoss:.02,dailyLoss:200,maxDrawdown:.05,cooldownMs:1800000};
export type BookId='CN'|'US'|'FUNDING';
export type SuiteLeg={marketId:string;venue:string;symbol:string;quote:string;side:'LONG'|'SHORT';qty:number;entry:number;entryFX:number;notional:number;feeRate:number;feeNote?:string;feeEvidence?:string|null;lastPrice:number;lastFX:number;lastAt:number;funding:number;benchmark:number;settlements:Record<string,{benchmark:number;cash:number|null}>};
export type SuitePosition={id:string;asset:string;openedAt:number;closedAt?:number;status:'OPEN'|'CLOSED';legs:SuiteLeg[];fees:number;gross:number;unrealized:number;stale:boolean;funding:number;benchmark:number;entryGap:number|null;entryApr:number|null;currentApr:number|null;exitReason?:string;pendingExit?:string;negativeSamples:number};
export type SuiteCandidate={asset:string;direction:string;metric:number|null;reasons:string[];confirmations:number};
export type SuiteBook={id:BookId;enabled:boolean;halted:boolean;balance:number;equity:number;peak:number;day:string;dayStart:number;fees:number;funding:number;benchmark:number;positions:SuitePosition[];candidates:SuiteCandidate[];signals:Record<string,{count:number;stamp:string}>;cooldown:Record<string,number>};
export type PaperSuite={version:1;feePolicyVersion?:number;mode:'paper';enabled:boolean;startedAt:number;lastTick:number;ticks:number;sequence:number;books:Record<BookId,SuiteBook>;events:{id:number;at:number;book:BookId;type:string;message:string}[];feedErrors:string[]};
export type SettledPrint={asset:string;venue:string;symbol:string;at:number;rate:number;kind:string;markPrice?:number;verified:boolean};
export type SuiteFrame={now:number;cn?:Snapshot;us?:Snapshot;funding?:Snapshot;prints:SettledPrint[];errors:string[];legacyOpen?:boolean};
export function initialSuite(now=Date.now()):PaperSuite{
 const book=(id:BookId):SuiteBook=>({id,enabled:true,halted:false,balance:10000,equity:10000,peak:10000,day:'',dayStart:10000,fees:0,funding:0,benchmark:0,positions:[],candidates:[],signals:{},cooldown:{}});
 return {version:1,feePolicyVersion:2,mode:'paper',enabled:true,startedAt:now,lastTick:0,ticks:0,sequence:0,books:{CN:book('CN'),US:book('US'),FUNDING:book('FUNDING')},events:[],feedErrors:[]};
}
const fresh=(at:number|null|undefined,now:number)=>typeof at==='number'&&at>0&&at<=now+5000&&now-at<=SUITE_POLICY.ttlMs;
const positive=(x:number|null|undefined):x is number=>typeof x==='number'&&Number.isFinite(x)&&x>0;
const sign=(l:SuiteLeg)=>l.side==='LONG'?1:-1;
function fx(s:Snapshot,m:Market,receipt:boolean,now:number):number|null{
 if(m.quote==='USDT')return 1;
 return s.fx&&fresh(s.fx.sourceTime,now)&&positive(s.fx.bid)&&positive(s.fx.ask)&&s.fx.ask>=s.fx.bid?(receipt?s.fx.bid:s.fx.ask):null;
}
function valid(m:Market|undefined,now:number):m is Market{return !!m&&m.mapping==='verified'&&m.status==='trading'&&fresh(m.sourceTime,now)&&positive(m.bids[0]?.price)&&positive(m.asks[0]?.price)&&m.bids[0].price<m.asks[0].price;}
function sized(m:Market,s:Snapshot,side:'LONG'|'SHORT',budget:number,now:number):SuiteLeg|null{
 if(!valid(m,now)||!positive(m.quantityStep)||Math.abs(Math.log10(m.quantityStep)-Math.round(Math.log10(m.quantityStep)))>1e-8)return null;
 const levels=side==='LONG'?m.asks:m.bids,conversion=fx(s,m,side==='SHORT',now);if(!conversion)return null;
 const impact=side==='LONG'?1+SUITE_POLICY.slippage:1-SUITE_POLICY.slippage;
 let qty=Math.floor(budget/(levels[0].price*conversion*impact)/m.quantityStep)*m.quantityStep;
 // Only consume 25% of displayed depth, including reverse depth, to avoid assuming the full book is ours.
 const limited=(rows:Market['bids'])=>rows.map(x=>({...x,shares:x.shares*.25}));
 let price=vwap(limited(levels),qty);if(!price)return null;
 if(qty*price*conversion*impact>budget){qty=Math.floor(budget/(price*conversion*impact)/m.quantityStep)*m.quantityStep;price=vwap(limited(levels),qty);}
 if(!price||qty<=0||qty<(m.minShares??0)||qty>(m.maxShares??Infinity)||m.maxShares===0||qty*price<(m.minNotional??0)||vwap(limited(side==='LONG'?m.bids:m.asks),qty)===null)return null;
 const entry=price*impact;
 const fee=tradingFee(m,SUITE_POLICY.fee);
 return {marketId:m.id,venue:m.venue,symbol:m.symbol,quote:m.quote,side,qty,entry,entryFX:conversion,notional:qty*entry*conversion,feeRate:fee.rate,feeNote:fee.note,feeEvidence:fee.evidence,lastPrice:entry,lastFX:conversion,lastAt:m.sourceTime!,funding:0,benchmark:0,settlements:{}};
}
export function spreadReference(s:Snapshot,m:Market,now:number):{reference:number|null;gap:number|null;side:'LONG'|'SHORT'|null;reasons:string[]}{
 const a=s.assets.find(a=>a.id===m.asset),q=s.aquotes[m.asset],reasons:string[]=[];
 if(!valid(m,now))reasons.push('合约映射、盘口、状态或源时间未通过');
 if(!q||q.delayed||!fresh(q.sourceTime,now))reasons.push('正股参考缺失、延迟或过期');
 if(q&&m.sourceTime&&Math.abs(q.sourceTime-m.sourceTime)>90000)reasons.push('正股与合约源时间差超过90秒');
 if(a?.region==='US'&&q?.session!==usSession(now))reasons.push('正股参考不属于当前交易时段');
 const reference=a?referenceInUsdt(s,a,DEFAULT_SETTINGS,now):null;
 const conversion=fx(s,m,false,now);if(!reference||!conversion)reasons.push('锚定价格或汇率缺失');
 const buy=m.asks[0]?.price,sell=m.bids[0]?.price;
 const discount=reference&&buy&&conversion?buy*conversion/reference-1:null;
 const premium=reference&&sell?((fx(s,m,true,now)??NaN)*sell/reference-1):null;
 const side=premium!==null&&premium>SUITE_POLICY.spreadEntry?'SHORT':discount!==null&&discount< -SUITE_POLICY.spreadEntry?'LONG':null;
 const gap=side==='LONG'?discount:side==='SHORT'?premium:null;
 if(!side)reasons.push('可成交侧偏离未超过2%');if(gap!==null&&Math.abs(gap)>SUITE_POLICY.maxGap)reasons.push('偏离超过10%，疑似映射或行情异常');
 return {reference,gap,side,reasons};
}
export function advanceSuite(previous:PaperSuite,f:SuiteFrame):PaperSuite{
 if(previous.mode!=='paper')throw Error('Paper-only suite');if(f.now<=previous.lastTick)return previous;
 const s=structuredClone(previous),now=f.now,c=SUITE_POLICY;s.lastTick=now;s.ticks++;s.feedErrors=f.errors;s.feePolicyVersion=2;
 const emit=(book:BookId,type:string,message:string)=>{s.events.push({id:++s.sequence,at:now,book,type,message});};
 for(const id of ['CN','US','FUNDING'] as BookId[]){
  const b=s.books[id],snap=id==='CN'?f.cn:id==='US'?f.us:f.funding,market=new Map(snap?.markets.map(m=>[m.id,m])??[]);b.candidates=[];
  const projected=snap&&id==='FUNDING'?calculateAnnualFundingPairs(snap,{...DEFAULT_SETTINGS,budget:5000},now):[];
  const day=new Date(now+8*3600000).toISOString().slice(0,10);if(b.day!==day){b.day=day;b.dayStart=b.equity;}
  for(const p of b.positions){
   // Published rate prints only. Missing settlement mark/FX stays a separate benchmark and is never credited as cash.
   for(const l of p.legs)for(const e of f.prints){
    if(!e.verified||e.asset!==p.asset||e.venue!==l.venue||e.symbol!==l.symbol||e.at<=p.openedAt||e.at>(p.closedAt??now)||!Number.isFinite(e.rate)||Math.abs(e.rate)>1)continue;
    const key=e.at+':'+e.kind,old=l.settlements[key],benchmark=-sign(l)*l.notional*e.rate;
    if(!old){l.benchmark+=benchmark;p.benchmark+=benchmark;b.benchmark+=benchmark;l.settlements[key]={benchmark,cash:null};emit(id,'FUNDING_RATE',`${p.asset} ${l.venue} 已结算费率基准 ${benchmark.toFixed(4)} U（非现金）`);}
    if(l.settlements[key].cash===null&&positive(e.markPrice)&&l.quote==='USDT'){
     const cash=-sign(l)*l.qty*e.markPrice*e.rate;l.settlements[key].cash=cash;l.funding+=cash;p.funding+=cash;b.funding+=cash;b.balance+=cash;emit(id,'FUNDING_CASH',`${p.asset} ${l.venue} 已核实资金费 ${cash.toFixed(4)} U`);
    }
   }
   if(p.status!=='OPEN')continue;
   const exits=p.legs.map(l=>{const m=market.get(l.marketId);if(!snap||!valid(m,now))return null;const conversion=fx(snap,m,l.side==='LONG',now),price=vwap((l.side==='LONG'?m.bids:m.asks).map(x=>({...x,shares:x.shares*.25})),l.qty);if(!price||!conversion)return null;return {price:price*(l.side==='LONG'?1-c.slippage:1+c.slippage),conversion,at:m.sourceTime!};});
   p.stale=exits.some(x=>!x);
   if(!p.stale){p.unrealized=0;p.legs.forEach((l,i)=>{const x=exits[i]!;l.lastPrice=x.price;l.lastFX=x.conversion;l.lastAt=x.at;p.unrealized+=sign(l)*l.qty*(x.price*x.conversion-l.entry*l.entryFX)-l.qty*x.price*x.conversion*l.feeRate;});}
   let reason=!s.enabled||!b.enabled?'模拟盘暂停，等待可执行盘口退出':b.halted?'账户风控退出':b.dayStart-b.equity>=c.dailyLoss?'日亏损200U退出':null;
   const capital=p.legs.reduce((n,l)=>n+l.notional,0),net=p.unrealized-p.fees+p.funding;
   if(net< -capital*c.stopLoss)reason='单组合亏损达到2%';
   if(id==='FUNDING'){
    const match=projected.find(x=>x.asset===p.asset&&x.long.id===p.legs[0].marketId&&x.short.id===p.legs[1].marketId);
    p.currentApr=match&&!match.reasons.length?match.netApr:null;
    // Distinct source quote required for each reversal sample; stale feeds do not count as adverse rates.
    const stamp=p.legs.map(l=>market.get(l.marketId)?.sourceTime??0).join(':'),key='exit:'+p.id,old=b.signals[key];
    if(p.currentApr!==null&&old?.stamp!==stamp){p.negativeSamples=p.currentApr<=0?p.negativeSamples+1:0;b.signals[key]={stamp,count:p.negativeSamples};}
    if(p.negativeSamples>=3)reason='净单利年化连续3个独立样本非正';if(now-p.openedAt>=365*86400000)reason='一年持有期结束';
   }else if(snap){
    const l=p.legs[0],m=market.get(l.marketId),a=snap.assets.find(a=>a.id===p.asset),q=snap.aquotes[p.asset],ref=a?referenceInUsdt(snap,a,DEFAULT_SETTINGS,now):null;
    if(ref&&q&&!q.delayed&&fresh(q.sourceTime,now)&&(a?.region!=='US'||q.session===usSession(now))&&valid(m,now)){
     const conversion=fx(snap,m,l.side==='LONG',now),exit=(l.side==='LONG'?m.bids[0].price:m.asks[0].price)*(conversion??NaN),gap=exit/ref-1;
     if(l.side==='LONG'?gap>=-c.spreadTarget:gap<=c.spreadTarget)reason='价差收敛至0.2%以内';
    }
    if(now-p.openedAt>=24*3600000)reason='价差仓最长持有24小时';
    if(!q||!fresh(q.sourceTime,now))reason='正股参考失效，按可执行盘口退出';
   }
   if(reason)p.pendingExit=reason;
   if(p.pendingExit&&!p.stale&&exits.every((x,i)=>x!.at>p.legs[i].lastAt||x!.at>p.openedAt)){
    // Both funding legs must be executable in this frame; no fictitious one-sided close.
    p.gross=0;for(let i=0;i<p.legs.length;i++){const l=p.legs[i],x=exits[i]!,fee=l.qty*x.price*x.conversion*l.feeRate;p.gross+=sign(l)*l.qty*(x.price*x.conversion-l.entry*l.entryFX);p.fees+=fee;b.fees+=fee;b.balance-=fee;}
    b.balance+=p.gross;p.unrealized=0;p.status='CLOSED';p.closedAt=now;p.exitReason=p.pendingExit;b.cooldown[p.asset]=now+c.cooldownMs;emit(id,'CLOSE',`${p.id} ${p.asset} ${p.exitReason}；净现金损益 ${(p.gross-p.fees+p.funding).toFixed(4)} U`);
   }
  }
  b.equity=b.balance+b.positions.filter(p=>p.status==='OPEN').reduce((n,p)=>n+p.unrealized,0);b.peak=Math.max(b.peak,b.equity);
  if((b.peak-b.equity)/b.peak>=c.maxDrawdown&&!b.halted){b.halted=true;emit(id,'HALT','峰值回撤达到5%，停止开仓并等待退出');}
  const seen=new Set<string>();
  const offer=(asset:string,key:string,legs:SuiteLeg[]|null,metric:number|null,reasons:string[],stamp:string,gap:number|null,apr:number|null)=>{
   if(!legs)reasons.push('25%可见深度、反向深度或数量规格不足');
   seen.add(key);const prior=b.signals[key];const count=reasons.length?0:prior?.stamp===stamp?prior.count:(prior?.count??0)+1;b.signals[key]={count,stamp};
   const open=b.positions.filter(p=>p.status==='OPEN');
   if(!s.enabled||!b.enabled||b.halted)reasons.push('账户暂停或熔断');if(b.dayStart-b.equity>=c.dailyLoss)reasons.push('日亏损达到200U');
   if(id==='US'&&f.legacyOpen)reasons.push('旧模拟盘持仓退出后启用，避免重复敞口');
   if(open.length>=(id==='FUNDING'?1:c.spreadMax)||open.some(p=>p.asset===asset))reasons.push('仓位或同股敞口上限');if((b.cooldown[asset]??0)>now)reasons.push('平仓冷却30分钟');
   if(count<c.confirmations)reasons.push(`独立源报价确认 ${count}/${c.confirmations}`);
   const direction=legs?.map(l=>(l.side==='LONG'?'多 ':'空 ')+l.venue).join(' / ')??key;
   b.candidates.push({asset,direction,metric,reasons:[...new Set(reasons)],confirmations:count});
   if(reasons.length||!legs)return;
   const fees=legs.reduce((n,l)=>n+l.notional*l.feeRate,0);b.balance-=fees;b.fees+=fees;
   const p:SuitePosition={id:`paper-${id}-${++s.sequence}`,asset,openedAt:now,status:'OPEN',legs,fees,gross:0,unrealized:0,stale:false,funding:0,benchmark:0,entryGap:gap,entryApr:apr,currentApr:apr,negativeSamples:0};
   for(const l of legs){const m=market.get(l.marketId)!,price=vwap((l.side==='LONG'?m.bids:m.asks).map(x=>({...x,shares:x.shares*.25})),l.qty)!,conversion=fx(snap!,m,l.side==='LONG',now)!;l.lastPrice=price*(l.side==='LONG'?1-c.slippage:1+c.slippage);l.lastFX=conversion;p.unrealized+=sign(l)*l.qty*(l.lastPrice*conversion-l.entry*l.entryFX)-l.qty*l.lastPrice*conversion*l.feeRate;}
   b.positions.push(p);emit(id,'OPEN',`${p.id} ${asset} ${direction}；名义 ${legs.reduce((n,l)=>n+l.notional,0).toFixed(2)} U`);
  };
  if(snap){
   if(id==='FUNDING'){
    for(const p of projected){const reasons=[...p.reasons];if(p.netApr===null||p.netApr<c.minApr)reasons.push('净单利年化未达到5%');
     const l=sized(p.long,snap,'LONG',5000,now),r=sized(p.short,snap,'SHORT',5000,now);
     if(l&&r&&Math.abs(l.qty-r.qty)/Math.max(l.qty,r.qty)>.01)reasons.push('等额5000U两腿股数差超过1%');
     offer(p.asset,p.id,l&&r?[l,r]:null,p.netApr,reasons,`${p.long.sourceTime}:${p.short.sourceTime}:${p.long.fundingObservedAt}:${p.short.fundingObservedAt}`,null,p.netApr);
    }
   }else{
    for(const m of snap.markets){const ref=spreadReference(snap,m,now),l=ref.side?sized(m,snap,ref.side,c.spreadSize,now):null;offer(m.asset,m.id+':'+ref.side,l?[l]:null,ref.gap,ref.reasons,`${m.sourceTime}:${snap.aquotes[m.asset]?.sourceTime}`,ref.gap,null);}
   }
  }
  // Only consecutive valid samples confirm entries; a missing market resets its streak.
  for(const key of Object.keys(b.signals))if(!seen.has(key)&&!key.startsWith('exit:'))delete b.signals[key];
  b.candidates.sort((a,z)=>a.reasons.length-z.reasons.length||Math.abs(z.metric??0)-Math.abs(a.metric??0));b.candidates=b.candidates.slice(0,40);
  b.equity=b.balance+b.positions.filter(p=>p.status==='OPEN').reduce((n,p)=>n+p.unrealized,0);
 }
 s.events=s.events.slice(-200);return s;
}
