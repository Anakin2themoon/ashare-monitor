import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { monthlyLedger, compound } from "../public/momentum-ledger.mjs";
import { isPartialMonth } from "../public/momentum-prices.mjs";
import { monthlyLedger as publisher } from "../scripts/monthly-ledger.mjs";

function sample(){
 const weights={A:.75,CASH:.25};
 return {
  signals:["2025-12-31","2026-01-30"].map((signalDate,i)=>({
   signalDate, executionDate:["2026-01-02","2026-02-02"][i],picks:[{ticker:"A"}],factor:"momentum",
  })),
  history:[
   {date:"2026-01-02",nav:.999,qqq:1,weights},
   {date:"2026-01-30",nav:1.25,qqq:1.1,weights},
   {date:"2026-02-02",nav:1,qqq:1.05,weights:{CASH:1}},
   {date:"2026-02-11",nav:1,qqq:.99,weights:{CASH:1}},
  ]
 };
}
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-9*Math.max(1,Math.abs(b)),a+" vs "+b);
test("monthly NAV includes initial fee, first-day losses and a cash month",()=>{
 assert.equal(monthlyLedger,publisher);
 const rows=monthlyLedger(sample(),1);
 near(rows[0].drawdown,.001);
 near(rows[1].drawdown,.2);
 near(rows[1].ret,-.2);
 near(rows[1].benchmark,-.1);
 near(compound(rows,"ret"),0);
 near(compound(rows,"benchmark"),-.01);
 assert.equal(rows[1].closing.CASH,1);
 assert.equal(isPartialMonth(rows[0].end),false);
 assert.equal(isPartialMonth(rows[1].end),true);
 assert.equal(isPartialMonth("2026-12-16"),true);
 assert.equal(isPartialMonth("2026-12-31"),false);
});
test("missing close cannot silently inherit execution weights",()=>{
 const data=sample();
 delete data.history[1].weights;
 assert.throws(()=>monthlyLedger(data,1),/Weight reconciliation/);
});
for(const pool of ["sp500","ndx100"])test(pool+" published portfolios reconcile independently",()=>{
 const book=JSON.parse(readFileSync(new URL("../public/factor-lab/monthly/"+pool+".json",import.meta.url)));
 assert.ok(book.stockCash&&book.momentum);
 for(const {months} of Object.values(book)){
  let nav=1,base=1;
  for(const m of months){
   assert.ok(m.signal<m.execution && m.execution<=m.end);
   near(m.startNav,nav);
   near(m.startBenchmark,base);
   nav*=1+m.ret;
   base*=1+m.benchmark;
   near(nav,m.nav);
   for(const weights of [m.opening,m.closing]){
    assert.ok(Number.isFinite(weights.CASH));
    near(Object.values(weights).reduce((a,b)=>a+b,0),1);
   }
  }
 }
});
