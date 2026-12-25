import {calendars,dayStatus} from './market-calendars.mjs';
import {applyChange,changesFor} from './index-changes.mjs';
const ny = new Intl.DateTimeFormat('sv-SE', {
 timeZone:'America/New_York', year:'numeric', month:'2-digit', day:'2-digit',
 hour:'2-digit',minute:'2-digit',hourCycle:'h23',
});
// The collector also checks Longbridge's trading-day list.
const shift=(date,n)=>new Date(Date.parse(date+'T12:00Z')+86400000*n).toISOString().slice(0,10);
const early=calendars.US.half;
// Research months reach back before the calendar, so an unreviewed weekday counts as open here.
const trading=date=>!['weekend','holiday'].includes(dayStatus('US',date));
export function isPartialMonth(date){
 let next=shift(date,1);
 while(!trading(next))next=shift(next,1);
 return next.slice(0,7)===date.slice(0,7);
}
export function closedDay(now=Date.now()){
 const [date,time]=ny.format(now).split(' ');
 let d=time<(early.has(date)?'13:00':'16:00')?shift(date,-1):date;
 while(!trading(d))d=shift(d,-1);
 return d;
}

export const anchor='2026-11-27';
// Cash effective dates per SEC 0000876661-26-000979 and Nasdaq Trader ECA2026-890.
export const mergers=[
 {ticker:'AES',cash:15,exit:'2026-12-02'},
 {ticker:'TECH',cash:73,exit:'2026-12-02'},
];
export function validateCloses(data, now=Date.now(), symbols=[]){
 const {dates,prices,observedAt}=data;
 if(!Array.isArray(dates)||dates.length<2||dates.length>400||dates[0]!==anchor||
    !Number.isSafeInteger(observedAt)||observedAt>now||dates.at(-1)>closedDay(observedAt))throw Error('日线时间异常');
 let expected=anchor;
 for(const date of dates){
  if(date!==expected)throw Error('交易日缺失或错序 · '+date);
  do expected=shift(expected,1);while(!trading(expected));
 }
 if(!prices||!prices.SPY||!prices.QQQ||symbols.some(t=>!Object.hasOwn(prices,t))||
    (symbols.length&&Object.keys(prices).length!==symbols.length))throw Error('日线股票池不完整');
 for(const [ticker,values] of Object.entries(prices)){
  const merger=mergers.find(m=>m.ticker===ticker);
  if(!/^[A-Z][A-Z.-]{0,10}$/.test(ticker)||!Array.isArray(values)||values.length!==dates.length||
    values.some((v,i)=>merger&&dates[i]>=merger.exit?v!==null:!Number.isFinite(v)||v<=0))throw Error('日线价格缺失 · '+ticker);
 }
 return dates.at(-1);
}

// Chain forward-adjusted returns at the common close. Never rewrite history,
// add delisted securities back, or apply a later membership list retrospectively.
// history holds earlier closes of index additions the snapshot does not price.
export function extendCloses(base, daily, now=Date.now(), history={}){
 const end=validateCloses(daily,now);
 const last=base.dates.at(-1), start=daily.dates.indexOf(last);
 if(end<=last)return base;
 if(start<0)throw Error('快照与日线没有共同收盘日');
 const dates=daily.dates.slice(start+1);
 const members=base.membership.at(-1);
 const prices=new Map(base.prices);
 function chain(ticker,values){
  const column=daily.prices[ticker];
  if(!column)throw Error('缺少续接价格 · '+ticker);
  const scale=values.at(-1)/column[start];
  const out=new Float64Array(values.length+dates.length);
  out.set(values);
  for(let i=0;i<dates.length;i++)out[values.length+i]=(column[start+1+i]??NaN)*scale;
  return out;
 }
 for(const ticker of members){
  const values=base.prices.get(ticker);
  if(values?.at(-1)>0)prices.set(ticker,chain(ticker,values));
 }
 const benchmark=base.universe==='SP500'?'SPY':'QQQ';
 const qqq=chain(benchmark,base.qqq);
 const membership=base.membership.concat(dates.map(()=>members));
 const cashExits=new Map(base.cashExits??[]);
 for(const {ticker,cash,exit} of mergers){
  if(base.universe!=='SP500'||!members.has(ticker)||!dates.includes(exit))continue;
  const day=base.dates.length+dates.indexOf(exit);
  if(!cashExits.has(day))cashExits.set(day,new Map());
  cashExits.get(day).set(ticker,cash*base.prices.get(ticker).at(-1)/daily.prices[ticker][start]);
 }
 // Changes up to the snapshot date are already in the snapshot.
 for(const change of changesFor(base.universe==='SP500'?'SP500':'NDX100')){
  if(change.effective<=last)continue;
  const offset=dates.findIndex(date=>date>=change.effective);
  if(offset<0)continue;
  const index=base.dates.length+offset;
  membership.fill(applyChange(membership[index],change),index);
  for(const ticker of change.added){
   if(prices.get(ticker)?.length===membership.length)continue;
   const earlier=history[ticker];
   const known=prices.get(ticker)?.at(-1)>0?prices.get(ticker):Float64Array.from(base.dates,date=>earlier?.get(date)??NaN);
   if(known.at(-1)>0){prices.set(ticker,chain(ticker,known));continue;}
   if(!daily.prices[ticker])throw Error('缺少续接价格 · '+ticker);
   const column=new Float64Array(membership.length).fill(NaN);
   column.set(daily.prices[ticker].slice(start+1),base.dates.length);
   prices.set(ticker,column);
  }
 }
 return {...base,prices,qqq,dates:base.dates.concat(dates),membership,cashExits};
}

export function livePrice(row,collectedAt,now=Date.now()){
 if(!Number.isSafeInteger(collectedAt)||collectedAt>now||now-collectedAt>90000)return null;
 const candidates=[];
 for(const [quote,label] of [[row,'盘中'],[row?.pre_market_quote,'盘前'],[row?.post_market_quote,'盘后'],[row?.overnight_quote,'夜盘']]){
  if(!quote||!/(Z|[+-]\d\d:\d\d)$/.test(quote.timestamp))continue;
  const ts=Date.parse(quote.timestamp),price=Number(quote.last_done);
  if(!(ts>0&&ts<=collectedAt&&now-ts<=150000&&Number.isFinite(price)&&price>0))continue;
  const [date,time]=ny.format(ts).split(' ');
  const close=early.has(date)?'13:00':'16:00';
  const session=time<'04:00'||time>='20:00'?'夜盘':time<'09:30'?'盘前':time<close?'盘中':'盘后';
  if(session!==label||!trading(time>='20:00'?shift(date,1):date))continue;
  candidates.push({ts,price,label});
 }
 return candidates.sort((a,b)=>b.ts-a.ts)[0]??null;
}
