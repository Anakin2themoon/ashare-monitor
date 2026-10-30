import {test} from 'node:test';import assert from 'node:assert/strict';
import {advanceSuite,initialSuite,spreadReference,type SuiteFrame} from '../lib/paper-suite.ts';
import {suiteWrites,readSuite} from '../lib/paper-suite-storage.ts';
import type {Market,Snapshot} from '../lib/market-types.ts';
import {usSession} from '../lib/equity-reference.ts';
import seedIndex from '../data/paper-index-universe.json' with {type:'json'};
const indexAt=(now:number)=>({...seedIndex,retrievedAt:now});
const start=Date.parse('2026-10-30T02:00:00Z');
function market(venue:'Binance'|'Bitget',now:number,bid=103,ask=103.1):Market{return {id:venue+':CXMT',asset:'CXMT',venue,symbol:venue==='Binance'?'CXMTUSDT':'CXMTUSDT',quote:'USDT',bids:[{price:bid,shares:10000}],asks:[{price:ask,shares:10000}],sourceTime:now,receivedAt:now,status:'trading',mapping:'verified',fee:.0009,funding:venue==='Binance'?.00001:.0002,fundingHours:1,fundingObservedAt:now,fundingNext:now+1800000,fundingKind:'predicted',mark:100,index:100,evidence:'fixture',quantityStep:.001,minShares:.001,minNotional:1,maxShares:1000};}
function snap(now:number,spread=true):Snapshot{return {at:now,assets:[{id:'CXMT',name:'test',code:'688825.SH',gate:'',sector:'test',region:'CN',currency:'CNY'}],aquotes:{CXMT:{price:666,bid:null,ask:null,sourceTime:now,receivedAt:now,source:'fixture'}},markets:spread?[market('Binance',now)]:[market('Binance',now,99.99,100.01),market('Bitget',now,100,100.02)],health:[],fx:null,mode:'live',pollingSeconds:60};}
const frame=(now:number):SuiteFrame=>({now,cn:snap(now),prints:[],errors:[]});
function openSpread(){let s=initialSuite(start);for(let i=0;i<3;i++)s=advanceSuite(s,frame(start+i*60000));return s;}
test('three independent source samples open CN premium short; no real mode; budget and capital isolated',()=>{
 const s=openSpread(),b=s.books.CN;assert.equal(b.positions.length,1);assert.equal(b.positions[0].legs[0].side,'SHORT');assert.ok(b.positions[0].legs[0].notional<=2000);assert.equal(s.books.US.balance,10000);assert.equal(s.books.FUNDING.balance,10000);assert.ok(b.fees>0);assert.throws(()=>advanceSuite({...s,mode:'live'} as any,frame(start+240000)));
});
test('unchanged quote timestamps cannot create confirmations',()=>{let s=initialSuite(start);for(let i=0;i<5;i++)s=advanceSuite(s,{...frame(start+i*20000),cn:snap(start)});assert.equal(s.books.CN.positions.length,0);});
test('missing/over-age reference and extreme dislocation fail closed',()=>{
 const q=snap(start);q.aquotes.CXMT.sourceTime=start-151000;assert.ok(spreadReference(q,q.markets[0],start).reasons.some(r=>r.includes('过期')));q.aquotes.CXMT.sourceTime=start;q.markets[0].bids[0].price=120;q.markets[0].asks[0].price=121;assert.ok(spreadReference(q,q.markets[0],start).reasons.some(r=>r.includes('10%')));
});
test('25 percent book participation gate resets confirmations until depth is sufficient',()=>{let s=initialSuite(start);for(let i=0;i<3;i++){const f=frame(start+i*60000);f.cn!.markets[0].bids[0].shares=.001;s=advanceSuite(s,f);}assert.equal(s.books.CN.positions.length,0);s=advanceSuite(s,frame(start+180000));assert.equal(s.books.CN.positions.length,0);assert.equal(s.books.CN.candidates[0].confirmations,1);});
test('convergence closes at future executable book and accounts open plus close fees',()=>{let s=openSpread();const p=s.books.CN.positions[0],entry=p.legs[0].entry,qty=p.legs[0].qty;const f=frame(start+180000);f.cn!.markets[0].bids[0].price=99.99;f.cn!.markets[0].asks[0].price=100.01;s=advanceSuite(s,f);const done=s.books.CN.positions[0];assert.equal(done.status,'CLOSED');assert.ok(done.gross>0);assert.ok(Math.abs(done.gross-(entry-done.legs[0].lastPrice)*qty)<1e-8);assert.ok(Math.abs(s.books.CN.balance-(10000+done.gross-done.fees+done.funding))<1e-8);});
test('pause with missing book keeps marked stale position open instead of fabricating an exit',()=>{let s=openSpread();s.enabled=false;const f=frame(start+180000);f.cn!.markets[0].bids=[];s=advanceSuite(s,f);assert.equal(s.books.CN.positions[0].status,'OPEN');assert.equal(s.books.CN.positions[0].stale,true);assert.ok(s.books.CN.positions[0].pendingExit);});
function openFunding(){let s=initialSuite(start);for(let i=0;i<3;i++)s=advanceSuite(s,{now:start+i*60000,funding:snap(start+i*60000,false),prints:[],errors:[]});return s;}
test('positive funding carry opens long low rate short high rate with two capped 5000 U legs',()=>{const s=openFunding(),p=s.books.FUNDING.positions[0];assert.ok(p);assert.equal(p.legs[0].venue,'Binance');assert.equal(p.legs[1].venue,'Bitget');assert.equal(p.legs.length,2);assert.ok(p.legs.every(l=>l.notional<=5000));assert.ok((p.entryApr??0)>.05);assert.equal(s.books.CN.positions.length,0);});
test('settled cash is idempotent; missing mark only benchmark; revised mark reconciles once after close',()=>{
 let s=openFunding();const p=s.books.FUNDING.positions[0],at=start+150000,prints=p.legs.map(l=>({asset:'CXMT',venue:l.venue,symbol:l.symbol,at,rate:.001,kind:'Regular',verified:true})),f:SuiteFrame={now:start+180000,funding:snap(start+180000,false),prints,errors:[]};
 const balance=s.books.FUNDING.balance;s=advanceSuite(s,f);assert.equal(s.books.FUNDING.balance,balance);assert.equal(s.books.FUNDING.funding,0);assert.ok(s.books.FUNDING.positions[0].legs.every(l=>Object.values(l.settlements).length===1));
 const corrected={...prints[0],markPrice:100};s=advanceSuite(s,{...f,now:start+240000,prints:[corrected,prints[1]]});const cash=-p.legs[0].qty*100*.001;assert.ok(Math.abs(s.books.FUNDING.funding-cash)<1e-8);
 s=advanceSuite(s,{...f,now:start+300000,prints:[corrected,prints[1]]});assert.ok(Math.abs(s.books.FUNDING.funding-cash)<1e-8);
});
test('funding pair cannot one-sided close when reverse depth disappears',()=>{let s=openFunding();s.enabled=false;const snapshot=snap(start+180000,false);snapshot.markets[1].asks=[];s=advanceSuite(s,{now:start+180000,funding:snapshot,prints:[],errors:[]});assert.equal(s.books.FUNDING.positions[0].status,'OPEN');assert.equal(s.books.FUNDING.positions[0].stale,true);});
test('US account uses current session and live USD/USDT; old session cannot enter',()=>{
 const us=(now:number)=>{const d=snap(now);d.assets[0]={...d.assets[0],id:'AAPL',region:'US',currency:'USD'};d.aquotes={AAPL:{...d.aquotes.CXMT,price:100,currency:'USD',session:usSession(now)}};d.markets[0]={...d.markets[0],asset:'AAPL',id:'Binance:AAPLUSDT',symbol:'AAPLUSDT'};d.usdFx={bid:.9999,ask:1.0001,observedAt:now,tradeTime:null,source:'Kraken'};return d;};
 let s=initialSuite(start);for(let i=0;i<3;i++){const now=start+i*60000;s=advanceSuite(s,{now,us:us(now),indexUniverse:indexAt(now),prints:[],errors:[]});}assert.equal(s.books.US.positions.length,1);assert.equal(s.books.CN.positions.length,0);
 let blocked=initialSuite(start);for(let i=0;i<3;i++){const now=start+i*60000,d=us(now);d.aquotes.AAPL.session='美股常规时段';blocked=advanceSuite(blocked,{now,us:d,indexUniverse:indexAt(now),prints:[],errors:[]});}assert.equal(blocked.books.US.positions.length,0);
});
test('funding rate reversal needs three distinct valid samples and closes both legs with cash conserved',()=>{
 let s=openFunding();for(let i=3;i<6;i++){const now=start+i*60000,d=snap(now,false);d.markets[0].funding=.0004;s=advanceSuite(s,{now,funding:d,prints:[],errors:[]});if(i<5)assert.equal(s.books.FUNDING.positions[0].status,'OPEN');}
 const b=s.books.FUNDING,p=b.positions[0];assert.equal(p.status,'CLOSED');assert.ok(p.exitReason?.includes('连续3'));assert.ok(Math.abs(b.balance-(10000+p.gross-p.fees+p.funding))<1e-8);
});
test('mapping pending and USDC missing FX block entries; mark-to-exit charges book spread immediately',()=>{
 const s=openSpread();assert.ok(s.books.CN.equity<s.books.CN.balance);
 let x=initialSuite(start);for(let i=0;i<3;i++){const now=start+i*60000,d=snap(now);d.markets[0].quote='USDC';x=advanceSuite(x,{now,cn:d,prints:[],errors:[]});}assert.equal(x.books.CN.positions.length,0);
});
test('suite storage roundtrip uses bounded values and rejects missing chunks',async()=>{const s=openSpread();s.events=Array.from({length:1000},(_,i)=>({id:i,at:start,book:'CN' as const,type:'test',message:'测试'.repeat(100)}));const writes=suiteWrites(s);assert.ok(Object.values(writes).filter(x=>typeof x==='string').every(x=>Buffer.byteLength(x as string)<128000));assert.deepEqual(await readSuite(async k=>writes[k]),s);delete writes['paper-suite:1'];await assert.rejects(readSuite(async k=>writes[k]));});
