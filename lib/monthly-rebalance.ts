import {lastSession,monthlyWindows} from "../public/monthly-calendar.mjs";
import {stockBreakdown} from "../public/monthly-stocks.mjs";

export type SourceMonth={
 month:string; signal:string; execution:string; end:string; factor:string;
 startNav:number; nav:number; ret:number; opening:Record<string,number>; closing:Record<string,number>;
};
export type Tape=Record<string,unknown>;
type Stock=ReturnType<typeof stockBreakdown>["stocks"][number];

function check(value:boolean,month:string){
 if(!value)throw Error(month+" 资金与持仓核对失败");
}
const near=(a:number,b:number)=>Math.abs(a-b)<=1e-8*Math.max(1,Math.abs(a),Math.abs(b));

export const MONTHLY_BUDGET=10_000;
const calendar=monthlyWindows();

// Start each fixed-budget month flat. The buy fee is inside the allocation,
// and the sell fee applies only to positions still held at the final close.
function fixedMonth(row:SourceMonth,stocks:Stock[],opening:number,budget:number,rate:number){
 const plannedExit=lastSession(row.month);
 const nextExecution=calendar.find(w=>w.signal===plannedExit)?.execution;
 const first=calendar.find(w=>w.execution.startsWith(row.month));
 check(row.execution.startsWith(row.month)&&row.end.startsWith(row.month)&&row.end<=plannedExit
  &&(!first||first.execution===row.execution&&first.signal===row.signal),row.month);
 const complete=row.end===plannedExit;
 const held=stocks.filter(s=>s.weight>0);
 const invested=held.reduce((v,s)=>v+s.weight,0);
 const net=budget/(1+rate*invested);
 const cash=net*row.opening.CASH;
 const positions=held.map(s=>{
  const amount=net*s.weight;
  if(s.ret==null||!Number.isFinite(s.ret))throw Error(row.month+" 持仓收益缺失 "+s.ticker);
  const value=amount*(1+s.ret);
  const sale=complete&&!s.event?value:0;
  const buyFee=rate*amount,sellFee=rate*sale;
  const gross=value-amount;
  return {ticker:s.ticker as string,amount,weight:s.weight as number,entry:s.entry as number,
   end:s.end as number,until:s.until as string,event:s.event as string|null,ret:s.ret,
   value,sale,buyFee,sellFee,gross,profit:gross-buyFee-sellFee};
 });
 const buy=net*invested,buyFee=rate*buy;
 const sell=positions.reduce((v,p)=>v+p.sale,0),sellFee=rate*sell;
 const fee=buyFee+sellFee;
 const gross=positions.reduce((v,p)=>v+p.gross,0);
 const settled=positions.reduce((v,p)=>v+(p.event?p.value:0),0);
 const marked=positions.reduce((v,p)=>v+(p.event?0:p.value),0);
 const closingCash=cash+settled+sell-sellFee;
 const balance=closingCash+(complete?0:marked);
 const pnl=balance-budget;
 check(near(buy+buyFee+cash,budget)&&near(gross-fee,pnl)&&
  near(positions.reduce((v,p)=>v+p.profit,0),pnl)&&near(balance+sellFee,net+gross),row.month);
 return {opening,budget,flow:budget-opening,buy,sell,buyFee,sellFee,fee,cash,closingCash,gross,
  balance,pnl,positions,complete,plannedExit,nextExecution};
}

export function monthlyRebalance(rows:SourceMonth[],tape:Tape,key:string,principal:number,bps:number,from:string){
 if(!Number.isFinite(principal)||principal<.01||!Number.isFinite(bps)||bps<0||bps>100)throw Error("请核对本金与费率");
 const start=rows.findIndex(r=>r.month>=from);
 if(start<0)throw Error("所选区间没有可回放的月份");
 let fixed=principal,rolled=principal,added=0,removed=0,reserve=0,profit=0,fees=0;
 return rows.slice(start).map((row,i)=>{
  const prev=rows[start+i-1];
  check(row.signal<row.execution&&row.execution<=row.end&&(!prev||prev.end===row.signal&&prev.end===lastSession(prev.month)),row.month);
  const {stocks,cost}=stockBreakdown(row,prev,tape,key);
  const rate=bps/10000;
  const reset=fixedMonth(row,stocks,fixed,principal,rate);
  // A new comparison starts in cash. Thereafter rolling keeps its positions
  // through the next execution close and uses the original net turnover fees.
  const rollingPnl=i?rolled*row.ret:reset.gross-reset.buyFee;
  const rollingFee=i?rolled*cost:reset.buyFee;
  if(!i&&!start)check(near(rollingPnl/principal,row.ret),row.month);
  fixed=reset.balance;
  rolled+=rollingPnl;
  profit+=reset.pnl;
  fees+=reset.fee;
  added+=Math.max(0,reset.flow);
  removed+=Math.max(0,-reset.flow);
  reserve=Math.max(reserve,added-removed);
  check(near(principal+added-removed+profit,fixed),row.month);
  return {...reset,month:row.month,signal:row.signal,execution:row.execution,end:row.end,
   factor:row.factor,added,removed,reserve,profit,fees,rolled,rollingProfit:rolled-principal,
   rollingPnl,rollingFee,ratio:reset.pnl/principal};
 });
}
export type RebalanceMonth=ReturnType<typeof monthlyRebalance>[number];
