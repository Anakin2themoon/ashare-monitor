export type HistoryFundingCandidate={asset:string;long:string;short:string;asOf:number;sources:{days:number;rank:number;asOf:number}[]};
import {holdingFunding} from './paper-audit.ts';
import type {Market,Snapshot} from './market-types.ts';
import {DEFAULT_SETTINGS} from './market-types.ts';
import {referenceInUsdt,usSession} from './equity-reference.ts';
import {calculateAnnualFundingPairs} from './funding-engine.ts';
import {vwap,marketMid} from './spread-engine.ts';
import {makerTradingFee} from '../scripts/trading-fees.mjs';
import {passivePrice,limitThrough,type LimitOrder} from './paper-limit-orders.ts';
import {closeAnchor,closedWindow,nativeTarget} from './closed-spread.ts';
import {marketCapacity} from './market-capacity.ts';
import seedIndex from '../data/paper-index-universe.json' with {type:'json'};
import {freshPaperIndex} from '../scripts/paper-index-policy.mjs';

export const SUITE_POLICY={sampleMs:60000,ttlMs:150000,confirmations:3,spreadTarget:.002,maxGap:.1,spreadSize:10000,spreadMax:3,spreadCapital:30000,capital:10000,fundingLeg:5000,minApr:.05,fee:.0009,slippage:0,stopLoss:.02,dailyLoss:200,maxDrawdown:.05,cooldownMs:1800000};
export type BookId='CN'|'US'|'FUNDING';
export type SpreadMath={referenceU:number;targetExitU:number;grossU:number;openFeeU:number;closeFeeU:number;fundingReserveU:number;netU:number;roi:number;fundingPeriods:number;holdHours:number;targetNative?:number;anchorAt?:number;exitAt?:number};
export type SuiteLeg={marketId:string;venue:string;symbol:string;quote:string;side:'LONG'|'SHORT';qty:number;entry:number;entryFX:number;notional:number;feeRate:number;exitFeeRate?:number;feeNote?:string;feeEvidence?:string|null;lastPrice:number;lastFX:number;lastAt:number;funding:number;benchmark:number;settlements:Record<string,{benchmark:number;cash:number|null}>};
export type SuitePosition={id:string;asset:string;openedAt:number;closedAt?:number;status:'OPEN'|'CLOSED';legs:SuiteLeg[];fees:number;gross:number;unrealized:number;stale:boolean;funding:number;benchmark:number;entryGap:number|null;entryApr:number|null;currentApr:number|null;entryMath?:SpreadMath;exitReason?:string;pendingExit?:string;targetBlocked?:string;negativeSamples:number;policyVersion?:number;historyCandidate?:HistoryFundingCandidate;fundingHourlyU?:number|null;fundingEstimateReason?:string|null};
export type SuiteCandidate={asset:string;direction:string;metric:number|null;reasons:string[];confirmations:number;math?:SpreadMath;monitorGap?:number|null;monitorRank?:number|null};
export type SuiteBook={id:BookId;capitalTotal?:number;enabled:boolean;halted:boolean;balance:number;equity:number;peak:number;day:string;dayStart:number;fees:number;funding:number;benchmark:number;positions:SuitePosition[];candidates:SuiteCandidate[];signals:Record<string,{count:number;stamp:string}>;cooldown:Record<string,number>};
type StudyMark={equity:number;balance:number;fees:number;funding:number;open:number;stale:number};
type StudyDaily={date:string;at:number;books:Record<BookId,StudyMark>};
type Study={startedAt:number;targetEnd:number;days:30;baseline:Record<BookId,StudyMark>;daily:StudyDaily[];closed:Record<BookId,number>;firstPeriod?:{at:number;books:Record<BookId,StudyMark>;closed:Record<BookId,number>;daily:StudyDaily[]}};
export type PaperSuite={version:1;resetArchive?:{archiveKey:string;at:number;previousStartedAt:number;archivedOpen:number};orders?:LimitOrder[];feePolicyVersion?:number;strategyPolicyVersion?:number;capacityPolicyVersion?:number;historyFundingCandidates?:HistoryFundingCandidate[];study?:Study;indexAsOf?:{QQQ:string;SPY:string};indexRetrievedAt?:number;indexFresh?:boolean;mode:'paper';enabled:boolean;startedAt:number;lastTick:number;ticks:number;sequence:number;books:Record<BookId,SuiteBook>;events:{id:number;at:number;book:BookId;type:string;message:string}[];feedErrors:string[]};
export type SettledPrint={asset:string;venue:string;symbol:string;at:number;rate:number;kind:string;markPrice?:number;verified:boolean};
export type SuiteFrame={now:number;cn?:Snapshot;us?:Snapshot;funding?:Snapshot;prints:SettledPrint[];errors:string[];historyFundingCandidates?:HistoryFundingCandidate[];legacyOpen?:boolean;indexUniverse?:any};
export function initialSuite(now=Date.now()):PaperSuite{
 const book=(id:BookId):SuiteBook=>{const capital=id==='FUNDING'?10000:30000;return {id,capitalTotal:capital,enabled:true,halted:false,balance:capital,equity:capital,peak:capital,day:'',dayStart:capital,fees:0,funding:0,benchmark:0,positions:[],candidates:[],signals:{},cooldown:{}};};
 return {version:1,feePolicyVersion:2,mode:'paper',enabled:true,startedAt:now,lastTick:0,ticks:0,sequence:0,books:{CN:book('CN'),US:book('US'),FUNDING:book('FUNDING')},events:[],feedErrors:[]};
}
const fresh=(at:number|null|undefined,now:number)=>typeof at==='number'&&at>0&&at<=now+5000&&now-at<=SUITE_POLICY.ttlMs;
const positive=(x:number|null|undefined):x is number=>typeof x==='number'&&Number.isFinite(x)&&x>0;
const sign=(l:SuiteLeg)=>l.side==='LONG'?1:-1;
const marks=(books:PaperSuite['books'])=>Object.fromEntries(Object.entries(books).map(([id,b])=>[id,{equity:b.equity,balance:b.balance,fees:b.fees,funding:b.funding,open:b.positions.filter(p=>p.status==='OPEN').length,stale:b.positions.filter(p=>p.status==='OPEN'&&p.stale).length}])) as Record<BookId,StudyMark>;
function fx(s:Snapshot,m:Market,receipt:boolean,now:number):number|null{
 if(m.quote==='USDT')return 1;
 return s.fx&&fresh(s.fx.sourceTime,now)&&positive(s.fx.bid)&&positive(s.fx.ask)&&s.fx.ask>=s.fx.bid?(receipt?s.fx.bid:s.fx.ask):null;
}
function valid(m:Market|undefined,now:number):m is Market{return !!m&&m.mapping==='verified'&&m.status==='trading'&&fresh(m.sourceTime,now)&&positive(m.bids[0]?.price)&&positive(m.asks[0]?.price)&&m.bids[0].price<m.asks[0].price;}
function sized(m:Market,s:Snapshot,side:'LONG'|'SHORT',budget:number,now:number):SuiteLeg|null{
 if(!valid(m,now)||!positive(m.quantityStep)||Math.abs(Math.log10(m.quantityStep)-Math.round(Math.log10(m.quantityStep)))>1e-8)return null;
 const conversion=fx(s,m,side==='SHORT',now),entry=passivePrice(m,side==='LONG');if(!conversion||!positive(entry))return null;
 const fee=makerTradingFee(m),qty=Math.floor(budget/(entry*conversion*(1+fee.rate))/m.quantityStep)*m.quantityStep;
 // Only consume 25% of displayed depth, including reverse depth, to avoid assuming the full book is ours.
 const limited=(rows:Market['bids'])=>rows.map(x=>({...x,shares:x.shares*.25}));
 const maximum=m.limitMaxShares??m.maxShares;
 if(qty<=0||qty<(m.minShares??0)||qty>(maximum??Infinity)||maximum===0||qty*entry<(m.minNotional??0)||vwap(limited(side==='LONG'?m.bids:m.asks),qty)===null)return null;
 return {marketId:m.id,venue:m.venue,symbol:m.symbol,quote:m.quote,side,qty,entry,entryFX:conversion,notional:qty*entry*conversion,feeRate:fee.rate,feeNote:fee.note,feeEvidence:fee.evidence,lastPrice:entry,lastFX:conversion,lastAt:m.sourceTime!,funding:0,benchmark:0,settlements:{}};
}
export function spreadReference(s:Snapshot,m:Market,now:number):{reference:number|null;gap:number|null;side:'LONG'|'SHORT'|null;reasons:string[]}{
 const a=s.assets.find(a=>a.id===m.asset),q=s.aquotes[m.asset],reasons:string[]=[];
 if(!valid(m,now))reasons.push('合约映射、盘口、状态或源时间未通过');
 const anchor=a?closeAnchor(a,q,now):null;if(!anchor||anchor.reason)reasons.push(anchor?.reason??'正股映射缺失');
 const reference=a?referenceInUsdt(s,a,DEFAULT_SETTINGS,now):null;
 const conversion=fx(s,m,false,now);if(!reference||!conversion)reasons.push('锚定价格或汇率缺失');
 if(m.bids[0]&&m.asks[0]&&m.asks[0].price/m.bids[0].price-1>.0025)reasons.push('买卖价差超过25bps，限价成交可信度不足');
 const buy=m.bids[0]?.price,sell=m.asks[0]?.price,mid=marketMid(m,s,now),midGap=mid&&reference?mid/reference-1:null;
 const discount=reference&&buy&&conversion?buy*conversion/reference-1:null;
 const premium=reference&&sell?((fx(s,m,true,now)??NaN)*sell/reference-1):null;
 const side=midGap!==null&&midGap>0&&premium!==null&&premium>SUITE_POLICY.spreadTarget?'SHORT':midGap!==null&&midGap<0&&discount!==null&&discount< -SUITE_POLICY.spreadTarget?'LONG':null;
 const gap=side==='LONG'?discount:side==='SHORT'?premium:null;
 const capacity=marketCapacity(m,s,side??'LONG',SUITE_POLICY.spreadSize,now,{limit:true});reasons.push(...capacity.reasons.map(r=>'容量·'+r));
 if(!side)reasons.push('可成交侧没有超出0.2%收敛目标的空间');if(gap!==null&&Math.abs(gap)>SUITE_POLICY.maxGap)reasons.push('偏离超过10%，疑似映射或行情异常');
 return {reference,gap,side,reasons};
}
export function spreadMath(snap:Snapshot,m:Market,l:SuiteLeg,reference:number,now:number):SpreadMath|null{
 if(!positive(reference)||!Number.isFinite(m.funding)||!positive(m.fundingHours)||m.fundingKind!=='predicted'||!fresh(m.fundingObservedAt,now))return null;
 const base=m.fundingBase==='index'?m.index:m.mark,conversion=fx(snap,m,false,now);if(!positive(base)||!conversion)return null;
 const asset=snap.assets.find(a=>a.id===m.asset),anchor=asset?closeAnchor(asset,snap.aquotes[m.asset],now):null;if(!anchor||anchor.reason)return null;
 const holdHours=(anchor.exitAt-now)/3600000,fundingPeriods=Math.ceil(holdHours/m.fundingHours),fundingReserveU=Math.max(0,sign(l)*l.qty*base*m.funding!*conversion*fundingPeriods);
 const targetNative=nativeTarget(m,reference*(l.side==='LONG'?1-SUITE_POLICY.spreadTarget:1+SUITE_POLICY.spreadTarget)/conversion,l.side==='LONG');if(!targetNative)return null;
 const targetExitU=targetNative*conversion;
 const grossU=sign(l)*l.qty*(targetExitU-l.entry*l.entryFX),openFeeU=l.notional*l.feeRate,closeFeeU=l.qty*targetExitU*l.feeRate,netU=grossU-openFeeU-closeFeeU-fundingReserveU;
 return {referenceU:reference,targetExitU,grossU,openFeeU,closeFeeU,fundingReserveU,netU,roi:netU/l.notional,fundingPeriods,holdHours,targetNative,anchorAt:anchor.closeAt,exitAt:anchor.exitAt};
}
export function advanceSuite(previous:PaperSuite,f:SuiteFrame):PaperSuite{
 if(previous.mode!=='paper')throw Error('Paper-only suite');if(f.now<=previous.lastTick)return previous;
 const s=structuredClone(previous),now=f.now,c=SUITE_POLICY;s.lastTick=now;s.ticks++;s.feedErrors=f.errors;s.feePolicyVersion=2;
 s.strategyPolicyVersion=9;const orders=s.orders??=[];const index=f.indexUniverse??seedIndex;s.indexFresh=freshPaperIndex(index,now);s.indexAsOf=index.asOf;s.indexRetrievedAt=index.retrievedAt;const allowedUs=new Set<string>(s.indexFresh?index.constituents.map((a:any)=>a.id):[]);
 if(!s.indexFresh)s.feedErrors=[...s.feedErrors,'指数白名单过期/缺失：停止美股新开仓，继续管理既有持仓'];
 s.study??={startedAt:now,targetEnd:now+30*86400000,days:30,baseline:marks(s.books),daily:[],closed:{CN:0,US:0,FUNDING:0}};
 const ready:{book:BookId;asset:string;score:number;candidate:SuiteCandidate;open:()=>void}[]=[];
 const emit=(book:BookId,type:string,message:string)=>{s.events.push({id:++s.sequence,at:now,book,type,message});};
 s.capacityPolicyVersion=1;s.historyFundingCandidates=f.historyFundingCandidates??[];
 if((previous as PaperSuite&{fundingEvaluationVersion?:number}).fundingEvaluationVersion!==1){for(const p of s.books.FUNDING.positions)p.negativeSamples=0;for(const key of Object.keys(s.books.FUNDING.signals))if(key.startsWith('exit:'))delete s.books.FUNDING.signals[key];}
 (s as PaperSuite&{fundingEvaluationVersion?:number}).fundingEvaluationVersion=1;
 if(previous.strategyPolicyVersion!==9)for(const id of ['CN','US','FUNDING'] as BookId[])emit(id,'POLICY_UPDATE','策略v9：30/90日榜ticker加入资金费候选，历史同方向优先；入场仍须通过当前容量及成本；30日费率回看不补记历史成交');
 const cancel=(o:LimitOrder,reason:string)=>{o.status='CANCELLED';o.endedAt=now;o.reason=reason;emit(o.book,'LIMIT_CANCEL',o.id+' '+reason);};
 for(const id of ['CN','US','FUNDING'] as BookId[]){const b=s.books[id],target=id==='FUNDING'?10000:30000,previousCapital=b.capitalTotal??10000,added=target-previousCapital;if(added>0){b.balance+=added;b.equity+=added;b.peak+=added;b.dayStart+=added;const base=s.study!.baseline[id];base.balance+=added;base.equity+=added;emit(id,'PAPER_DEPOSIT',`补充虚拟本金 ${added} U，不计交易PnL；观察基线同步调整`);}b.capitalTotal=Math.max(target,previousCapital);}
 if(previous.strategyPolicyVersion!==9)for(const o of orders.filter(o=>o.status==='WORKING'&&o.purpose==='OPEN'&&o.book!=='FUNDING'))cancel(o,'旧规模入场单撤销，按10000U预算重新筛选挂单');
 for(const o of orders.filter(o=>o.status==='WORKING'&&o.purpose==='OPEN'))if(now>=o.expiresAt||!s.enabled||!s.books[o.book].enabled||s.books[o.book].halted)cancel(o,'入场限价到期或账户暂停');
 const placeTarget=(id:BookId,p:SuitePosition,snap:Snapshot)=>{
  if(id==='FUNDING'||p.pendingExit||!p.entryMath?.targetNative)return;
  if(orders.some(o=>o.status==='WORKING'&&o.purpose==='CLOSE'&&o.positionId===p.id))return;
  const l=p.legs[0],m=snap.markets.find(m=>m.id===l.marketId),price=p.entryMath.targetNative,buy=l.side==='SHORT';
  if(!valid(m,now)){p.targetBlocked='目标单等待有效合约盘口';return;}
  if(buy?price>=m.asks[0].price:price<=m.bids[0].price){p.targetBlocked='目标价已穿盘口，POST_ONLY不可挂入；等待可挂价，不伪造成交';return;}
  delete p.targetBlocked;
  const fee=makerTradingFee(m),leg={...l,side:buy?'LONG' as const:'SHORT' as const,entry:price,feeRate:fee.rate};
  orders.push({id:'paper-limit-'+(++s.sequence),book:id,asset:p.asset,key:p.id,purpose:'CLOSE',positionId:p.id,createdAt:now,expiresAt:Number.MAX_SAFE_INTEGER,status:'WORKING',legs:[leg],sourceTimes:[m.sourceTime!],gap:p.entryGap,apr:null,reason:'固定收盘锚目标止盈'});
  emit(id,'LIMIT_TARGET_PLACED',p.asset+' 固定目标 '+price+' '+l.quote+'；只减仓POST_ONLY');
 };
 for(const id of ['CN','US','FUNDING'] as BookId[]){
  const b=s.books[id],snap=id==='CN'?f.cn:id==='US'?f.us:f.funding,market=new Map(snap?.markets.map(m=>[m.id,m])??[]);b.candidates=[];
  const projected=snap&&id==='FUNDING'?calculateAnnualFundingPairs({...snap,markets:snap.markets.map(m=>({...m,maxShares:m.limitMaxShares??m.maxShares,fee:makerTradingFee(m).rate}))},{...DEFAULT_SETTINGS,budget:5000},now):[];
  const monitorBest=new Map<string,number>();if(snap)for(const m of snap.markets){const a=snap.assets.find(a=>a.id===m.asset),ref=a?referenceInUsdt(snap,a,DEFAULT_SETTINGS,now):null,mid=marketMid(m,snap,now);if(ref&&mid&&m.mapping==='verified'&&fresh(m.sourceTime,now)){const gap=mid/ref-1;if(Math.abs(gap)>Math.abs(monitorBest.get(m.asset)??0))monitorBest.set(m.asset,gap);}}
  const monitorRanks=new Map([...monitorBest].sort((a,b)=>Math.abs(b[1])-Math.abs(a[1])||a[0].localeCompare(b[0])).map(([asset],i)=>[asset,i+1]));
  const day=new Date(now+8*3600000).toISOString().slice(0,10);if(b.day!==day){b.day=day;b.dayStart=b.equity;}
  for(const p of b.positions){
   // Published rate prints only. Missing settlement mark/FX stays a separate benchmark and is never credited as cash.
   for(const l of p.legs)for(const e of f.prints){
    if(e.kind!=='Regular'||!e.verified||e.asset!==p.asset||e.venue!==l.venue||e.symbol!==l.symbol||e.at<=p.openedAt||e.at>(p.closedAt??now)||!Number.isFinite(e.rate)||Math.abs(e.rate)>1)continue;
    const key=e.at+':'+e.kind,old=l.settlements[key],benchmark=-sign(l)*l.notional*e.rate;
    if(!old){l.benchmark+=benchmark;p.benchmark+=benchmark;b.benchmark+=benchmark;l.settlements[key]={benchmark,cash:null};emit(id,'FUNDING_RATE',`${p.asset} ${l.venue} 已结算费率基准 ${benchmark.toFixed(4)} U（非现金）`);}
    if(l.settlements[key].cash===null&&positive(e.markPrice)&&l.quote==='USDT'){
     const cash=-sign(l)*l.qty*e.markPrice*e.rate;l.settlements[key].cash=cash;l.funding+=cash;p.funding+=cash;b.funding+=cash;b.balance+=cash;emit(id,'FUNDING_CASH',`${p.asset} ${l.venue} 已核实资金费 ${cash.toFixed(4)} U`);
    }
   }
   if(p.status!=='OPEN')continue;
   const exits=p.legs.map(l=>{const m=market.get(l.marketId);if(!snap||!valid(m,now))return null;const conversion=fx(snap,m,l.side==='LONG',now),price=vwap((l.side==='LONG'?m.bids:m.asks).map(x=>({...x,shares:x.shares*.25})),l.qty);if(!price||!conversion)return null;l.exitFeeRate=makerTradingFee(m).rate;return {price,conversion,at:m.sourceTime!};});
   p.stale=exits.some(x=>!x);
   if(!p.stale){p.unrealized=0;p.legs.forEach((l,i)=>{const x=exits[i]!;l.lastPrice=x.price;l.lastFX=x.conversion;l.lastAt=x.at;p.unrealized+=sign(l)*l.qty*(x.price*x.conversion-l.entry*l.entryFX)-l.qty*x.price*x.conversion*(l.exitFeeRate??l.feeRate);});}
   let reason=!s.enabled||!b.enabled?'模拟盘暂停，等待可执行盘口退出':b.halted?'账户风控退出':b.dayStart-b.equity>=c.dailyLoss?'日亏损200U退出':null;
   const usAsset=id==='US'||snap?.assets.find(a=>a.id===p.asset)?.region==='US';
   if(usAsset&&s.indexFresh&&!allowedUs.has(p.asset))reason='已不在NDX100/SP500白名单，按有效盘口退出';
   const capital=p.legs.reduce((n,l)=>n+l.notional,0),net=p.unrealized-p.fees+p.funding;
   if(net< -capital*c.stopLoss)reason='单组合亏损达到2%';
   if(id==='FUNDING'){
    const estimate=holdingFunding(p,snap,now);p.currentApr=estimate.apr;p.fundingHourlyU=estimate.hourly;p.fundingEstimateReason=estimate.reason;
    const stamp=estimate.stamp,key='exit:'+p.id,old=b.signals[key];
    if(p.currentApr===null){p.negativeSamples=0;delete b.signals[key];}
    else if(old?.stamp!==stamp){p.negativeSamples=p.currentApr<=0?p.negativeSamples+1:0;b.signals[key]={stamp,count:p.negativeSamples};}
    if(p.negativeSamples>=3)reason='持仓净资金费连续3个独立样本非正';if(now-p.openedAt>=365*86400000)reason='一年持有期结束';
   }else if(snap){
    const asset=snap.assets.find(a=>a.id===p.asset),window=asset?closedWindow(asset,now):null;
    if(!p.entryMath?.targetNative||!p.entryMath?.exitAt)reason='旧策略仓位无固定目标，限价退出';
    else if(now>=p.entryMath.exitAt||!window||window.reason)reason='休市窗口结束或开盘前限价退出';
   }
   if(reason)p.pendingExit=reason;
   let closing=orders.find(o=>o.status==='WORKING'&&o.purpose==='CLOSE'&&o.positionId===p.id);
   if(p.pendingExit&&closing?.reason==='固定收盘锚目标止盈'){cancel(closing,'风控/开市退出替换目标限价');closing=undefined;}
   if(!p.pendingExit&&snap){placeTarget(id,p,snap);closing=orders.find(o=>o.status==='WORKING'&&o.purpose==='CLOSE'&&o.positionId===p.id);}
   if(closing&&snap&&closing.legs.every((l,i)=>{const m=market.get(l.marketId);return !!m&&!!fx(snap,m,l.side==='SHORT',now)&&limitThrough(m,l.entry,l.side==='LONG',l.qty,closing.createdAt,closing.sourceTimes[i],now);})){ 
    p.gross=0;closing.legs.forEach((orderLeg,i)=>{const l=p.legs[i],m=market.get(l.marketId)!,conversion=fx(snap,m,l.side==='LONG',now)!,price=orderLeg.entry,fee=l.qty*price*conversion*orderLeg.feeRate;p.gross+=sign(l)*l.qty*(price*conversion-l.entry*l.entryFX);p.fees+=fee;b.fees+=fee;b.balance-=fee;l.lastPrice=price;l.lastFX=conversion;l.lastAt=m.sourceTime!;l.exitFeeRate=orderLeg.feeRate;});
    closing.status='FILLED';closing.endedAt=now;b.balance+=p.gross;p.unrealized=0;p.status='CLOSED';p.closedAt=now;p.exitReason=p.pendingExit??closing.reason;b.cooldown[p.asset]=now+c.cooldownMs;s.study!.closed[id]++;emit(id,'CLOSE',`${p.id} 限价成交 ${p.exitReason}；净现金损益 ${(p.gross-p.fees+p.funding).toFixed(4)} U`);continue;
   }
   if(p.pendingExit&&!p.stale&&snap){
    // Risk exits also remain post-only; never silently turn a limit into a market fill.
    const nextLegs=p.legs.map(l=>{const m=market.get(l.marketId)!,side=l.side==='LONG'?'SHORT' as const:'LONG' as const,fee=makerTradingFee(m);return {...l,side,entry:passivePrice(m,side==='LONG')!,feeRate:fee.rate,feeNote:fee.note,funding:0,benchmark:0,settlements:{}};});
    if(!closing||now-closing.createdAt>=60000&&nextLegs.some((l,i)=>l.entry!==closing.legs[i].entry)){
     if(closing)cancel(closing,'退出限价按新盘口撤单重挂');const order:LimitOrder={id:'paper-limit-'+(++s.sequence),book:id,asset:p.asset,key:p.id,purpose:'CLOSE',positionId:p.id,createdAt:now,expiresAt:Number.MAX_SAFE_INTEGER,status:'WORKING',legs:nextLegs,sourceTimes:nextLegs.map(l=>market.get(l.marketId)!.sourceTime!),gap:p.entryGap,apr:p.entryApr,reason:p.pendingExit};orders.push(order);emit(id,'LIMIT_CLOSE_PLACED',order.id+' '+p.asset+' '+p.pendingExit+'；只减仓POST_ONLY，等待后续穿价确认');
    }
   }
  }
  b.equity=b.balance+b.positions.filter(p=>p.status==='OPEN').reduce((n,p)=>n+p.unrealized,0);b.peak=Math.max(b.peak,b.equity);
  if((b.peak-b.equity)/b.peak>=c.maxDrawdown&&!b.halted){b.halted=true;emit(id,'HALT','峰值回撤达到5%，停止开仓并等待退出');}
  const seen=new Set<string>();
  const offer=(asset:string,key:string,legs:SuiteLeg[]|null,metric:number|null,reasons:string[],stamp:string,gap:number|null,apr:number|null,math?:SpreadMath)=>{
   if((id==='US'||snap?.assets.find(a=>a.id===asset)?.region==='US')&&!allowedUs.has(asset))reasons.push(s.indexFresh?'不属于NDX100/SP500白名单':'指数白名单过期/缺失');
   if(!legs&&(id==='FUNDING'||gap!==null))reasons.push('25%可见深度、反向深度或数量规格不足');
   seen.add(key);const prior=b.signals[key];const count=reasons.length?0:prior?.stamp===stamp?prior.count:(prior?.count??0)+1;b.signals[key]={count,stamp};
   const pending=orders.find(o=>o.status==='WORKING'&&o.purpose==='OPEN'&&o.book===id&&o.key===key),open=b.positions.filter(p=>p.status==='OPEN');
   if(!s.enabled||!b.enabled||b.halted)reasons.push('账户暂停或熔断');if(b.dayStart-b.equity>=c.dailyLoss)reasons.push('日亏损达到200U');
   if(id==='US'&&f.legacyOpen)reasons.push('旧模拟盘持仓退出后启用，避免重复敞口');
   if(id==='FUNDING'&&(open.length>=1||orders.some(o=>o.status==='WORKING'&&o.purpose==='OPEN'&&o.book===id&&o!==pending))||open.some(p=>p.asset===asset))reasons.push('仓位或同股敞口上限');if((b.cooldown[asset]??0)>now)reasons.push('平仓冷却30分钟');
   if(count<c.confirmations)reasons.push(`独立源报价确认 ${count}/${c.confirmations}`);
   const direction=legs?.map(l=>(l.side==='LONG'?'多 ':'空 ')+l.venue).join(' / ')??(id==='FUNDING'?key:(key.endsWith('|SHORT')?'空合约':key.endsWith('|LONG')?'多合约':'等待方向')+' · '+(market.get(key.split('|')[0])?.venue??key.split(':')[0]));
   const a=snap?.assets.find(a=>a.id===asset),reference=a&&snap?referenceInUsdt(snap,a,DEFAULT_SETTINGS,now):null,m=market.get(legs?.[0]?.marketId??key.split('|')[0]),mid=m&&snap?marketMid(m,snap,now):null,monitorGap=mid&&reference?mid/reference-1:null;
   const candidate:SuiteCandidate={asset,direction,metric,monitorGap,monitorRank:monitorRanks.get(asset)??null,reasons:[...new Set(reasons)],confirmations:count,...(math?{math}: {})};b.candidates.push(candidate);
   if(pending){
    if(reasons.length){cancel(pending,'入场方向、净额或数据门槛失效');return;}
    if(!snap||!pending.legs.every((l,i)=>{const m=market.get(l.marketId);return !!m&&!!fx(snap,m,l.side==='SHORT',now)&&limitThrough(m,l.entry,l.side==='LONG',l.qty,pending.createdAt,pending.sourceTimes[i],now);})){candidate.reasons.push('入场POST_ONLY限价挂单中，等待后续独立报价严格穿价及足额深度');return;}
    legs=structuredClone(pending.legs);for(const l of legs){const m=market.get(l.marketId)!;l.entryFX=fx(snap,m,l.side==='SHORT',now)!;l.notional=l.qty*l.entry*l.entryFX;}
    if(legs.some(l=>{const m=market.get(l.marketId)!;return l.notional>(id==='FUNDING'?5000:c.spreadSize)+.00001||vwap((l.side==='LONG'?m.bids:m.asks).map(x=>({...x,shares:x.shares*.25})),l.qty)===null;})){cancel(pending,'原订单规模或反向深度已不合格');return;}
    if(id!=='FUNDING'){const oldMath=reference?spreadMath(snap,market.get(legs[0].marketId)!,legs[0],reference,now):null;if(!oldMath||oldMath.netU<=0){cancel(pending,'原挂单价的收敛净额不再为正');return;}const plan=pending.math;if(!plan?.targetNative||plan.anchorAt!==oldMath.anchorAt||!plan.exitAt||now>=plan.exitAt){cancel(pending,'固定收盘锚或退出期限已变化');return;}
     const conversion=fx(snap,market.get(legs[0].marketId)!,false,now)!;const targetExitU=plan.targetNative*conversion,grossU=sign(legs[0])*legs[0].qty*(targetExitU-legs[0].entry*legs[0].entryFX),openFeeU=legs[0].notional*legs[0].feeRate,closeFeeU=legs[0].qty*targetExitU*legs[0].feeRate,netU=grossU-openFeeU-closeFeeU-oldMath.fundingReserveU;
     if(netU<Math.max(10,legs[0].notional*.001)){cancel(pending,'固定目标扣费后净额非正');return;}math={...oldMath,targetNative:plan.targetNative,targetExitU,grossU,openFeeU,closeFeeU,netU,roi:netU/legs[0].notional};gap=legs[0].entry*legs[0].entryFX/reference!-1;}
   }
   const capacityReasons=()=>{
    if(!snap||!legs)return ['capacity inputs missing'];
    return legs.flatMap(l=>{const m=market.get(l.marketId);if(!m)return ['capacity market missing'];
     const reservedShares=Object.values(s.books).flatMap(b=>b.positions.filter(p=>p.status==='OPEN').flatMap(p=>p.legs)).filter(x=>x.marketId===l.marketId).reduce((n,x)=>n+x.qty,0)+orders.filter(o=>o.status==='WORKING'&&o.purpose==='OPEN'&&o!==pending).flatMap(o=>o.legs).filter(x=>x.marketId===l.marketId).reduce((n,x)=>n+x.qty,0);
     const cap=marketCapacity(m,snap,l.side,l.notional,now,{limit:true,reservedShares});
     return [...cap.reasons.map(r=>m.venue+': '+r),...(l.qty>cap.maxShares+1e-9?['reserved capacity cannot cover fixed quantity']:[])];});
   };
   const capReasons=capacityReasons();candidate.reasons.push(...capReasons);if(pending&&capReasons.length){cancel(pending,capReasons.join('; '));return;}
   if(reasons.length||capReasons.length||!legs)return;
   const commit=()=>{const fees=legs.reduce((n,l)=>n+l.notional*l.feeRate,0);b.balance-=fees;b.fees+=fees;
   const p:SuitePosition={id:`paper-${id}-${++s.sequence}`,asset,openedAt:now,status:'OPEN',policyVersion:9,legs,fees,gross:0,unrealized:0,stale:false,funding:0,benchmark:0,entryGap:gap,entryApr:apr,currentApr:apr,...(math?{entryMath:math}:{}),negativeSamples:0};
   for(const l of legs){const m=market.get(l.marketId)!,price=vwap((l.side==='LONG'?m.bids:m.asks).map(x=>({...x,shares:x.shares*.25})),l.qty)!,conversion=fx(snap!,m,l.side==='LONG',now)!;l.lastPrice=price;l.lastFX=conversion;p.unrealized+=sign(l)*l.qty*(l.lastPrice*conversion-l.entry*l.entryFX)-l.qty*l.lastPrice*conversion*l.feeRate;}
   if(id==='FUNDING')p.historyCandidate=structuredClone(s.historyFundingCandidates?.find(h=>h.asset===asset&&h.long===legs[0].venue&&h.short===legs[1].venue)??s.historyFundingCandidates?.find(h=>h.asset===asset));
   b.positions.push(p);if(snap)placeTarget(id,p,snap);if(pending){pending.status='FILLED';pending.endedAt=now;}emit(id,'OPEN',`${p.id} 限价成交 ${asset} ${direction}；正股仅参考；名义 ${legs.reduce((n,l)=>n+l.notional,0).toFixed(2)} U${math?'；假设收敛净额 '+math.netU.toFixed(4)+' U':''}`);};
   if(pending){commit();return;}
   const place=()=>{const checks=capacityReasons();if(checks.length){candidate.reasons.push(...checks);return;}const o:LimitOrder={id:'paper-limit-'+(++s.sequence),book:id,asset,key,purpose:'OPEN',createdAt:now,expiresAt:now+300000,status:'WORKING',legs:structuredClone(legs!),sourceTimes:legs!.map(l=>market.get(l.marketId)!.sourceTime!),gap,apr,...(math?{math}:{})};orders.push(o);candidate.reasons.push('已挂POST_ONLY限价，尚未成交');emit(id,'LIMIT_OPEN_PLACED',o.id+' '+asset+' '+direction+'；占用入场名额，成交前不扣费');};
   if(id==='FUNDING')place();else ready.push({book:id,asset,score:Math.abs(monitorGap??0),candidate,open:place});
  };
  if(snap){
   if(id==='FUNDING'){
    const priority=(p:typeof projected[number])=>s.historyFundingCandidates?.some(h=>h.asset===p.asset&&h.long===p.long.venue&&h.short===p.short.venue)?2:s.historyFundingCandidates?.some(h=>h.asset===p.asset)?1:0;
    for(const p of projected.toSorted((a,b)=>priority(b)-priority(a))){const reasons=[...p.reasons];if(p.netApr===null||p.netApr<c.minApr)reasons.push('净单利年化未达到5%');
     const l=sized(p.long,snap,'LONG',5000,now),r=sized(p.short,snap,'SHORT',5000,now);
     if(l&&r&&Math.abs(l.qty-r.qty)/Math.max(l.qty,r.qty)>.01)reasons.push('等额5000U两腿股数差超过1%');
     offer(p.asset,p.id,l&&r?[l,r]:null,p.netApr,reasons,`${p.long.sourceTime}:${p.short.sourceTime}:${p.long.fundingObservedAt}:${p.short.fundingObservedAt}`,null,p.netApr);
    }
   }else{
    for(const m of snap.markets){const ref=spreadReference(snap,m,now),l=ref.side?sized(m,snap,ref.side,c.spreadSize,now):null,math=l&&ref.reference?spreadMath(snap,m,l,ref.reference,now):null;
     if(l&&!math)ref.reasons.push('收盘锚、价格步长或持有期资金费缺失，无法配置净收益目标');if(math&&math.netU<Math.max(10,l!.notional*.001))ref.reasons.push('假设收敛后净额未超过最低门槛：10U且10bps（已扣开平费用及不利资金费）');
     offer(m.asset,m.id+'|'+ref.side,l?[l]:null,ref.gap,ref.reasons,`${m.sourceTime}:${snap.aquotes[m.asset]?.sourceTime}`,ref.gap,null,math??undefined);}
   }
  }
  // Only consecutive valid samples confirm entries; a missing market resets its streak.
  for(const key of Object.keys(b.signals))if(!seen.has(key)&&!key.startsWith('exit:'))delete b.signals[key];
  for(const o of orders.filter(o=>o.status==='WORKING'&&o.purpose==='OPEN'&&o.book===id))if(!seen.has(o.key))cancel(o,'当前方向消失或市场缺失，撤销旧入场限价');
  b.candidates.sort((a,z)=>id==='FUNDING'?a.reasons.length-z.reasons.length||Math.abs(z.metric??0)-Math.abs(a.metric??0):(a.monitorRank??Infinity)-(z.monitorRank??Infinity)||Math.abs(z.monitorGap??0)-Math.abs(a.monitorGap??0));b.candidates=b.candidates.slice(0,40);
  b.equity=b.balance+b.positions.filter(p=>p.status==='OPEN').reduce((n,p)=>n+p.unrealized,0);
 }
 // One global selection pass prevents registry order or CN-first processing from taking all three slots.
 for(const item of ready.sort((a,b)=>b.score-a.score||a.asset.localeCompare(b.asset)||a.book.localeCompare(b.book))){
  const open=[...s.books.CN.positions,...s.books.US.positions].filter(p=>p.status==='OPEN'),pending=orders.filter(o=>o.status==='WORKING'&&o.purpose==='OPEN'&&o.book!=='FUNDING');
  if(open.length+pending.length>=c.spreadMax){item.candidate.reasons.push('A股/港股与美股价差盘合计最多3仓（含待成交入场单）');continue;}
  if(open.some(p=>p.asset===item.asset)||pending.some(o=>o.asset===item.asset)){item.candidate.reasons.push('已有同股价差仓位或限价单，避免跨平台重复敞口');continue;}
  item.open();
 }
 s.orders=[...orders.filter(o=>o.status==='WORKING'),...orders.filter(o=>o.status!=='WORKING').slice(-100)];
 for(const id of ['CN','US','FUNDING'] as BookId[]){const b=s.books[id];b.equity=b.balance+b.positions.filter(p=>p.status==='OPEN').reduce((n,p)=>n+p.unrealized,0);}
 const daily={date:new Date(now+8*3600000).toISOString().slice(0,10),at:now,books:marks(s.books)},last=s.study!.daily.at(-1);
 if(last?.date===daily.date)s.study!.daily[s.study!.daily.length-1]=daily;else s.study!.daily.push(daily);s.study!.daily=s.study!.daily.slice(-35);
 if(now>=s.study!.targetEnd&&!s.study!.firstPeriod)s.study!.firstPeriod={at:now,books:marks(s.books),closed:{...s.study!.closed},daily:structuredClone(s.study!.daily)};
 s.events=s.events.slice(-200);return s;
}
