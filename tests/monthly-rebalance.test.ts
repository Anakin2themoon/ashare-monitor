import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {lastSession} from "../public/monthly-calendar.mjs";
import {monthlyRebalance,type SourceMonth} from "../lib/monthly-rebalance.ts";

const near=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-7*Math.max(1,Math.abs(b)),a+" vs "+b);
function fixture(){
 const tape:Record<string,unknown>={};
 let nav=1,price=100;
 const rows=[1.2,.5,1.1,1].map((growth,i)=>{
  const month="2025-0"+(i+1),signal=i?lastSession("2025-0"+i):"2024-12-31";
  const execution=["2025-01-02","2025-02-03","2025-03-03","2025-04-01"][i],end=lastSession(month),startNav=nav;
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
 near(feb.flow,-200);near(feb.sell,500);near(feb.buy,1000);near(feb.pnl,-500);
 near(mar.flow,500);near(mar.buy,1000);near(mar.pnl,100);near(mar.reserve,300);
 near(apr.flow,-100);near(apr.pnl,0);near(apr.profit,-200);near(apr.rollingProfit,-340);
 near(apr.reserve,300);
});
test("same ticker is sold at month end and repurchased with a fresh fee-inclusive budget",()=>{
 const {rows,tape}=fixture();
 const [r]=monthlyRebalance(rows.slice(0,2),tape,"sample",10000,10,"2025-02");
 near(r.flow,0);
 near(r.buyFee,r.buy*.001);near(r.buy,10000/1.001);
 near(r.sell,r.buy*.5);near(r.sellFee,r.sell*.001);
 near(r.balance,r.sell*.999);near(r.closingCash,r.balance);
 near(r.rollingPnl,r.pnl+r.sellFee);
});
test("cross-month price gap counts only for the rolling comparator",()=>{
 const {rows,tape}=fixture();
 const feb=rows[1];
 tape[feb.month]={...feb,accounts:{sample:[1.32,0]},quotes:{A:[120,132,60]}};
 const [,r]=monthlyRebalance(rows.slice(0,2),tape,"sample",1000,0,"2025-01");
 near(r.opening,1200);near(r.flow,-200);near(r.buy,1000);
 near(r.pnl,1000*(60/132-1));near(r.rollingPnl,-600);
 const [first]=monthlyRebalance(rows.slice(0,2),tape,"sample",1000,0,"2025-02");
 near(first.pnl,r.pnl);
});
test("current month values holdings without a future sale, next first session skips holidays",()=>{
 const make=(end:string)=>{
  const row={month:"2026-12",signal:"2026-11-30",execution:"2026-12-01",end,startNav:1,nav:1.05,ret:.05,factor:"momentum",
   opening:{A:.5,CASH:.5},closing:{A:.55/1.05,CASH:.5/1.05}};
  const tape={[row.month]:{...row,accounts:{sample:[1,0]},quotes:{A:[90,100,110]}}};
  return monthlyRebalance([row],tape,"sample",10000,0,row.month)[0];
 };
 const open=make("2026-12-17"),closed=make("2026-12-31");
 assert.equal(open.complete,false);near(open.sell,0);near(open.sellFee,0);near(open.closingCash,5000);near(open.balance,10500);
 assert.equal(open.nextExecution,"2027-01-04");assert.equal(open.plannedExit,"2026-12-31");
 assert.equal(closed.complete,true);near(closed.sell,5500);near(closed.closingCash,10500);
 assert.equal(lastSession("2024-03"),"2024-03-28");assert.equal(lastSession("2021-05"),"2021-05-28");
 assert.equal(lastSession("2027-05"),"2027-05-28");
});
test("cash settlement and write-offs do not generate month-end sale fees",()=>{
 const row={month:"2026-12",signal:"2026-11-30",execution:"2026-12-01",end:"2026-12-31",startNav:1,nav:.6,ret:-.4,factor:"momentum",
  opening:{A:.5,B:.5,CASH:0},closing:{CASH:1}};
 const tape={[row.month]:{...row,accounts:{sample:[1,0]},quotes:{A:[90,100,120,"2026-12-02","现金结算"],B:[99,100,0,"2026-12-07","缺价减记"]}}};
 const r=monthlyRebalance([row],tape,"sample",10000,0,row.month)[0];
 near(r.sell,0);near(r.closingCash,6000);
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
   near(r.pnl,r.positions.reduce((s,p)=>s+p.profit,0));
   near(r.pnl,r.balance-10000);
   if(r.complete)near(r.balance,r.closingCash);else near(r.sell,0);
   near(r.cash+r.positions.reduce((s,p)=>s+p.amount,0)+r.buyFee,10000);
   near(r.opening+r.flow,r.budget);
  });
 }
});
