import {test} from 'node:test';import assert from 'node:assert/strict';
import {advanceSuite,initialSuite} from '../lib/paper-suite.ts';
import {evaluateFundingPlans,FUNDING_AUTO_POLICY as c} from '../lib/funding-automation.ts';
import {fundingStart as start,fundingFrame,pendingFunding,heldFunding,throughFunding} from './fixtures/funding-automation.ts';
import {bookPnl,positionPnl} from '../lib/paper-pnl.ts';
import {positionAudit} from '../lib/paper-audit.ts';
import {readSuite,suiteWrites} from '../lib/paper-suite-storage.ts';
const run=(s:ReturnType<typeof initialSuite>)=>s.fundingAutomation!.runs.at(-1)!;
test('normalizes mixed native cycles and selects signed funding income, never absolute rate difference',()=>{
 const f=fundingFrame(start);f.funding!.markets[0].funding=.0008;f.funding!.markets[0].fundingHours=8;f.funding!.markets[1].funding=.0002;
 const plans=evaluateFundingPlans(initialSuite(start),f.funding!,start,f.fundingHistoryEvidence!,{});
 const p=plans.find(p=>p.long.venue==='Binance')!;assert.ok(Math.abs(p.hourly!-.01*p.qty)<1e-8);assert.ok(plans.find(p=>p.long.venue==='Bitget')!.grossApr!<0);
});
test('three independent observations prepare one maker order and reserve fees without inventing a position',()=>{
 const s=pendingFunding(),r=run(s);assert.equal(r.stage,'MAKER_PENDING');assert.equal(r.orders.length,1);assert.equal(s.books.FUNDING.positions.length,0);assert.equal(s.books.FUNDING.balance,10000);
 assert.ok(r.plan.notionals.every(n=>n<=5000));assert.ok(r.plan.netU!>=10);assert.ok(r.plan.netApr!>=.05);assert.ok(r.plan.notionals.reduce((a,b)=>a+b,0)+r.plan.costU!<=10000);
 assert.ok(Math.abs(r.plan.netApr!-r.plan.netU!/10000*8760/720)<1e-12);
});
test('same or only one advancing source timestamp cannot provide stable double-source confirmations',()=>{
 let s=initialSuite(start);for(let i=0;i<8;i++){const f=fundingFrame(start+i*20000);f.funding!.markets[1].fundingObservedAt=start;s=advanceSuite(s,f);}assert.equal(s.fundingAutomation!.runs.length,0);
});
test('a fast refresh after confirmed stability does not shorten the observation window and cancel a sound order',()=>{
 const s=advanceSuite(pendingFunding(),fundingFrame(start+125000));assert.equal(run(s).stage,'MAKER_PENDING');
});
test('missing, negative or stale historical stability evidence never becomes a prospective trade',()=>{
 for(const kind of ['missing','negative','stale','monthnegative']){let s=initialSuite(start);for(let i=0;i<3;i++){const f=fundingFrame(start+i*60000);
  if(kind==='missing')f.fundingHistoryEvidence=[];else if(kind==='negative')f.fundingHistoryEvidence![0].days7=-.01;else if(kind==='stale')f.fundingHistoryEvidence![0].asOf=start-37*3600000;else f.fundingHistoryEvidence![0].days30=-.01;s=advanceSuite(s,f);
 }assert.equal(s.fundingAutomation!.runs.length,0,kind);}
});
test('net horizon threshold includes all four fees, own-market spreads, FX and adverse reserve',()=>{
 const r=run(pendingFunding()),p=r.plan;assert.ok(p.feesU!>0);assert.ok(p.spreadFxU!>=0);assert.ok(Math.abs(p.costU!-p.feesU!-p.spreadFxU!-p.reserveU!)<1e-9);
 assert.ok(Math.abs(p.netU!-p.hourly!*.5*720+p.costU!)<1e-8);
});
test('equal underlying quantities use a common lattice despite unequal prices and per-platform budgets',()=>{
 let s=initialSuite(start);for(let i=0;i<3;i++){const f=fundingFrame(start+i*60000);f.funding!.markets[1].quantityStep=.1;f.funding!.markets[1].bids=[{price:101,shares:10000}];f.funding!.markets[1].asks=[{price:101.02,shares:10000}];s=advanceSuite(s,f);}
 const p=run(s).plan;assert.ok(Math.abs(p.qty/.1-Math.round(p.qty/.1))<1e-8);assert.notEqual(p.notionals[0],p.notionals[1]);assert.ok(p.notionals.every(n=>n<=5000));
});
test('first partial fill is recorded immediately; only actual quantity is hedged, with no same-frame hedge fill',()=>{
 let s=pendingFunding();s=throughFunding(s,start+125000,'OPEN',40);const r=run(s);assert.equal(r.stage,'HEDGING');assert.equal(r.targetQty,10);assert.equal(r.fills.length,1);
 assert.equal(s.books.FUNDING.positions[0].legs.length,1);assert.equal(r.orders.at(-1)!.qty,10);assert.ok(s.books.FUNDING.fees>0);assert.ok(r.residualQty!==0);
 s=throughFunding(s,start+130000);assert.equal(run(s).stage,'HOLDING');assert.equal(run(s).residualQty,0);assert.equal(s.books.FUNDING.positions[0].legs[0].qty,s.books.FUNDING.positions[0].legs[1].qty);
});
test('maker touch or unchanged source does not generate a fill; replayed quote cannot refill partial order',()=>{
 let s=pendingFunding();const f=fundingFrame(start+125000),o=run(s).orders[0],m=f.funding!.markets.find(m=>m.id===o.marketId)!;m.asks=[{price:o.price,shares:10000}];m.bids=[{price:o.price-.01,shares:10000}];s=advanceSuite(s,f);assert.equal(run(s).fills.length,0);
 s=throughFunding(s,start+130000,'OPEN',40);const hedge=run(s).orders.at(-1)!;const h=fundingFrame(start+135000),hm=h.funding!.markets.find(m=>m.id===hedge.marketId)!;
 hm.bids=[{price:hedge.price+.01,shares:4}];hm.asks=[{price:hedge.price+.02,shares:4}];s=advanceSuite(s,h);const before=run(s).fills.length;
 s=advanceSuite(s,{...h,now:start+140000});assert.equal(run(s).fills.length,before);
});
test('unhedgeable odd partial quantity immediately becomes an exception, retains exposure and only reduces',()=>{
 let s=initialSuite(start);for(let i=0;i<3;i++){const f=fundingFrame(start+i*60000);f.funding!.markets[1].quantityStep=.1;s=advanceSuite(s,f);}
 const f=fundingFrame(start+125000);f.funding!.markets[0].bids=[{price:99.98,shares:4.004}];f.funding!.markets[0].asks=[{price:99.99,shares:4.004}];f.funding!.markets[1].quantityStep=.1;s=advanceSuite(s,f);
 assert.equal(run(s).stage,'EXCEPTION');assert.ok(run(s).residualQty!==0);assert.ok(run(s).orders.filter(o=>o.status==='WORKING').every(o=>o.purpose==='CLOSE'));
 assert.equal(s.books.FUNDING.positions[0].status,'OPEN');
});
test('hedge deadline enters exception, cancels additional opening and preserves the real simulated fee loss',()=>{
 let s=throughFunding(pendingFunding(),start+125000);s=advanceSuite(s,fundingFrame(start+245000));assert.equal(run(s).stage,'EXCEPTION');
 assert.ok(!run(s).orders.some(o=>o.status==='WORKING'&&o.purpose==='OPEN'));assert.ok(positionPnl(s.books.FUNDING.positions[0])<0);assert.equal(s.fundingAutomation!.runs.length,1);
});
test('pause after first fill recovers with reduce-only maker; no market fallback or silent exposure deletion',()=>{
 let s=pendingFunding();s.enabled=false;s=throughFunding(s,start+125000);assert.equal(run(s).stage,'EXCEPTION');assert.equal(s.books.FUNDING.positions.length,1);
 s=throughFunding(s,start+130000,'CLOSE');assert.equal(run(s).stage,'CLOSED');assert.equal(run(s).reconciled,true);assert.equal(s.books.FUNDING.positions[0].status,'CLOSED');
});
test('two-stage open and asynchronous partial closes reconcile fees, realized, equity and residual exactly',()=>{
 let s=heldFunding();assert.equal(run(s).stage,'HOLDING');s.enabled=false;s=advanceSuite(s,fundingFrame(start+180000));assert.equal(run(s).stage,'EXIT_PENDING');
 const f=fundingFrame(start+185000),o=run(s).orders.find(o=>o.status==='WORKING'&&o.purpose==='CLOSE')!,m=f.funding!.markets.find(m=>m.id===o.marketId)!;
 m.bids=[{price:o.price+.01,shares:40}];m.asks=[{price:o.price+.02,shares:40}];s=advanceSuite(s,f);const b=s.books.FUNDING,p=b.positions[0];
 assert.equal(p.status,'OPEN');assert.ok(p.gross!==0);assert.ok(p.execution!.residualQty!==0);assert.deepEqual(positionAudit(p).issues,[]);
 assert.ok(Math.abs(bookPnl(b).total-(b.equity-10000))<1e-8);
 s=throughFunding(s,start+190000,'CLOSE');const done=s.books.FUNDING.positions[0];assert.equal(done.status,'CLOSED');assert.deepEqual(positionAudit(done).issues,[]);
 assert.ok(Math.abs(s.books.FUNDING.balance-(10000+done.gross-done.fees+done.funding))<1e-8);assert.equal(run(s).residualQty,0);
});
test('settlements use quantities actually open at settlement; late USDT mark receipt is credited once',()=>{
 let s=throughFunding(pendingFunding(),start+125000,'OPEN',40);const r=run(s),first=r.fills[0];s=throughFunding(s,start+130000);
 const at=start+127000,market=r.firstMarketId===r.long.id?r.long:r.short,receipt={asset:'CXMT',venue:market.venue,symbol:market.symbol,at,rate:.001,kind:'Regular',verified:true};
 s=advanceSuite(s,{...fundingFrame(start+180000),prints:[receipt]});assert.equal(s.books.FUNDING.funding,0);assert.equal(s.books.FUNDING.positions[0].legs.flatMap(l=>Object.values(l.settlements)).length,1);
 const cash=-1* (first.side==='LONG'?1:-1)*first.qty*100*.001;
 s=advanceSuite(s,{...fundingFrame(start+240000),prints:[{...receipt,markPrice:100}]});assert.ok(Math.abs(s.books.FUNDING.funding-cash)<1e-10);
 s=advanceSuite(s,{...fundingFrame(start+300000),prints:[{...receipt,markPrice:100}]});assert.ok(Math.abs(s.books.FUNDING.funding-cash)<1e-10);assert.deepEqual(positionAudit(s.books.FUNDING.positions[0]).issues,[]);
});
test('missing FX, unknown source timestamp, min quantity, near settlement and low balance fail closed',()=>{
 for(const kind of ['fx','source','spec','settlement','balance']){let s=initialSuite(start);if(kind==='balance')s.books.FUNDING.balance=100;
 for(let i=0;i<3;i++){const f=fundingFrame(start+i*60000);const m=f.funding!.markets[0];if(kind==='fx')m.quote='USDC';if(kind==='source')m.sourceTime=null;if(kind==='spec')m.minShares=100;if(kind==='settlement')m.fundingNext=f.now+10000;s=advanceSuite(s,f);}
 assert.equal(s.fundingAutomation!.runs.length,0,kind);}
});
test('three independent bad carry observations trigger limit exits; stale data never creates negative samples',()=>{
 let s=heldFunding();for(let i=0;i<3;i++){const f=fundingFrame(start+180000+i*60000);f.funding!.markets[0].funding=.0004;s=advanceSuite(s,f);if(i<2)assert.equal(run(s).stage,'HOLDING');}assert.equal(run(s).stage,'EXIT_PENDING');assert.ok(run(s).orders.some(o=>o.purpose==='CLOSE'));
 s=heldFunding();for(let i=0;i<3;i++)s=advanceSuite(s,{now:start+180000+i*60000,errors:[],prints:[]});assert.equal(run(s).negativeSamples,0);assert.equal(s.books.FUNDING.positions[0].stale,true);
});
test('durable restart retains active intents, fills and idempotent bookkeeping',async()=>{
 const s=throughFunding(pendingFunding(),start+125000,'OPEN',40),writes=suiteWrites(s),loaded=await readSuite(async k=>writes[k]);assert.deepEqual(loaded,s);
 const next=throughFunding(loaded!,start+130000);assert.equal(run(next).stage,'HOLDING');assert.equal(run(next).fills.length,2);
 assert.equal(advanceSuite(next,fundingFrame(start+130000)),next);
});
test('changed contract identity cannot fill a resting order or silently hedge a different instrument',()=>{
 let s=pendingFunding();const f=fundingFrame(start+125000);const id=run(s).firstMarketId,m=f.funding!.markets.find(m=>m.id===id)!;m.asset='OTHER';m.symbol='OTHERUSDT';m.bids=[{price:99.98,shares:10000}];m.asks=[{price:99.99,shares:10000}];
 s=advanceSuite(s,f);assert.equal(run(s).fills.length,0);assert.equal(run(s).stage,'CANCELLED');
});
test('missing source frame breaks stability instead of reusing old confirmations immediately after recovery',()=>{
 let s=pendingFunding();s=advanceSuite(s,{now:start+125000,errors:[],prints:[]});assert.equal(run(s).stage,'CANCELLED');
 s=advanceSuite(s,fundingFrame(start+180000));assert.equal(s.fundingAutomation!.runs.length,1);assert.equal(s.fundingAutomation!.candidates.find(p=>p.key.startsWith('Binance'))!.confirmations,1);
});
test('a tiny first-side partial below the hedge order minimum is recorded and enters exception',()=>{
 let s=pendingFunding();const f=fundingFrame(start+125000);f.funding!.markets[0].bids=[{price:99.98,shares:.004}];f.funding!.markets[0].asks=[{price:99.99,shares:.004}];s=advanceSuite(s,f);
 assert.equal(run(s).fills.length,1);assert.equal(run(s).fills[0].qty,.001);assert.equal(run(s).stage,'EXCEPTION');assert.ok(s.books.FUNDING.fees>0);
});
test('USDC funding without historical settlement FX stays a benchmark and never becomes cash',()=>{
 let s=initialSuite(start);for(let i=0;i<3;i++){const f=fundingFrame(start+i*60000);f.funding!.markets[1].quote='USDC';f.funding!.markets[1].activity!.quote='USDC';f.funding!.fx={bid:.999,ask:1.001,sourceTime:f.now,receivedAt:f.now,source:'fixture'};s=advanceSuite(s,f);}
 for(const dt of [125000,130000]){const f=fundingFrame(start+dt);f.funding!.markets[1].quote='USDC';f.funding!.markets[1].activity!.quote='USDC';f.funding!.fx={bid:.999,ask:1.001,sourceTime:f.now,receivedAt:f.now,source:'fixture'};
 for(const o of run(s).orders.filter(o=>o.status==='WORKING')){const m=f.funding!.markets.find(m=>m.id===o.marketId)!;m.bids=[{price:o.price+(o.side==='LONG'?-.02:.01),shares:10000}];m.asks=[{price:o.price+(o.side==='LONG'?-.01:.02),shares:10000}];}s=advanceSuite(s,f);}
 assert.equal(run(s).stage,'HOLDING');const l=s.books.FUNDING.positions[0].legs.find(l=>l.quote==='USDC')!;const f=fundingFrame(start+180000);f.funding!.markets[1].quote='USDC';f.funding!.markets[1].activity!.quote='USDC';f.funding!.fx={bid:.999,ask:1.001,sourceTime:f.now,receivedAt:f.now,source:'fixture'};
 f.prints=[{asset:'CXMT',venue:l.venue,symbol:l.symbol,at:start+150000,rate:.001,kind:'Regular',markPrice:100,verified:true}];s=advanceSuite(s,f);assert.equal(s.books.FUNDING.funding,0);assert.ok(s.books.FUNDING.benchmark!==0);assert.deepEqual(positionAudit(s.books.FUNDING.positions[0]).issues,[]);
});
