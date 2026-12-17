const ny = new Intl.DateTimeFormat('sv-SE', {
 timeZone:'America/New_York', year:'numeric', month:'2-digit', day:'2-digit',
 hour:'2-digit',minute:'2-digit',hourCycle:'h23',
});
// NYSE cash calendar. The collector also checks Longbridge's trading-day list.
const holidays = new Set(('2026-01-01 2026-01-19 2026-02-16 2026-04-03 2026-05-25 2026-06-19 2026-07-03 2026-09-07 2026-11-26 2026-12-25 '+
 '2027-01-01 2027-01-18 2027-02-15 2027-03-26 2027-05-31 2027-06-18 2027-07-05 2027-09-06 2027-11-25 2027-12-24').split(' '));
const early = new Set(['2026-11-27','2026-12-24','2027-11-26']);
const shift=(date,n)=>new Date(Date.parse(date+'T12:00Z')+86400000*n).toISOString().slice(0,10);
const trading=date=>![0,6].includes(new Date(date+'T12:00Z').getUTCDay())&&!holidays.has(date);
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
// S&P 20261123-1485689 and 20261201-1485892. Cash effective dates per
// SEC 0000876661-26-000979 and Nasdaq Trader ECA2026-890.
export const mergers=[
 {ticker:'AES',cash:15,exit:'2026-12-02',added:'SN',effective:'2026-12-02'},
 {ticker:'TECH',cash:73,exit:'2026-12-02',added:'RKT',effective:'2026-12-04'},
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
export function extendCloses(base, daily, now=Date.now()){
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
 const cashExits=new Map();
 for(const {ticker,cash,exit,added,effective} of mergers){
  if(base.universe!=='SP500'||!members.has(ticker))continue;
  if(dates.includes(exit)){
   const day=base.dates.length+dates.indexOf(exit);
   if(!cashExits.has(day))cashExits.set(day,new Map());
   cashExits.get(day).set(ticker,cash*base.prices.get(ticker).at(-1)/daily.prices[ticker][start]);
  }
  if(!dates.includes(effective))continue;
  const index=base.dates.length+dates.indexOf(effective);
  const next=new Set(membership[index]);
  next.delete(ticker);next.add(added);
  membership.fill(next,index);
  const column=new Float64Array(membership.length).fill(NaN);
  column.set(daily.prices[added].slice(start+1),base.dates.length);
  prices.set(added,column);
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
