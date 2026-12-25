import type {Security,AQuote,Market} from './market-types.ts';
import {easternTimestamp} from './equity-reference.ts';
import {dayStatus,isTradingDay} from '../public/market-calendars.mjs';
const DAY=86400000,MIN=60000;
// Unknown calendar periods fail closed.
const reviewedFrom='2026-10-08';
const date=(t:number,zone:string)=>new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(t));
const move=(d:string,n:number)=>new Date(Date.parse(d+'T12:00:00Z')+n*DAY).toISOString().slice(0,10);
export function closedWindow(a:Security,now:number):{closeAt:number;exitAt:number;reason:string|null}{
 const us=a.region==='US',hk=a.currency==='HKD'||a.region==='HK',zone=us?'America/New_York':'Asia/Shanghai',today=date(now,zone);
 const denied=(reason:string)=>({closeAt:0,exitAt:0,reason});
 const market=us?'US':hk?'HK':'CN',trading=(d:string)=>isTradingDay(market,d),half=(d:string)=>dayStatus(market,d)==='half';
 if(today<reviewedFrom||dayStatus(market,today)==='unknown')return denied('交易日历超出已核实范围，停止价差新仓');
 const wall=(d:string,time:string)=>us?easternTimestamp(d+' '+time)!:Date.parse(d+'T'+time+'+08:00');
 if(us){
  // Conservative weekend only: never infer absence of overnight liquidity on weekday holidays.
  const day=new Date(today+'T12:00:00Z').getUTCDay(),friday=move(today,day===0?-2:5-day);
  const closeAt=wall(friday,half(friday)?'17:00:00':'20:00:00'),exitAt=wall(move(friday,2),'19:50:00');
  if(!trading(friday)||now<closeAt+10*MIN||now>=exitAt)return denied('美股仅核实周末全时段休市窗口；盘前/盘后/夜盘不入场');
  return {closeAt,exitAt,reason:null};
 }
 const close=(d:string)=>wall(d,hk?(half(d)?'12:10:00':'16:10:00'):'15:00:00');
 let last=today;for(let i=0;i<15&&(!trading(last)||now<close(last)+10*MIN);i++)last=move(last,-1);
 let next=move(last,1);for(let i=0;i<15&&!trading(next);i++)next=move(next,1);
 const closeAt=close(last),exitAt=wall(next,'09:20:00');
 if(!trading(next))return denied('下一交易日超出已核实日历，停止价差新仓');
 if(last<reviewedFrom||now<closeAt+10*MIN||now>=exitAt)return denied('正股开市/午休或开盘前退出窗口，禁止价差新仓');
 return {closeAt,exitAt,reason:null};
}
export function closeAnchor(a:Security,q:AQuote|undefined,now:number){
 const w=closedWindow(a,now);if(w.reason)return w;
 const tolerance=a.region==='US'?10*MIN:a.currency==='HKD'||a.region==='HK'?15*MIN:2*MIN;
 if(!q||q.delayed||!Number.isFinite(q.price)||q.price<=0||q.sourceTime<w.closeAt-tolerance||q.sourceTime>w.closeAt+MIN||q.sourceTime>now||!Number.isFinite(q.receivedAt)||q.receivedAt>now+5000||now-q.receivedAt>150000)return {...w,reason:'最近收盘锚缺失、延迟、日期不符或读取过期'};
 return w;
}
export function nativeTarget(m:Market,price:number,long:boolean):number|null{
 let tick=m.priceTick;
 if(m.venue==='trade.xyz'&&m.quantityStep){const decimals=Math.round(-Math.log10(m.quantityStep));tick=Math.max(10**-(6-decimals),10**(Math.floor(Math.log10(price))-4));}
 if(!tick||!Number.isFinite(tick)||tick<=0||!Number.isFinite(price)||price<=0)return null;
 const n=price/tick,target=Number(((long?Math.ceil(n-1e-9):Math.floor(n+1e-9))*tick).toPrecision(14));return target>0?target:null;
}
