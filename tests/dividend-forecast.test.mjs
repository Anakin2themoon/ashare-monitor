import test from 'node:test';
import assert from 'node:assert/strict';
import {DAY,settlement,validCalendar} from '../lib/dividend-calendar.mjs';
import {nextDividend,compare} from '../lib/dividend-forecast.mjs';
import {defaults as o,MIN,validateFeed} from '../lib/dividend.mjs';
import {normalize} from '../scripts/dividend-calendar.mjs';
const now=Date.parse('2026-12-16T07:00Z');
const record={at:now,events:[['2026-12-21',.72,false]]};
const event=nextDividend('AVGO',record,now);
const side=p=>({at:now,bids:[[p,20]],asks:[[p+.01,20]]});
const row={b:side(100),x:side(100),step:.1,xyzStep:.01,min:.1,max:100,notional:5,trading:true,minutes:[]};
test('ex date uses New York 20:00 on the preceding calendar day, including Sundays and DST',()=>{
 assert.equal(event.T,Date.parse('2026-12-21T09:00+08:00'));
 assert.equal(settlement('2027-06-10'),Date.parse('2027-06-10T08:00+08:00'));
 assert.ok(Number.isNaN(settlement('2027-02-29')));
});
test('calendar validates identity, amount, currency and as-of data; future ex dates can be known in advance',()=>{
 const item={symbol:'AVGO.US',ex_date:'2026.12.21',desc:'每股派息 0.72 USD'};
 assert.deepEqual(normalize('AVGO',[item],now),record);
 assert.throws(()=>normalize('AVGO',[{...item,desc:'每股派息 0.72 HKD'}],now));
 assert.throws(()=>normalize('BX',[item],now));
 assert.ok(validateFeed({at:now,rows:{AVGO:row},calendar:{AVGO:record}},now));
 assert.ok(!validCalendar({AVGO:record},now-1));
 assert.equal(event.kind,'公司公告');
 assert.equal(nextDividend('AVGO',record,now-1).amounts,undefined);
 assert.equal(nextDividend('AVGO',record,now+DAY).amounts,undefined);
});
test('exclude multi-part distributions, do not project discretionary December balance or repeat one-off payouts',()=>{
 const r=nextDividend('EWY',{at:now,events:[['2026-12-15',10,true],['2026-12-15',5,false],['2025-12-30',.1,false],['2025-12-15',2,false],['2024-12-15',1,false],['2023-12-15',3,false]]},now);
 assert.equal(r.ex,'2027-12-14');
 assert.deepEqual(r.amounts,[1.5,2,2.5]);
 const q=nextDividend('COST',{at:now,events:[['2026-11-24',30,true],...Array.from({length:5},(_,i)=>[new Date(now-(47+91*i)*DAY).toISOString().slice(0,10),1.47,false])]},now);
 assert.equal(q.ex,'2027-01-29');assert.equal(q.amounts[1],1.47);
 assert.ok(nextDividend('SKHY',{at:now,events:[['2026-08-31',.0275,false]]},now).reason);
});
test('direction flips with basis, net sums both cash flows and costs; zero payout stress and targets reconcile',()=>{
 for(const b of [100,102]){
  const book={...row,b:side(b)};
  const r=compare(event,book,now,o,0,0);
  assert.equal(r.best.dir,b===100?1:-1);
  assert.equal(r.reason,'等待观察窗口');
  for(const s of r.sides){
   assert.ok(Math.abs(s.cash+s.change+s.funding-s.cost-s.unit)<1e-9);
   assert.ok(Math.abs(s.without-s.unit+s.cash)<1e-9);
   const rerun=gap=>compare(event,book,now,o,gap,0).sides.find(v=>v.dir===s.dir).unit;
   assert.ok(Math.abs(rerun(s.target)-o.threshold)<1e-9);
   assert.ok(Math.abs(rerun(s.breakEven))<1e-9);
  }
 }
});
test('worst case guard, paused entries and missing depth never give a qualifying signal',()=>{
 assert.equal(compare({...event,amounts:[.01,.9,1]},row,now,o,0,0).passes,false);
 assert.match(compare(event,row,event.T-30*MIN,o,0,0).reason,/禁开/);
 assert.equal(compare(event,row,now+91000,o,0,0).best,undefined);
 assert.equal(compare(event,row,now,{...o,qty:40},0,0).best,undefined);
});

test('conservative entry thresholds yield the requested net in adverse dividend scenarios',()=>{
 const scenario={...event,amounts:[.4,.72,1.1]};
 const r=compare(scenario,row,now,o,.1,-.02);
 for(const s of r.sides){
  const price=s.trigger+s.X*o.fx;
  const book={...row,b:side(s.dir===1?price-.01:price)};
  const v=compare(scenario,book,now,o,.1,-.02).sides.find(a=>a.dir===s.dir);
  assert.ok(Math.abs(v.worst-o.threshold)<1e-9);
 }
});

test('a raised fixed dividend is projected at the new level, a variable one at its median',()=>{
 const at=Date.parse('2026-12-25T04:00Z');
 const quarters=['2026-12-21','2026-09-21','2026-06-22','2026-03-23','2025-12-22','2025-09-22'];
 const next=values=>nextDividend('AVGO',{at,events:quarters.map((ex,i)=>[ex,values[i],false])},at);
 const raised=next([.72,.65,.65,.65,.65,.59]);
 assert.equal(raised.ex,'2027-03-22');
 assert.equal(raised.stepped,true);
 assert.deepEqual(raised.amounts,[.65,.72,.72]);
 const variable=next([1.2,.9,1.1,1,1.3,.8]);
 assert.equal(variable.stepped,false);
 assert.deepEqual(variable.amounts,[1,1.1,1.2]);
});
