import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {stockTape,stockBreakdown} from "../public/monthly-stocks.mjs";
import {monthlyLedger} from "../public/momentum-ledger.mjs";

const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+" vs "+b);
function replay(){
 const dates=["2025-12-31","2026-01-02","2026-01-30","2026-02-02","2026-02-03","2026-02-04","2026-02-05"];
 const data={dates,prices:new Map([
  ["A",[80,100,100,110,140,140,200]],
  ["B",[50,55,100,80,88,90,300]],
  ["C",[50,55,50,50,NaN,80,90]],
 ]),cashExits:new Map([[4,new Map([["B",88]])]])};
 const account={
  signals:[0,2].map(i=>({signalDate:dates[i],executionDate:dates[i+1],factor:"momentum",picks:[]})),
  events:[{date:dates[3],fee:.001},{date:dates[3],fee:.002}],
  history:[
   {date:dates[1],nav:1,qqq:1,weights:{A:1,CASH:0}},
   {date:dates[2],nav:1,qqq:1,weights:{A:1,CASH:0}},
   {date:dates[3],nav:1.097,qqq:1,weights:{B:.5,C:.25,CASH:.25}},
   {date:dates[4],nav:1.097*1.05,qqq:1},
   {date:dates[5],nav:1.097*1.2,qqq:1,weights:{C:.4/1.2,CASH:.8/1.2}},
  ]
 };
 const tape=stockTape(data,{test:account});
 return {data,account,tape,rows:monthlyLedger(account,2)};
}
test("new purchases exclude pre-fill moves while full month includes the sold stock and fees",()=>{
 const {tape,rows}=replay();
 const book=stockBreakdown(rows[1],rows[0],tape,"test");
 const bySymbol=Object.fromEntries(book.stocks.map(s=>[s.ticker,s]));
 assert.equal(bySymbol.A.action,"退出");
 assert.equal(bySymbol.A.ret,null);
 near(book.carry,.10);
 near(book.cost,.003);
 near(bySymbol.B.ret,.1);
 near(bySymbol.B.full,-.12);
 near(bySymbol.B.total,1.097*.5*.1);
 assert.equal(bySymbol.B.event,"现金结算");
 assert.equal(bySymbol.C.event,null);
 near(bySymbol.C.ret,.6);
 near(book.after,1.097*.2);
 near(book.carry+book.after-book.cost,rows[1].ret);
});
test("no future recovery or prices after the reporting cutoff affect the tape",()=>{
 const {tape,data,account}=replay();
 data.prices.get("B")[5]=700;
 data.prices.get("C")[6]=999;
 assert.deepEqual(stockTape(data,{test:account}),tape);
});
test("stale dates and mismatched fee ledgers are rejected",()=>{
 const {tape,rows}=replay();
 const check=()=>stockBreakdown(rows[0],undefined,tape,"test");
 const first=tape["2026-01"];
 first.end="2026-02-01";
 assert.throws(check,/日期/);
 first.end=rows[0].end;
 first.accounts.test[1]=.0001;
 assert.throws(check,/贡献/);
});
test("a series that ends inside the month is settled at its last close and named as such",()=>{
 const days=Array.from({length:20},(_,i)=>"2026-03-"+String(i+1).padStart(2,"0"));
 const dates=["2026-02-27",...days];
 const data={dates,prices:new Map([["A",dates.map((_,i)=>i<5?100+i:NaN)]])};
 const account={signals:[{signalDate:dates[0],executionDate:dates[1],factor:"momentum",picks:[]}],events:[],
  history:days.map((date,i)=>({date,nav:i<3?(101+i)/101:104/101,qqq:1,weights:i<14?{A:1,CASH:0}:{CASH:1}}))};
 const tape=stockTape(data,{test:account}),[row]=monthlyLedger(account,1);
 const [stock]=stockBreakdown(row,undefined,tape,"test").stocks;
 assert.equal(stock.event,"退市末价结算");
 assert.equal(stock.until,dates[15]);
 near(stock.ret,104/101-1);
});
for(const pool of ["ndx100","sp500"])test(pool+" every portfolio and month reconciles to net return",()=>{
 const read=suffix=>JSON.parse(readFileSync(new URL("../public/factor-lab/monthly/"+pool+suffix+".json",import.meta.url)));
 const tape=read("-stocks");
 let n=0;
 for(const [key,{months}] of Object.entries(read(""))){
  months.forEach((row,i)=>{
   const book=stockBreakdown(row,months[i-1],tape,key);
   near(book.stocks.reduce((total,s)=>total+s.total,0)-book.cost,row.ret);
   for(const s of book.stocks){
    assert.ok(s.until<=row.end);
    if(s.ret!=null)near(s.ret,s.end/s.entry-1);
   }
   n++;
  });
 }
 assert.ok(n>0);
});
