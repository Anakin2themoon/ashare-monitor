import {test} from 'node:test';import assert from 'node:assert/strict';
import {bookPnl,positionPnl} from '../lib/paper-pnl.ts';
import {initialSuite,advanceSuite,type SuitePosition,type SuiteFrame} from '../lib/paper-suite.ts';
import type {Snapshot} from '../lib/market-types.ts';
const now=Date.parse('2026-10-31T02:00:00Z');
test('realized PnL includes archived trades and excludes open fees/funding cash flows and deposits',()=>{
 const b=initialSuite(now).books.CN;b.balance=30101;b.equity=30106;b.benchmark=123456;b.positions=[{status:'OPEN',fees:2,funding:3,unrealized:5,stale:false} as SuitePosition];
 assert.deepEqual(bookPnl(b),{realized:100,floating:6,total:106,stale:0});assert.equal(bookPnl(b).total,b.equity-b.capitalTotal!);
});
test('closed net PnL counts actual fees and confirmed funding once',()=>{assert.equal(positionPnl({status:'CLOSED',gross:50,fees:4,funding:-2} as SuitePosition),44);});
test('legacy capital top-up happens once and never becomes trading PnL',()=>{
 let s=initialSuite(now);const b=s.books.CN;delete b.capitalTotal;b.balance=10020;b.equity=10020;b.peak=10020;b.dayStart=10020;s.strategyPolicyVersion=4;
 assert.equal(bookPnl(b).realized,20);s=advanceSuite(s,{now,prints:[],errors:[]});assert.equal(s.books.CN.balance,30020);assert.equal(bookPnl(s.books.CN).total,20);assert.equal(s.study!.baseline.CN.equity,30020);assert.ok(s.events.some(e=>e.type==='PAPER_DEPOSIT'));
 s=advanceSuite(s,{now:now+60000,prints:[],errors:[]});assert.equal(s.books.CN.balance,30020);assert.equal(bookPnl(s.books.CN).total,20);
});
function frame(at:number):SuiteFrame{const cn={at,assets:[{id:'CXMT',code:'688825.SH',region:'CN',currency:'CNY'}],aquotes:{CXMT:{price:666,sourceTime:Date.parse('2026-10-30T07:00:00Z'),receivedAt:at}},markets:[{id:'Binance:CXMT',asset:'CXMT',venue:'Binance',symbol:'CXMTUSDT',quote:'USDT',bids:[{price:103,shares:10000}],asks:[{price:103.1,shares:10000}],sourceTime:at,status:'trading',mapping:'verified',priceTick:.01,activity:{notional:1e9,quote:'USDT',observedAt:at,window:'rolling24h',source:'fixture'},quantityStep:.001,maxShares:1000,makerFee:.0002,funding:.00001,fundingHours:1,fundingObservedAt:at,fundingKind:'predicted',mark:100,index:100}],fx:null,health:[]} as unknown as Snapshot;return {now:at,cn,prints:[],errors:[]};}
test('new spread limit order reserves a 10000 U budget including opening fee, without fees before fill',()=>{
 let s=initialSuite(now);for(let i=0;i<3;i++)s=advanceSuite(s,frame(now+i*60000));const o=s.orders!.find(o=>o.status==='WORKING')!,l=o.legs[0];assert.ok(l.notional>9900);assert.ok(l.notional+l.notional*l.feeRate<=10000+.000001);assert.equal(s.books.CN.balance,30000);assert.equal(s.books.CN.fees,0);
});
test('upgrade cancels old-size entry orders but never rescales an existing fill',()=>{
 let s=initialSuite(now);for(let i=0;i<3;i++)s=advanceSuite(s,frame(now+i*60000));const old=s.orders![0];old.legs[0].qty=10;old.legs[0].notional=1031;s.strategyPolicyVersion=4;s.books.CN.positions=[{id:'legacy-filled',asset:'OLD',status:'OPEN',openedAt:now,legs:[{marketId:'old',qty:20,entry:100,entryFX:1,notional:2000,side:'SHORT',feeRate:.0005,settlements:{},funding:0,benchmark:0}],fees:1,funding:0,unrealized:0,benchmark:0,gross:0,stale:true,negativeSamples:0} as SuitePosition];
 s=advanceSuite(s,frame(now+180000));assert.equal(s.orders!.find(o=>o.id===old.id)!.status,'CANCELLED');assert.equal(s.books.CN.positions[0].legs[0].qty,20);assert.equal(s.books.CN.positions[0].legs[0].notional,2000);
});
