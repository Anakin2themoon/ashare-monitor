import {easternTimestamp} from './equity-reference.ts';
export const PAPER_CONFIG={mode:'paper' as const,version:1,initial:10000,perPosition:2000,maxPositions:3,maxExposure:6000,entryGap:.02,targetGap:.002,maxGap:.10,stopLoss:.01,dailyLoss:200,maxDrawdown:.05,feeRate:.0009,slippage:.0005,participation:.25,confirmations:3,confirmSpan:20000,quoteTtl:30000,cashTtl:60000,cooldown:1800000,pollMs:10000};
export type PaperQuote={asset:string;symbol:string;us:boolean;status:string;bid:number;ask:number;bidQty:number;askQty:number;bookAt:number;cash:number;cashAt:number;cashSession:string;delayed:boolean;tick:number;step:number;minQty:number;maxQty:number;minNotional:number;rulesAt:number;mark:number;markAt:number;fundingNext:number};
export type FundingPrint={symbol:string;fundingTime:number;fundingRate:number;markPrice:number};
export type PaperFrame={now:number;binanceAt:number;cashCollectedAt:number;fx:{usdPerU:number;at:number}|null;scheduleAt:number;sessions:{startTime:number;endTime:number;type:string}[];quotes:PaperQuote[];funding:FundingPrint[];historyAt:number;error?:string};
type Fill={at:number;qty:number;price:number;fee:number;reason:string};
export type PaperPosition={id:string;asset:string;symbol:string;side:'LONG'|'SHORT';openedAt:number;entryPrice:number;openedQty:number;qty:number;openFee:number;fees:number;gross:number;funding:number;fundingIds:string[];fundingNext:number;fundingExpected:number[];fundingUnresolved:boolean;limit:number;limitAt:number;closeAt:number;openAt:number;lastBook:number;lastExitBook:number;markPrice:number;markAt:number;unrealized:number;status:'OPEN'|'CLOSED';closedAt?:number;exitReason?:string;pendingExit?:string;fills:Fill[];referenceAtOpen:number};
export type PaperEvent={id:number;at:number;type:string;message:string;positionId?:string};
export type PaperCandidate={asset:string;symbol:string;side:'LONG'|'SHORT'|null;gap:number|null;bidGap:number|null;askGap:number|null;reference:number|null;confirmations:number;reasons:string[]};
export type PaperState={mode:'paper';version:1;startedAt:number;balance:number;equity:number;peak:number;day:string;dayStart:number;enabled:boolean;halted:boolean;lastTick:number;ticks:number;sequence:number;nextPosition:number;positions:PaperPosition[];events:PaperEvent[];signals:Record<string,{side:string;count:number;first:number;book:number;cash:number}>;cooldown:Record<string,number>;candidates:PaperCandidate[];window:ReturnType<typeof paperWindow>|null;feedError:string|null;deadlineBreaches:number;fundingTotal:number;feesTotal:number;stalePositions:number;config:typeof PAPER_CONFIG};
const ET=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export function easternDate(at:number){const p=Object.fromEntries(ET.formatToParts(at).map(p=>[p.type,p.value]));return {date:`${p.year}-${p.month}-${p.day}`,hour:+p.hour,minute:+p.minute};}
export function paperWindow(sessions:PaperFrame['sessions'],now:number){
 const next=sessions.filter(s=>s.type==='REGULAR'&&s.startTime>now).sort((a,b)=>a.startTime-b.startTime)[0];
 const current=sessions.find(s=>s.startTime<=now&&now<s.endTime);
 if(!next)return {canEnter:false,openAt:null,startAt:null,lastEntry:null,closeAt:null,session:current?.type??'UNKNOWN',reason:'无已核实的下一次开盘日程'};
 const et=easternDate(next.startTime),previous=new Date(Date.parse(et.date+'T12:00:00Z')-86400000).toISOString().slice(0,10);
 const start=easternTimestamp(previous+' 20:00:00'),lastEntry=next.startTime-15*60000,closeAt=next.startTime-5*60000;
 const verified=et.hour===9&&et.minute===30;
 const canEnter=verified&&start!==null&&now>=start&&now<lastEntry&&['OVERNIGHT','PRE_MARKET'].includes(current?.type??'');
 return {canEnter,openAt:next.startTime,startAt:start,lastEntry,closeAt,session:current?.type??'UNKNOWN',reason:canEnter?'隔夜/盘前入场窗口':!verified?'开盘时间不符09:30 ET，停止新开仓':'窗口外或距开盘不足15分钟'};
}
export function initialPaper(now=Date.now()):PaperState{return {mode:'paper',version:1,startedAt:now,balance:10000,equity:10000,peak:10000,day:easternDate(now).date,dayStart:10000,enabled:true,halted:false,lastTick:0,ticks:0,sequence:0,nextPosition:1,positions:[],events:[],signals:{},cooldown:{},candidates:[],window:null,feedError:null,deadlineBreaches:0,fundingTotal:0,feesTotal:0,stalePositions:0,config:{...PAPER_CONFIG}};}
function event(s:PaperState,now:number,type:string,message:string,id?:string){s.events.push({id:++s.sequence,at:now,type,message,positionId:id});s.events=s.events.slice(-150);}
const fresh=(at:number,now:number,ttl:number)=>Number.isFinite(at)&&at>0&&at<=now+2000&&now-at<=ttl;
const positive=(v:number)=>Number.isFinite(v)&&v>0;
const floor=(v:number,step:number)=>Number((Math.floor((v+step*1e-8)/step)*step).toFixed(10));
const sign=(p:PaperPosition)=>p.side==='LONG'?1:-1;
export function advancePaper(prior:PaperState,frame:PaperFrame):PaperState{
 if(prior.mode!=='paper')throw Error('Paper engine refuses non-paper state');
 const s=structuredClone(prior),now=frame.now,c=PAPER_CONFIG;
 if(!Number.isFinite(now)||now<=s.lastTick)return s;
 const previousTick=s.lastTick;s.lastTick=now;s.ticks++;s.config={...c};s.window=paperWindow(frame.sessions,now);s.feedError=frame.error??null;
 const dataFresh=fresh(frame.binanceAt,now,30000),cashOnline=fresh(frame.cashCollectedAt,now,45000),scheduleFresh=fresh(frame.scheduleAt,now,180000);
 const fx=frame.fx&&fresh(frame.fx.at,now,30000)&&frame.fx.usdPerU>=.97&&frame.fx.usdPerU<=1.03?frame.fx.usdPerU:null;
 const quotes=new Map(frame.quotes.map(q=>[q.asset,q]));
 const venueOpen=scheduleFresh&&['OVERNIGHT','PRE_MARKET','REGULAR','AFTER_MARKET'].includes(s.window.session);
 const executable=(q:PaperQuote|undefined)=>!!q&&venueOpen&&dataFresh&&q.us&&q.status==='TRADING'&&fresh(q.bookAt,now,c.quoteTtl)&&positive(q.bid)&&q.ask>q.bid&&positive(q.step)&&positive(q.tick)&&positive(q.bidQty)&&positive(q.askQty);
 // Actual published funding prints, never the premium endpoint's forecast. Reconcile late prints after a close.
 for(const p of s.positions){
  const next=quotes.get(p.asset)?.fundingNext;if(p.status==='OPEN'&&next&&next>p.openedAt&&!p.fundingExpected.includes(next))p.fundingExpected.push(next);
  for(const h of frame.funding){
   if(h.symbol!==p.symbol||!fresh(frame.historyAt,now,180000)||!positive(h.markPrice)||!Number.isFinite(h.fundingRate)||Math.abs(h.fundingRate)>.1||h.fundingTime<=p.openedAt||h.fundingTime>now||(p.closedAt!==undefined&&h.fundingTime>p.closedAt))continue;
   const key=String(h.fundingTime);if(p.fundingIds.includes(key))continue;
   const qty=p.openedQty-p.fills.filter(f=>f.at<h.fundingTime).reduce((a,f)=>a+f.qty,0);
   const amount=-sign(p)*Math.max(0,qty)*h.markPrice*h.fundingRate;
   p.funding+=amount;s.balance+=amount;s.fundingTotal+=amount;p.fundingIds.push(key);event(s,now,'FUNDING',`${p.symbol}已公布资金费 ${amount.toFixed(4)} U`,p.id);
  }
  p.fundingUnresolved=p.fundingExpected.some(t=>t>p.openedAt&&t<=(p.closedAt??now)&&!p.fundingIds.includes(String(t)));
 }
 const markEquity=()=>{
  s.stalePositions=0;let pnl=0;
  for(const p of s.positions.filter(p=>p.status==='OPEN')){const q=quotes.get(p.asset);if(executable(q)){p.markPrice=p.side==='LONG'?q!.bid:q!.ask;p.markAt=q!.bookAt;p.unrealized=sign(p)*p.qty*(p.markPrice-p.entryPrice)-p.qty*p.markPrice*c.feeRate;}else s.stalePositions++;pnl+=p.unrealized;}
  s.equity=s.balance+pnl;s.peak=Math.max(s.peak,s.equity);
 };
 markEquity();const day=easternDate(now).date;
 if(day!==s.day){s.day=day;s.dayStart=s.equity;}
 const dailyStop=s.dayStart-s.equity>=c.dailyLoss,drawdown=s.peak>0&&(s.peak-s.equity)/s.peak>=c.maxDrawdown;
 if(drawdown&&!s.halted){s.halted=true;event(s,now,'HALT','账户峰值回撤达到5%，停止新开仓并尝试退出');}
 for(const p of s.positions.filter(p=>p.status==='OPEN')){
  if(s.window.openAt&&s.window.closeAt&&s.window.openAt<p.openAt){p.openAt=s.window.openAt;p.closeAt=Math.min(p.closeAt,s.window.closeAt);}
  const q=quotes.get(p.asset),bookOK=executable(q);
  const staleRisk=previousTick>0&&now-previousTick>60000||!dataFresh;
  const cashOK=q&&cashOnline&&fx&&fresh(q.cashAt,now,c.cashTtl)&&positive(q.cash)&&!q.delayed;
  const exitPrice=bookOK?(p.side==='LONG'?q!.bid:q!.ask):p.markPrice;
  const stopped=positive(exitPrice)&&sign(p)*(exitPrice/p.entryPrice-1)<=-c.stopLoss;
  const sessionExit=['REGULAR','AFTER_MARKET'].includes(s.window.session);
  const reason=p.pendingExit??(now>=p.closeAt?'开盘前强制退出':sessionExit?'常规盘已开始，立即退出':!s.enabled?'模拟账户暂停退出':s.halted||dailyStop?'账户风控退出':stopped?'单仓1%止损':staleRisk?'行情中断/调度延迟退出':!scheduleFresh?'交易日程失效退出':!cashOK?'正股或汇率失效退出':null);
  if(reason&&!p.pendingExit){p.pendingExit=reason;event(s,now,'EXIT_REQUESTED',reason,p.id);}
  if((now>=p.openAt||sessionExit)&&!p.exitReason?.includes('超时')){s.deadlineBreaches++;p.exitReason='超时未平仓';event(s,now,'DEADLINE_BREACH','已到美股开盘仍有仓位，不伪造成交',p.id);}
  if(!bookOK||q!.bookAt<=p.lastExitBook)continue;
  // Resting limits only fill on a subsequent quote that trades through by at least one tick.
  const through=p.side==='LONG'?q!.bid>=p.limit+q!.tick:q!.ask<=p.limit-q!.tick;
  const limitFill=!p.pendingExit&&now>p.limitAt&&q!.bookAt>p.openedAt&&through;
  if(p.pendingExit||limitFill){
   const visible=(p.side==='LONG'?q!.bidQty:q!.askQty)*c.participation;
   const qty=Math.min(p.qty,floor(visible,q!.step));if(qty<=0)continue;
   const price=limitFill?p.limit:exitPrice*(p.side==='LONG'?1-c.slippage:1+c.slippage);
   const fee=qty*price*c.feeRate,gross=sign(p)*qty*(price-p.entryPrice);
   p.qty=Number((p.qty-qty).toFixed(10));p.fees+=fee;p.gross+=gross;s.balance+=gross-fee;s.feesTotal+=fee;p.lastExitBook=q!.bookAt;
   p.fills.push({at:now,qty,price,fee,reason:p.pendingExit??'收敛限价成交'});
   if(p.qty<q!.step/2){p.qty=0;p.status='CLOSED';p.closedAt=now;p.exitReason=p.pendingExit??'收敛限价成交';s.cooldown[p.asset]=now+c.cooldown;event(s,now,'CLOSE',`${p.symbol} ${p.exitReason}；净额 ${(p.gross-p.fees+p.funding).toFixed(4)} U`,p.id);}
   else event(s,now,'PARTIAL_CLOSE',`${p.symbol}减仓 ${qty}，剩余 ${p.qty}`,p.id);
   continue;
  }
  if(cashOK&&now-p.limitAt>=30000&&scheduleFresh){
   const ref=q!.cash/fx!,target=ref*(p.side==='LONG'?1-c.targetGap:1+c.targetGap);
   const next= p.side==='LONG'?Math.ceil(target/q!.tick)*q!.tick:floor(target,q!.tick);
   if(Math.abs(next-p.limit)>=q!.tick*.9){p.limit=next;p.limitAt=now;event(s,now,'LIMIT_REPLACED',`只减仓限价重挂 ${next.toFixed(6)}`,p.id);}
  }
 }
 markEquity();s.candidates=[];
 for(const q of frame.quotes){
  const reasons:string[]=[];let side:PaperCandidate['side']=null,gap:number|null=null,ref:number|null=null;
  if(!s.enabled||s.halted)reasons.push('模拟账户已暂停/熔断');if(dailyStop||s.dayStart-s.equity>=c.dailyLoss)reasons.push('当日亏损达到200U');
  if(!s.window.canEnter)reasons.push(s.window.reason);if(!scheduleFresh)reasons.push('平台交易日程过期/缺失');
  if(!executable(q))reasons.push('合约身份/盘口/交易状态待核或过期');if(!fresh(q.rulesAt,now,180000))reasons.push('合约规格过期');
  if(positive(q.bid)&&q.ask/q.bid-1>.0025)reasons.push('盘口买卖价差超过25bps');
  if(!cashOnline||!fresh(q.cashAt,now,c.cashTtl)||!positive(q.cash)||q.delayed)reasons.push('正股成交参考过期/缺失/延迟');
  const expected=s.window.session==='PRE_MARKET'?'美股盘前':'美股夜盘';if(q.cashSession!==expected)reasons.push('正股参考不属于当前盘前/夜盘时段');
  if(Math.abs(q.cashAt-q.bookAt)>30000)reasons.push('两腿源时间差超过30秒');if(!fx)reasons.push('USDT/USD指数缺失、过期或脱锚');
  if(fx&&positive(q.cash)){ref=q.cash/fx;const premium=q.bid/ref-1,discount=q.ask/ref-1;
   if(premium-c.entryGap>1e-10){side='SHORT';gap=premium;}else if(-discount-c.entryGap>1e-10){side='LONG';gap=discount;}else reasons.push('可成交侧价差未严格超过2%');
   if(gap!==null&&Math.abs(gap)>c.maxGap)reasons.push('偏离超过10%，疑似映射/行情异常');
  }
  if(!fresh(frame.historyAt,now,180000))reasons.push('已结算资金费历史源缺失');
  if(!positive(q.fundingNext)||q.fundingNext<=now||q.fundingNext-now<120000)reasons.push('资金费结算时间缺失/已过/距结算不足2分钟');
  if(s.positions.some(p=>p.asset===q.asset&&p.status==='OPEN'))reasons.push('已有同标的仓位');if((s.cooldown[q.asset]??0)>now)reasons.push('平仓后冷却30分钟');
  const open=s.positions.filter(p=>p.status==='OPEN'),exposure=open.reduce((a,p)=>a+p.qty*p.entryPrice,0);
  if(open.length>=c.maxPositions||exposure+c.perPosition>Math.min(c.maxExposure,s.equity*.65))reasons.push('仓位数量/总敞口上限');
  if(!positive(q.step)||!positive(q.tick)||q.maxQty<=0)reasons.push('价格/数量过滤规则无效');
  const entry=(side==='LONG'?q.ask*(1+c.slippage):q.bid*(1-c.slippage)),qty=positive(q.step)&&positive(entry)?floor(c.perPosition/entry,q.step):0;
  const visible=(side==='LONG'?q.askQty:q.bidQty)*c.participation;
  if(qty<=0||qty<q.minQty||qty>q.maxQty||qty*entry<q.minNotional||qty>visible)reasons.push('2000U规模或25%可见深度/下单限额不足');
  if(s.balance-exposure<qty*entry*(1+c.feeRate))reasons.push('模拟可用资金不足');
  const priorSignal=s.signals[q.asset];let confirmation=0;
  if(!reasons.length&&side){
   if(!priorSignal||priorSignal.side!==side||now-priorSignal.first>120000)s.signals[q.asset]={side,count:1,first:now,book:q.bookAt,cash:q.cashAt};
   else if(q.bookAt>priorSignal.book&&q.cashAt>priorSignal.cash){priorSignal.count++;priorSignal.book=q.bookAt;priorSignal.cash=q.cashAt;}
   confirmation=s.signals[q.asset].count;
  }else delete s.signals[q.asset];
  const candidate={asset:q.asset,symbol:q.symbol,side,gap,bidGap:ref&&positive(q.bid)?q.bid/ref-1:null,askGap:ref&&positive(q.ask)?q.ask/ref-1:null,reference:ref,confirmations:confirmation,reasons};s.candidates.push(candidate);
  const signal=s.signals[q.asset];if(reasons.length||!side||!ref||!signal||signal.count<c.confirmations||now-signal.first<c.confirmSpan)continue;
  const target=ref*(side==='LONG'?1-c.targetGap:1+c.targetGap),limit=side==='LONG'?Math.ceil(target/q.tick)*q.tick:floor(target,q.tick);
  const fee=qty*entry*c.feeRate,id='paper-'+String(s.nextPosition++).padStart(7,'0');
  const p:PaperPosition={id,asset:q.asset,symbol:q.symbol,side,openedAt:now,entryPrice:entry,openedQty:qty,qty,openFee:fee,fees:fee,gross:0,funding:0,fundingIds:[],fundingNext:q.fundingNext,fundingExpected:[q.fundingNext],fundingUnresolved:false,limit,limitAt:now,closeAt:s.window.closeAt!,openAt:s.window.openAt!,lastBook:q.bookAt,lastExitBook:q.bookAt,markPrice:side==='LONG'?q.bid:q.ask,markAt:q.bookAt,unrealized:0,status:'OPEN',fills:[],referenceAtOpen:ref};
  s.balance-=fee;s.feesTotal+=fee;s.positions.push(p);delete s.signals[q.asset];
  event(s,now,'OPEN',`${q.symbol} ${side} 模拟IOC开仓 ${qty} @ ${entry.toFixed(6)}`,id);event(s,now,'LIMIT_PLACED',`立即挂只减仓收敛限价 ${limit.toFixed(6)}；截止 ${new Date(p.closeAt).toISOString()}`,id);
 }
 markEquity();s.candidates.sort((a,b)=>a.reasons.length-b.reasons.length||Math.abs(b.gap??0)-Math.abs(a.gap??0));
 return s;
}
