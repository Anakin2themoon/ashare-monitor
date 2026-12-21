import {DATA_POLICY} from '../scripts/data-policy.mjs';
import {tradingFee} from '../scripts/trading-fees.mjs';
import {calculateCrossVenuePairs,latestCrossBook,type CrossVenuePair} from './cross-venue-engine';
import {crossAssessment} from './cross-opportunities';
import {fundingDepth} from './funding-depth';
import {DEFAULT_SETTINGS,type Market,type Snapshot} from './market-types';
import {monitorScope} from './monitor-scope';
import {vwap} from './spread-engine';

export const REPLAY_VERSION='paired-carry-v1';
export const REPLAY_SETTINGS={...DEFAULT_SETTINGS,budget:500,holdHours:8};
export const REPLAY_CAPITAL=10_000;
export const MAX_REPLAY_FRAMES=600;
const HOUR=3_600_000;
const WAIT=120_000;

export type FundingEvidence={
 marketId:string;
 time:number;
 observedAt:number;
 kind:'regular'|'special';
 rate:number;
 basis:number;
 fx?:Snapshot['fx'];
};
export type ReplayInput={
 version:typeof REPLAY_VERSION;
 source:'example'|'recorded';
 asset:string;
 asOf:number;
 frames:Snapshot[];
 settlements:FundingEvidence[];
};
type Fill={
 marketId:string;
 venue:Market['venue'];
 quote:Market['quote'];
 stage:'open'|'close';
 side:'buy'|'sell';
 shares:number;
 price:number;
 feeRate:number;
 feeEstimated:boolean;
 feeFX:number;
 sourceTime:number;
 at:number;
};
type Posting={key:string;marketId:string;at:number;kind:'fee'|'price'|'funding';native:number;quote:Market['quote'];fx:number;amount:number};
type Outcome={
 state:'data'|'no-signal'|'entry'|'exit'|'settlement'|'reconciled';
 reason:string;
 signalAt?:number;
 estimatedStress?:number;
 fills:Fill[];
 postings:Posting[];
 pending:string[];
 reconciliation?:{price:number;fees:number;funding:number;net:number;equity:number;ledgerEquity:number;difference:number};
};

const positive=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value)&&value>0;
const timestamp=(value:unknown):value is number=>positive(value)&&Number.isSafeInteger(value);
const availableAt=(at:unknown,now:number,ttl:number)=>timestamp(at)&&at<=now&&now-at<=ttl;
const keyOf=(marketId:string,time:number)=>marketId+'@'+time;

export function replayFrame(snapshot:Snapshot,asset:string,observedAt=snapshot.at):Snapshot {
 // Copy the original clocks and only the two contracts needed for this session.
 return {...snapshot,at:Math.max(snapshot.at,observedAt),assets:snapshot.assets.filter(a=>a.id===asset),aquotes:{},
  markets:snapshot.markets.filter(m=>m.asset===asset&&(m.venue==='Binance'||m.venue==='trade.xyz'))};
}

export function parseReplayInput(input:unknown,clock=Date.now()):ReplayInput{
 const v=input as ReplayInput;
 if(!v||v.version!==REPLAY_VERSION||!['recorded','example'].includes(v.source)||typeof v.asset!=='string'||!/^[A-Z0-9][A-Z0-9.-]{0,19}$/.test(v.asset)
   ||!timestamp(v.asOf)||v.asOf>clock||!Array.isArray(v.frames)||v.frames.length>MAX_REPLAY_FRAMES
   ||!Array.isArray(v.settlements)||v.settlements.length>64)throw Error('回放文件版本、记录日期或数据大小不符');
 const levels=(l:unknown)=>Array.isArray(l)&&l.length<=150&&l.every(x=>x&&positive(x.price)&&positive(x.shares));
 let previous=0;
 for(const frame of v.frames){
  if(!frame||!timestamp(frame.at)||frame.at<=previous||frame.at>v.asOf||!Array.isArray(frame.assets)||frame.assets.length!==1
   ||frame.assets[0]?.id!==v.asset||!Array.isArray(frame.markets)||frame.markets.length>2||!Array.isArray(frame.health))
   throw Error('快照须为同一标的，按可用时间排序且无重复');
  if(new Set(frame.markets.map(m=>m?.venue)).size!==frame.markets.length
   ||frame.markets.some(m=>!m||m.asset!==v.asset||!['Binance','trade.xyz'].includes(m.venue)||m.id!==m.venue+':'+m.symbol
    ||!levels(m.bids)||!levels(m.asks)||m.researchBook&&(!levels(m.researchBook.bids)||!levels(m.researchBook.asks))))
   throw Error('合约身份、盘口或深度格式有误');
  previous=frame.at;
 }
 const ids=new Set<string>();
 for(const row of v.settlements){
  if(!row||typeof row.marketId!=='string'||!timestamp(row.time)||!timestamp(row.observedAt)||row.observedAt<row.time||row.observedAt>v.asOf
   ||!['regular','special'].includes(row.kind)||!Number.isFinite(row.rate)||Math.abs(row.rate)>.1||!positive(row.basis))
   throw Error('结算证据的时间、费率或计费价格异常');
  const id=keyOf(row.marketId,row.time)+'/'+row.kind;
  if(ids.has(id))throw Error('结算证据重复 '+id);
  ids.add(id);
 }
 return v;
}

function conversion(m:Market,fx:Snapshot['fx']|undefined,now:number,credit:boolean){
 if(m.quote==='USDT')return 1;
 if(!fx||fx.referenceOnly||!availableAt(fx.sourceTime,now,DATA_POLICY.fxTtlMs)
   ||!availableAt(fx.receivedAt,now,DATA_POLICY.fxTtlMs)||!positive(fx.bid)||!positive(fx.ask)||fx.ask<fx.bid)return null;
 return credit?fx.bid:fx.ask;
}

function simulatedFills(frame:Snapshot,pair:CrossVenuePair,stage:Fill['stage'],earliest:number):Fill[]|null{
 const scoped=monitorScope(frame);
 const fills:Fill[]=[];
 for(const [marketId,long] of [[pair.buy.id,true],[pair.sell.id,false]] as const){
  const quote=scoped.markets.find(x=>x.id===marketId);
  if(!quote)return null;
  const m=latestCrossBook(quote,frame.at);
  const buy=stage==='open'?long:!long;
  const depth=fundingDepth(m,frame,frame.at,REPLAY_SETTINGS.budget);
  const feeFX=conversion(m,frame.fx,frame.at,false);
  if(!depth.trusted||!positive(depth.mid)||feeFX===null||!availableAt(m.sourceTime,frame.at,DATA_POLICY.quoteTtlMs)
   ||m.sourceTime!<=earliest||!availableAt(m.receivedAt,frame.at,DATA_POLICY.quoteTtlMs))return null;
  const step=m.quantityStep;
  if(!positive(step)||Math.abs(pair.shares/step-Math.round(pair.shares/step))>1e-5
   ||pair.shares<(m.minShares??0)||pair.shares>(m.maxShares??Infinity))return null;
  const bound=depth.mid*(buy?1.005:.995);
  const levels=(buy?m.asks:m.bids).filter(l=>buy?l.price<=bound:l.price>=bound);
  const price=vwap(levels,pair.shares);
  if(!positive(price)||pair.shares*price<(m.minNotional??0))return null;
  if(stage==='open'&&pair.shares*price*feeFX>REPLAY_SETTINGS.budget+1e-8)return null;
  const fee=tradingFee(m,REPLAY_SETTINGS.feeBps/10_000);
  fills.push({marketId,venue:m.venue,quote:m.quote,stage,side:buy?'buy':'sell',shares:pair.shares,price,
   feeRate:fee.rate,feeEstimated:fee.estimated,feeFX,sourceTime:m.sourceTime!,at:frame.at});
 }
 return Math.abs(fills[0].sourceTime-fills[1].sourceTime)<=5000?fills:null;
}

function qualify(frame:Snapshot){
 return calculateCrossVenuePairs(monitorScope(frame),REPLAY_SETTINGS,frame.at,'visible50')
  .filter(p=>[p.buy,p.sell].every(m=>availableAt(m.receivedAt,frame.at,DATA_POLICY.quoteTtlMs))
   &&conversion(p.buy,frame.fx,frame.at,false)!==null&&conversion(p.sell,frame.fx,frame.at,false)!==null);
}

export function spreadReplayReadiness(frame:Snapshot){
 const assessments=qualify(frame).map(pair=>crossAssessment(pair,'carry'));
 return {ready:assessments.some(a=>a.valid),eligible:assessments.some(a=>a.stressPositive)};
}

function feeOn(fill:Fill):Posting {
 const native=-fill.shares*fill.price*fill.feeRate;
 return {key:fill.marketId+'/'+fill.stage+'/fee',marketId:fill.marketId,at:fill.at,kind:'fee',
  native,quote:fill.quote,fx:fill.feeFX,amount:native*fill.feeFX};
}

export function reconcileReplay(fills:Fill[],postings:Posting[],evidence:FundingEvidence[]){
 const positions=new Map<string,Fill>();
 let price=0,fees=0,funding=0;
 const issues:string[]=[];
 const closeEnough=(a:number,b:number)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-8;
 if(new Set(postings.map(row=>row.key)).size!==postings.length)issues.push('账本分录重复');
 for(const fill of fills){
  const charge=fill.shares*fill.price*fill.feeRate*fill.feeFX;
  fees+=charge;
  const row=postings.find(p=>p.key===fill.marketId+'/'+fill.stage+'/fee'&&p.kind==='fee');
  if(!row||!closeEnough(row.amount,-charge))issues.push('手续费不符 · '+fill.marketId+' / '+fill.stage);
  if(fill.stage==='open'){
   if(positions.has(fill.marketId))issues.push('开仓重复 · '+fill.marketId);
   positions.set(fill.marketId,fill);
   continue;
  }
  const opening=positions.get(fill.marketId),booked=postings.find(p=>p.key===fill.marketId+'/price'&&p.kind==='price');
  if(!opening||opening.shares!==fill.shares||opening.side===fill.side||!booked){
   issues.push('开平仓数量或方向不匹配 · '+fill.marketId);
   continue;
  }
  const pnl=(fill.price*fill.shares-opening.price*opening.shares)*(opening.side==='buy'?1:-1);
  price+=pnl*booked.fx;
  if(!closeEnough(booked.amount,pnl*booked.fx))issues.push('价格损益不符 · '+fill.marketId);
  for(const event of evidence.filter(e=>e.marketId===fill.marketId&&e.kind==='regular'&&e.time>opening.at&&e.time<=fill.at)){
   const row=postings.find(p=>p.key===keyOf(event.marketId,event.time)&&p.kind==='funding');
   const expected=event.basis*event.rate*opening.shares*(opening.side==='buy'?-1:1);
   if(!row||!closeEnough(row.amount,expected*row.fx))issues.push('资金费不符 · '+keyOf(event.marketId,event.time));
   if(row)funding+=expected*row.fx;
  }
  positions.delete(fill.marketId);
 }
 if(positions.size)issues.push('存在未平模拟持仓');
 const net=price-fees+funding,equity=REPLAY_CAPITAL+net;
 const ledgerEquity=postings.reduce((sum,p)=>sum+p.amount,REPLAY_CAPITAL);
 const difference=ledgerEquity-equity;
 if(!closeEnough(ledgerEquity,equity))issues.push('期末权益与分录余额不符');
 return {price,fees,funding,net,equity,ledgerEquity,difference,issues};
}

export function replaySpread(input:ReplayInput):Outcome{
 const output:Outcome={state:'data',reason:'等待信号日双所盘口、费率与带源时间的汇率',fills:[],postings:[],pending:[]};
 const [signal,...later]=input.frames;
 if(!signal)return output;
 output.signalAt=signal.at;
 const candidates=qualify(signal);
 const eligible=candidates.filter(p=>crossAssessment(p,'carry').stressPositive)
  .sort((a,b)=>b.stressCarryNet!-a.stressCarryNet!||a.id.localeCompare(b.id));
 const intent=eligible[0];
 if(!intent){
  const hasInputs=candidates.some(p=>crossAssessment(p,'carry').valid);
  return {...output,state:hasInputs?'no-signal':'data',reason:hasInputs?'资金费收款减半后未覆盖成本和预留':candidates[0]?.reasons[0]??output.reason};
 }
 output.estimatedStress=intent.stressCarryNet!;
 const entryLimit=signal.at+WAIT;
 // Reapply the hypothesis within the entry window, with original direction and quantity.
 let open:Fill[]|null=null,entryPair:CrossVenuePair|undefined;
 for(const frame of later){
  if(frame.at>entryLimit)break;
  const next=qualify(frame).find(p=>p.id===intent.id&&p.shares+1e-8>=intent.shares&&crossAssessment(p,'carry').stressPositive);
  if(!next)continue;
  open=simulatedFills(frame,intent,'open',signal.at);
  if(open){entryPair=next;break;}
 }
 if(!open||!entryPair)return {...output,state:'entry',reason:input.asOf>=entryLimit?'信号过期，未取得可撮合的双所后续快照':'等待信号后两分钟内的双所新报价'};
 output.fills.push(...open);
 output.postings.push(...open.map(feeOn));
 const exitDue=open[0].at+REPLAY_SETTINGS.holdHours*HOUR;
 let closing:Snapshot|undefined,close:Fill[]|null=null;
 for(const frame of later){
  if(frame.at<exitDue)continue;
  // If the due window fails, the simulation remains open and awaits the next valid pair.
  close=simulatedFills(frame,intent,'close',exitDue-1);
  if(close){closing=frame;break;}
 }
 if(!close||!closing)return {...output,state:'exit',reason:input.asOf<exitDue?'等待持有满八小时':'到期平仓未获双边深度，仍有两腿敞口'};
 for(const [i,fill] of close.entries()){
  const entry=open[i],m=i===0?entryPair.buy:entryPair.sell;
  const priceNative=fill.shares*(fill.price-entry.price)*(entry.side==='buy'?1:-1);
  const priceFX=conversion(m,closing.fx,closing.at,priceNative>=0)!;
  output.postings.push(feeOn(fill),{key:fill.marketId+'/price',marketId:fill.marketId,at:fill.at,kind:'price',
   native:priceNative,quote:fill.quote,fx:priceFX,amount:priceNative*priceFX});
  const interval=(m.fundingHours??0)*HOUR;
  if(![1,2,4,8].includes(m.fundingHours??0)||!timestamp(m.fundingNext)||m.fundingNext<=entry.at){
   output.pending.push(fill.marketId+' 结算时钟缺失');continue;
  }
  const actual=input.settlements.filter(s=>s.marketId===fill.marketId&&s.time>entry.at&&s.time<=fill.at);
  if(actual.some(s=>s.kind==='special'||(s.time-m.fundingNext!)%interval!==0||s.time<m.fundingNext!)){
   output.pending.push(fill.marketId+' 存在特殊资金费或日程变化');continue;
  }
  if(fill.at-entry.at>48*HOUR){output.pending.push(fill.marketId+' 持仓超过策略结算复核窗口');continue;}
  for(let time=m.fundingNext;time<=fill.at;time+=interval){
   const settlement=actual.find(s=>s.time===time);
   const native=settlement?entry.shares*settlement.basis*settlement.rate*(entry.side==='buy'?-1:1):0;
   const fx=settlement?conversion(m,settlement.fx,time,native>=0):null;
   if(!settlement||fx===null){output.pending.push(keyOf(fill.marketId,time));continue;}
   output.postings.push({key:keyOf(fill.marketId,time),marketId:fill.marketId,at:time,kind:'funding',
    native,quote:fill.quote,fx,amount:native*fx});
  }
 }
 output.fills.push(...close);
 output.postings.sort((a,b)=>a.at-b.at||a.key.localeCompare(b.key));
 if(output.pending.length)return {...output,state:'settlement',reason:'双腿模拟退出，仍有结算证据或结算汇率待核'};
 const reconciliation=reconcileReplay(output.fills,output.postings,input.settlements);
 if(reconciliation.issues.length)return {...output,state:'settlement',reason:'模拟账本对账失败',pending:reconciliation.issues};
 return {...output,state:'reconciled',reason:'成交、手续费、结算与期末权益核对一致',reconciliation};
}
