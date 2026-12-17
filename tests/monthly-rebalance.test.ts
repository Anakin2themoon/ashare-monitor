import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {monthlyRebalance,type SourceMonth} from "../lib/monthly-rebalance.ts";

const near=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-7*Math.max(1,Math.abs(b)),a+" vs "+b);
function fixture(){
 const tape:Record<string,unknown>={};
 let nav=1,price=100;
 const rows=[1.2,.5,1.1,1].map((growth,i)=>{
  const month="2025-0"+(i+1),signal=i?"2025-0"+i+"-28":"2024-12-31";
  const execution=month+"-03",end=month+"-28",startNav=nav;
  tape[month]={signal,execution,end,accounts:{sample:[nav,0]},quotes:{A:[price,price,price*growth]}};
  nav*=growth;price*=growth;
  return {month,signal,execution,end,startNav,nav,ret:growth-1,factor:"momentum",opening:{A:1,CASH:0},closing:{A:1,CASH:0}};
 });
 return {rows,tape};
}
test("fixed capital withdraws profits, restores losses and excludes all flows from P&L",()=>{
 const {rows,tape}=fixture();
 const [jan,feb,mar,apr]=monthlyRebalance(rows,tape,"sample",1000,0,"2025-01");
 near(jan.flow,0);near(jan.pnl,200);
 near(feb.flow,-200);near(feb.sell,200);near(feb.pnl,-500);
 near(mar.flow,500);near(mar.buy,500);near(mar.pnl,100);near(mar.reserve,300);
 near(apr.flow,-100);near(apr.pnl,0);near(apr.profit,-200);near(apr.rollingProfit,-340);
 near(apr.reserve,300);
});
test("new start month has no inherited exposure or transfer, and its costs apply to net orders",()=>{
 const {rows,tape}=fixture();
 const [r]=monthlyRebalance(rows.slice(0,2),tape,"sample",10000,10,"2025-02");
 near(r.flow,0);near(r.positions[0].market,0);
 near(r.fee,r.buy*.001);near(r.buy,10000/1.001);near(r.balance,r.buy*.5);
 near(r.rollingPnl,r.pnl);
});
test("execution-day gap belongs to the prior holdings before the reset",()=>{
 const {rows,tape}=fixture();
 const feb=rows[1];
 tape[feb.month]={...feb,accounts:{sample:[1.32,0]},quotes:{A:[120,132,60]}};
 const [,r]=monthlyRebalance(rows.slice(0,2),tape,"sample",1000,0,"2025-01");
 near(r.before,1320);near(r.flow,-320);near(r.carry,120);
 near(r.after,1000*(60/132-1));near(r.pnl,r.carry+r.after);
 const [first]=monthlyRebalance(rows.slice(0,2),tape,"sample",1000,0,"2025-02");
 near(first.carry,0);near(first.pnl,r.after);
});
test("later prices cannot affect earlier positions or transfers",()=>{
 const {rows,tape}=fixture();
 const before=monthlyRebalance(rows.slice(0,2),tape,"sample",1000,0,"2025-01");
 assert.deepEqual(monthlyRebalance(rows,tape,"sample",1000,0,"2025-01").slice(0,2),before);
 assert.throws(()=>monthlyRebalance(rows,tape,"sample",0,0,"2025-01"));
});
for(const pool of ["sp500","ndx100"])test(pool+" original rolling returns and fixed cash identities reconcile for every strategy",()=>{
 const read=(suffix:string)=>JSON.parse(readFileSync(new URL("../public/factor-lab/monthly/"+pool+suffix+".json",import.meta.url),"utf8"));
 const book:Record<string,{months:SourceMonth[]}>=read(""),tape=read("-stocks");
 for(const [key,{months}] of Object.entries(book)){
  const rows=monthlyRebalance(months,tape,key,10000,10,months[0].month);
  rows.forEach((r,i)=>{
   near(r.rolled,10000*months[i].nav);
   near(r.budget,10000);
   near(r.balance,10000+r.added-r.removed+r.profit);
   near(r.fee,(r.buy+r.sell)*.001);
   near(r.pnl,r.positions.reduce((s,p)=>s+p.profit,0)-r.fee);
   near(r.cash+r.positions.reduce((s,p)=>s+p.amount,0)+r.fee,10000);
   near(r.before+r.flow,r.budget);
  });
 }
});
