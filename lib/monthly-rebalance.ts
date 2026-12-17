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

// Both accounts use the same executable weights. Resize net trades only, settling
// corporate actions before the cash transfer. No return or later price sets an order.
function rebalance(row:SourceMonth,stocks:Stock[],opening:number,first:boolean,rate:number,target?:number){
 const orders=stocks.map(s=>{
  const old=first?0:opening*s.old;
  const carry=first?0:opening*s.before;
  const settled=s.event&&s.until===row.execution;
  return {s,old,carry,market:settled?0:old+carry};
 }).filter(o=>o.old>0||o.s.weight>0);
 const carry=orders.reduce((v,o)=>v+o.carry,0);
 const before=opening+carry;
 const budget=target??before;
 const flow=budget-before;
 // Fees apply to the absolute change in each position. Targets are after fees.
 const turnover=(net:number)=>orders.reduce((v,o)=>v+Math.abs(net*o.s.weight-o.market),0);
 let net=budget;
 for(let i=0;i<12;i++)net=budget-rate*turnover(net);
 const fee=rate*turnover(net);
 check(net>0&&near(net+fee,budget),row.month);
 let after=0,buy=0,sell=0;
 const positions=orders.map(({s,old,market,carry:prior})=>{
  const amount=net*s.weight,trade=amount-market;
  const action=s.event&&s.until===row.execution?s.event:!amount?"退出":!old?"新买":
   Math.abs(trade)<1e-8?"续持":trade>0?"加仓":"减仓";
  if(trade>0)buy+=trade;else sell-=trade;
  const profit=amount*(s.ret??0);
  after+=profit;
  return {ticker:s.ticker as string,action:action as string,market,trade,amount,weight:s.weight as number,
   entry:s.entry as number,ret:s.ret as number|null,profit:prior+profit,until:s.until as string,event:s.event as string|null};
 });
 const cash=net*row.opening.CASH;
 const balance=net+after;
 const pnl=balance-opening-flow;
 check(near(cash+positions.reduce((v,p)=>v+p.amount,0),net)&&near(carry+after-fee,pnl),row.month);
 return {opening,before,budget,flow,fee,net,cash,buy,sell,carry,after,balance,pnl,positions};
}

export function monthlyRebalance(rows:SourceMonth[],tape:Tape,key:string,principal:number,bps:number,from:string){
 if(!Number.isFinite(principal)||principal<.01||!Number.isFinite(bps)||bps<0||bps>100)throw Error("请核对本金与费率");
 const start=rows.findIndex(r=>r.month>=from);
 if(start<0)throw Error("所选区间没有可回放的月份");
 let fixed=principal,rolled=principal,added=0,removed=0,reserve=0,profit=0,fees=0;
 return rows.slice(start).map((row,i)=>{
  const prev=rows[start+i-1];
  check(row.signal<row.execution&&row.execution<=row.end&&(!prev||prev.end===row.signal),row.month);
  const {stocks}=stockBreakdown(row,prev,tape,key);
  const regular=rebalance(row,stocks,rolled,!i,bps/10000);
  const reset=rebalance(row,stocks,fixed,!i,bps/10000,principal);
  if(i||!start)check(near(regular.balance/rolled-1,row.ret),row.month);
  fixed=reset.balance;
  rolled=regular.balance;
  profit+=reset.pnl;
  fees+=reset.fee;
  added+=Math.max(0,reset.flow);
  removed+=Math.max(0,-reset.flow);
  reserve=Math.max(reserve,added-removed);
  check(near(principal+added-removed+profit,fixed),row.month);
  return {...reset,month:row.month,signal:row.signal,execution:row.execution,end:row.end,
   factor:row.factor,added,removed,reserve,profit,fees,rolled,rollingProfit:rolled-principal,
   rollingPnl:regular.pnl,rollingFee:regular.fee,ratio:reset.pnl/principal,closingCash:row.closing.CASH*fixed};
 });
}
export type RebalanceMonth=ReturnType<typeof monthlyRebalance>[number];
