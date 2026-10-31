import test from 'node:test';
import assert from 'node:assert/strict';
import type {Market,Snapshot} from '../lib/market-types';
import {DEFAULT_SETTINGS} from '../lib/market-types.ts';
import {calculateCrossVenuePairs} from '../lib/cross-venue-engine.ts';
const now=Date.parse('2026-10-22T08:10:00Z');
const s={...DEFAULT_SETTINGS,budget:1000,holdHours:8,residualBps:0,exitBps:0,bufferBps:0};
function market(id:string,extra:Partial<Market>={}):Market{return {id,asset:'NVDA',venue:id==='a'?'Gate':'Bitget',symbol:'NVDAUSDT',quote:'USDT',bids:[{price:99,shares:100}],asks:[{price:100,shares:100}],sourceTime:now,receivedAt:now,status:'trading',mapping:'verified',fee:0,funding:0,fundingHours:8,fundingObservedAt:now,fundingNext:now+3600000,fundingKind:'predicted',mark:100,index:100,evidence:'test',quantityStep:.01,...extra};}
function snap(...markets:Market[]):Snapshot{return {region:'US',assets:[{id:'NVDA',name:'Nvidia',code:'NVDA',gate:'NVDA',sector:'tech'}],markets,aquotes:{},at:now,health:[],fx:null,mode:'live',pollingSeconds:15};}
const close=(a:number|null,b:number)=>assert.ok(a!==null&&Math.abs(a-b)<1e-9,`${a} != ${b}`);
test('all CEX/DEX ordered directions are considered, including negative opening basis',()=>{
 const ps=calculateCrossVenuePairs(snap(market('a'),market('b'),market('c',{venue:'Lighter',quote:'USDT'})),s,now);
 assert.equal(ps.length,6);assert.equal(new Set(ps.map(p=>p.id)).size,6);assert.ok(ps.some(p=>p.buy.venue==='Lighter'));assert.ok(ps.some(p=>p.sell.venue==='Lighter'));
 const p=calculateCrossVenuePairs(snap(market('a'),market('b',{funding:.03})),s,now).find(p=>p.buy.id==='a')!;
 assert.ok(p.gapPct!<0);close(p.funding,30);close(p.carryNet,10);assert.ok(p.reasons.some(r=>r.startsWith('\u5bb9\u91cf\u00b7')));
});
test('opening cross basis is conditional profit, not carry income or immediate profit',()=>{
 const ps=calculateCrossVenuePairs(snap(market('a'),market('b',{bids:[{price:103,shares:100}],asks:[{price:104,shares:100}]})),s,now);
 const p=ps.find(p=>p.buy.id==='a')!;close(p.gross,30);close(p.net,30);close(p.closingBasis,50);close(p.spread,20);close(p.carryNet,-20);
 const r=ps.find(p=>p.buy.id==='b')!;assert.ok(r.net!<0);assert.ok(r.carryNet!<0);
 close(p.maxClosingBasis,30);assert.equal(p.maxClosingBasis!>p.closingBasis!,false);
});
test('funding uses correct index/mark basis, native intervals and actual settlement counts',()=>{
 const p=calculateCrossVenuePairs(snap(market('a',{funding:-.001,fundingHours:1,fundingNext:now+1800000,fundingBase:'index',index:200,mark:999}),market('b',{funding:.002,fundingHours:8,fundingNext:now+4*3600000,mark:150})),s,now).find(p=>p.buy.id==='a')!;
 close(p.longLeg.perSettlement,2);close(p.shortLeg.perSettlement,3);assert.equal(p.longLeg.payments,8);assert.equal(p.shortLeg.payments,1);close(p.funding,19);close(p.hourly,2.375);
});
test('funding receipts haircut does not discount payments',()=>{
 const p=calculateCrossVenuePairs(snap(market('a',{funding:.01}),market('b',{funding:.03})),s,now).find(p=>p.buy.id==='a')!;
 close(p.longLeg.scheduled,-10);close(p.shortLeg.scheduled,30);close(p.funding,20);close(p.stressFunding,5);close(p.stressCarryNet,-15);
});
test('four fees use respective entry and exit notionals; reserves counted once',()=>{
 const p=calculateCrossVenuePairs(snap(market('a',{fee:.001}),market('b',{fee:.002,bids:[{price:103,shares:100}],asks:[{price:104,shares:100}]})),{...s,residualBps:10,exitBps:20,bufferBps:10},now).find(p=>p.buy.id==='a')!;
 close(p.fees,1+.99+2.06+2.08);close(p.costs.residual,1.015);close(p.costs.exit,2.03);close(p.costs.buffer,1.015);
 close(p.net,30-6.13-4.06);close(p.carryNet,-20-6.13-4.06);
 close(p.maxClosingBasis,30-6.13-2.03-1.015);
});
test('USDC conversion pays ask and receives bid for entries, exits and funding',()=>{
 const snapshot=snap(market('a',{quote:'USDC',funding:.001}),market('b',{funding:.002}));snapshot.fx={bid:.99,ask:1.01,sourceTime:now,receivedAt:now,source:'test'};
 const p=calculateCrossVenuePairs(snapshot,s,now).find(p=>p.buy.id==='a')!;
 close(p.buyPrice,101);close(p.longLeg.exit,98.01);close(p.longLeg.perSettlement,-p.shares*100*.001*1.01);close(p.shortLeg.perSettlement,p.shares*100*.002);
});
test('missing/old funding, unknown settlement and shallow exits cannot qualify',()=>{
 for(const patch of [{fundingKind:'historical' as const},{fundingObservedAt:now-150001},{fundingNext:null},{bids:[{price:99,shares:.01}]},{sourceTime:now-6000}]){
  const p=calculateCrossVenuePairs(snap(market('a',patch),market('b',{funding:.1})),s,now).find(p=>p.buy.id==='a')!;assert.ok(p.reasons.length>0);
  if(patch.fundingNext===null){assert.equal(p.funding,null);assert.equal(p.net,null);assert.equal(p.carryNet,null);}
 }
});
test('no funding event within holding period produces zero, rather than continuous income',()=>{
 const p=calculateCrossVenuePairs(snap(market('a'),market('b',{funding:.1})),{...s,holdHours:.5},now).find(p=>p.buy.id==='a')!;
 close(p.funding,0);close(p.carryNet,-20);assert.equal(p.longLeg.payments,0);
});
test('unfavourable funding can erase a positive opening basis',()=>{
 const p=calculateCrossVenuePairs(snap(market('a',{funding:.04}),market('b',{bids:[{price:103,shares:100}],asks:[{price:104,shares:100}]})),s,now).find(p=>p.buy.id==='a')!;
 close(p.gross,30);close(p.funding,-40);close(p.net,-10);assert.equal(p.carryBreakEvenHours,null);
});
test('annual carry APR uses actual total notional, one round trip and no compounding',()=>{
 const snapshot=snap(market('a'),market('b',{funding:.001}));
 const a=calculateCrossVenuePairs(snapshot,s,now).find(p=>p.buy.id==='a')!,b=calculateCrossVenuePairs(snapshot,{...s,holdHours:8760},now).find(p=>p.buy.id==='a')!;
 close(a.netApr,(.125*8760-20)/1990);assert.equal(a.netApr,b.netApr);close(b.carryNet,.125*8760-20);
});
test('same venue is not cross-venue, and future FX cannot qualify',()=>{
 const snapshot=snap(market('a'),market('b',{venue:'Gate'}));assert.equal(calculateCrossVenuePairs(snapshot,s,now).length,0);
 snapshot.markets[1].venue='Lighter';snapshot.markets[1].quote='USDC';snapshot.fx={bid:1,ask:1,sourceTime:now+10000,receivedAt:now,source:'test'};
 assert.ok(calculateCrossVenuePairs(snapshot,s,now).every(p=>p.reasons.includes('兑换行情时钟超前')));
});
