// Quotes are on the replay's adjusted basis. One shared tape per pool, even when
// several strategies trade the same stock. Execution NAV and fees are account-specific.
import {quoteAt,eventNames} from './price-conventions.mjs';

const near=(a,b)=>Math.abs(a-b)<1e-8*Math.max(1,Math.abs(b));
const positive=x=>Number.isFinite(x)&&x>0;
function check(ok,why){if(!ok)throw Error(why);}

export function stockTape(data,accounts){
 const lookup=new Map(data.dates.map((date,i)=>[date,i]));
 const tape={};
 for(const [key,account] of Object.entries(accounts)){
  const signals=new Map(account.signals.map(s=>[s.executionDate,s.signalDate]));
  const fees=new Map();
  for(const e of account.events)fees.set(e.date,(fees.get(e.date)??0)+e.fee);
  let prior={};
  for(let i=0;i<account.history.length;){
   const first=account.history[i],month=first.date.slice(0,7);
   while(account.history[i+1]?.date.startsWith(month))i++;
   const last=account.history[i++];
   const signal=signals.get(first.date);
   const row=tape[month]??={signal,execution:first.date,end:last.date,quotes:{},accounts:{}};
   check(row.signal===signal&&row.execution===first.date&&row.end===last.date,'调仓日期不一致 '+month);
   row.accounts[key]=[first.nav,fees.get(first.date)??0];
   const start=lookup.get(first.date),end=lookup.get(last.date);
   check(start>0&&end>=start&&data.dates[start-1]===signal,'交易日历不一致 '+month);
   for(const ticker of new Set([...Object.keys(prior),...Object.keys(first.weights)])){
    if(ticker==='CASH'||Object.hasOwn(row.quotes,ticker))continue;
    const series=data.prices.get(ticker);
    check(series,'价格序列缺失 '+ticker);
    // Signal close, execution close, last available mark, valued as in the replay.
    // A settled position never receives quotes from a later use of the same symbol.
    const quotes=[quoteAt(series,start-1).mark||null,quoteAt(series,start).mark,quoteAt(series,end).mark];
    for(let j=start;j<=end;j++){
     const cash=data.cashExits?.get(j)?.get(ticker);
     const {state,mark}=cash!=null?{state:'cash',mark:cash}:quoteAt(series,j);
     if(state==='price'||state==='suspended')continue;
     if(j===start)quotes[1]=mark??0;
     quotes[2]=mark??0;
     quotes.push(data.dates[j],state==='cash'?'现金结算':eventNames[state]??eventNames.writeoff);
     break;
    }
    row.quotes[ticker]=quotes;
   }
   prior=last.weights;
  }
 }
 return tape;
}

// All contributions and transaction fees share the prior month-end NAV denominator.
export function stockBreakdown(row,previous,tape,key){
 const day=tape?.[row.month],record=day?.accounts?.[key];
 check(record&&day.signal===row.signal&&day.execution===row.execution&&day.end===row.end,'个股数据日期不一致');
 const [nav,fee]=record;
 const scale=nav/row.startNav,cost=fee/row.startNav;
 check(positive(scale)&&cost>=0&&Number.isFinite(cost),'调仓记录异常');
 const prior=previous?.closing??{};
 const stocks=[];
 let carry=0,after=0;
 for(const ticker of new Set([...Object.keys(prior),...Object.keys(row.opening)])){
  if(ticker==='CASH')continue;
  const [signal,entry,last,exit,reason]=day.quotes[ticker]??[];
  const old=prior[ticker]??0,weight=row.opening[ticker]??0,close=row.closing[ticker]??0;
  check((!old||positive(signal))&&(positive(entry)||entry===0&&exit===row.execution)
   &&(!weight||positive(entry)&&(positive(last)||last===0&&exit)),'持仓价格异常 '+ticker);
  const carried=old?old*entry/signal:0;
  const before=carried-old,change=weight*scale-carried;
  const action=!weight?'退出':!old?'新买':Math.abs(change)<1e-10?'续持':change>0?'加仓':'减仓';
  const ret=weight?last/entry-1:null;
  const contribution=weight?weight*scale*ret:0;
  const end=weight?last:entry;
  const until=weight?(exit??row.end):row.execution;
  const event=exit===until?reason:null;
  check(near(close*row.nav/row.startNav,weight&&!event?weight*scale*(1+ret):0),'期末持仓不符 '+ticker);
  stocks.push({ticker,action,old,weight,close,entry,end,until,event,ret,before,contribution,
   full:weight&&signal?last/signal-1:null,total:before+contribution});
  carry+=before;
  after+=contribution;
 }
 check(near(1+carry-cost,scale)&&near(carry+after-cost,row.ret),'个股贡献与月收益不符 '+row.month);
 return {stocks:stocks.sort((a,b)=>Number(!!b.weight)-Number(!!a.weight)||b.total-a.total),carry,after,cost};
}
