import test from 'node:test';import assert from 'node:assert/strict';
import type {Market,Snapshot} from '../lib/market-types';import {DEFAULT_SETTINGS} from '../lib/market-types.ts';
import {annualFunding,calculateAnnualFundingPairs,calculateFundingPairs,settlementCount} from '../lib/funding-engine.ts';
import {lighterRate,lighterTime,validateExtraVenues} from '../lib/extra-venues.ts';
const now=Date.parse('2026-10-21T08:10:00Z');
function market(id:string,extra:Partial<Market>={}):Market{return {id,asset:'NVDA',venue:id==='a'?'Gate':'Bitget',symbol:'NVDAUSDT',quote:'USDT',bids:[{price:99,shares:1000}],asks:[{price:100,shares:1000}],sourceTime:now,receivedAt:now,status:'trading',mapping:'verified',fee:0,funding:.001,fundingHours:8,fundingObservedAt:now,fundingNext:now+900000,fundingKind:'predicted',mark:100,index:100,evidence:'test',quantityStep:.01,...extra};}
function snap(a:Market,b:Market):Snapshot{return {region:'US',assets:[{id:'NVDA',name:'Nvidia',code:'NVDA',gate:'NVDA',sector:'tech'}],markets:[a,b],aquotes:{},at:now,health:[],fx:null,mode:'live',pollingSeconds:15};}
const settings={...DEFAULT_SETTINGS,budget:1000,holdHours:1,residualBps:0,exitBps:0,bufferBps:0};
test('annual returns use fixed capital without compounding, deducting one round trip',()=>{
 const a=annualFunding(1,10000,20);
 assert.equal(a.annualIncome,8760);assert.equal(a.apr,.876);assert.equal(a.costRate,.002);
 assert.equal(a.annualNet,8740);assert.ok(Math.abs(a.netApr!-.874)<1e-12);
 assert.equal(annualFunding(0,10000,20).apr,0);assert.ok(annualFunding(0,10000,20).netApr!<0);
 assert.equal(annualFunding(null,10000,0).apr,null);assert.equal(annualFunding(1,0,0).apr,null);
 assert.ok(annualFunding(-1,10000,0).apr!<0);assert.equal(annualFunding(1e308,1,0).apr,null);
 assert.equal('apy' in a,false);
});
test('annual funding ranking ignores short hold settings, retains missing-data gates and normalizes periods',()=>{
 const snapshot=snap(market('a',{funding:.001,fundingHours:1}),market('b',{funding:.002,fundingHours:8}));
 const a=calculateAnnualFundingPairs(snapshot,{...settings,budget:100,holdHours:.1},now),b=calculateAnnualFundingPairs(snapshot,{...settings,budget:9000,holdHours:100},now);
 assert.deepEqual(a,b);assert.equal(a[0].long.id,'b');assert.equal(a[0].short.id,'a');
 assert.ok(a[0].netApr!>a[1].netApr!);assert.ok(Math.abs(a[0].apr!-a[0].hourly!*8760/10000)<1e-12);
 const missing=calculateAnnualFundingPairs(snap(market('a',{funding:null}),market('b')),settings,now);
 assert.equal(missing[0].netApr,null);assert.ok(missing[0].reasons.length>0);
});
test('each leg targets 5000U independently and residual share exposure is explicit',()=>{
 const p=calculateAnnualFundingPairs(snap(market('a',{funding:.001}),market('b',{funding:.002,mark:200,bids:[{price:200,shares:1000}],asks:[{price:201,shares:1000}]})),settings,now).find(p=>p.long.id==='a')!;
 assert.equal(p.longLeg.amount,5000);assert.equal(p.shortLeg.amount,5000);assert.equal(p.longLeg.shares,50);assert.equal(p.shortLeg.shares,25);
 assert.equal(p.shareExposure,25);assert.equal(p.capital,10000);assert.equal(p.totalNotional,10000);
 assert.equal(p.hourly,(-50*100*.001+25*200*.002)/8);
 assert.equal(p.allCosts,75);assert.equal(p.annualNet,p.hourly!*8760-75);assert.equal(p.netApr,p.annualNet!/10000);
});
test('cost audit counts four taker fees once and separates quoted costs from 20U default reserves',()=>{
 const p=calculateAnnualFundingPairs(snap(market('a',{fee:.0006}),market('b',{fee:.00075,mark:200,bids:[{price:200,shares:1000}],asks:[{price:201,shares:1000}]})),{...DEFAULT_SETTINGS},now).find(p=>p.long.id==='a')!;
 assert.ok(Math.abs(p.longLeg.openFee!-3)<1e-12);assert.ok(Math.abs(p.longLeg.closeFee!-2.97)<1e-12);
 assert.equal(p.shortLeg.openFee,3.75);assert.ok(Math.abs(p.shortLeg.closeFee!-3.76875)<1e-12);
 assert.ok(Math.abs(p.feeTotal!-13.48875)<1e-12);assert.equal(p.spreadTotal,75);
 assert.equal(p.residualReserve,5);assert.equal(p.exitReserve,10);assert.equal(p.bufferReserve,5);
 assert.equal(p.reserveTotal,20);assert.ok(Math.abs(p.allCosts!-108.48875)<1e-10);
 assert.equal(p.longLeg.feeEstimated,false);
 const noReserves=calculateAnnualFundingPairs(snap(market('a',{fee:.0006}),market('b',{fee:.00075,mark:200,bids:[{price:200,shares:1000}],asks:[{price:201,shares:1000}]})),settings,now).find(p=>p.long.id==='a')!;
 assert.equal(noReserves.reserveTotal,0);assert.equal(p.allCosts!-noReserves.allCosts!,20);
});
test('zero public fees stay zero, missing fees use bps/10000, and depth or FX gaps never invent total cost',()=>{
 const p=calculateAnnualFundingPairs(snap(market('a',{fee:0}),market('b',{fee:null})),{...settings,feeBps:9},now).find(p=>p.long.id==='a')!;
 assert.equal(p.longLeg.fees,0);assert.equal(p.longLeg.feeEstimated,false);assert.equal(p.shortLeg.feeRate,.0009);assert.equal(p.shortLeg.feeEstimated,true);
 const q=calculateAnnualFundingPairs(snap(market('a',{asks:[]}),market('b')),settings,now).find(p=>p.long.id==='a')!;assert.equal(q.allCosts,null);
 const f=calculateAnnualFundingPairs(snap(market('a',{quote:'USDC'}),market('b')),settings,now).find(p=>p.long.id==='a')!;assert.equal(f.allCosts,null);
});
test('USDC bid/ask conversion costs are in the roundtrip once, with fees on converted turnover',()=>{
 const snapshot=snap(market('a',{quote:'USDC',fee:.001}),market('b',{fee:0}));
 snapshot.fx={bid:.9,ask:1.1,sourceTime:now,receivedAt:now,source:'test'};
 const p=calculateAnnualFundingPairs(snapshot,settings,now).find(p=>p.long.id==='a')!;
 assert.ok(Math.abs(p.longLeg.amount!-4999.5)<1e-9);assert.ok(Math.abs(p.longLeg.exitAmount!-4049.595)<1e-9);
 assert.ok(Math.abs(p.longLeg.spread!-949.905)<1e-9);assert.ok(Math.abs(p.longLeg.fees!-9.049095)<1e-9);
 assert.ok(Math.abs(p.quotedCost!-(p.longLeg.spread!+p.shortLeg.spread!+9.049095))<1e-9);
});
test('lot rounding leaves cash in the 10000U denominator and each 5000U leg needs depth',()=>{
 const p=calculateAnnualFundingPairs(snap(market('a',{quantityStep:1,asks:[{price:103,shares:1000}]}),market('b',{quantityStep:1,bids:[{price:107,shares:1000}],asks:[{price:108,shares:1000}]})),settings,now).find(p=>p.long.id==='a')!;
 assert.ok(p.longLeg.amount!<=5000);assert.ok(p.shortLeg.amount!<=5000);assert.ok(p.totalNotional!<10000);
 assert.equal(p.apr,p.hourly!*8760/10000);
 const thin=calculateAnnualFundingPairs(snap(market('a',{asks:[{price:100,shares:20}]}),market('b')),settings,now).find(p=>p.long.id==='a')!;
 assert.ok(thin.reasons.some(r=>r.includes('5000U开仓深度不足')));
});
test('funding cashflow uses matched shares, signed rates, mark notionals and discrete counts',()=>{
 const rows=calculateFundingPairs(snap(market('a',{funding:.01}),market('b',{funding:.02})),settings,now);const p=rows.find(p=>p.long.id==='a')!;
 assert.equal(p.shares,10);assert.equal(p.scheduled,10);assert.equal(p.continuous,1.25);assert.equal(p.allCosts,20);assert.equal(p.netFunding,-10);assert.ok(p.reasons.some(r=>r.startsWith('\u5bb9\u91cf\u00b7')));
});
test('no settlement inside horizon earns zero, even when continuous funding looks positive',()=>{
 const p=calculateFundingPairs(snap(market('a',{funding:0}),market('b',{funding:.1})),{...settings,holdHours:.1},now).find(p=>p.long.id==='a')!;
 assert.equal(p.longPayments,0);assert.equal(p.shortPayments,0);assert.equal(p.scheduled,0);assert.equal(p.netFunding,-20);assert.ok(p.continuous!>0);
});
test('negative long funding receives and normalization can reverse naive high/low fee direction',()=>{
 const rows=calculateFundingPairs(snap(market('a',{funding:-.002,fundingHours:1}),market('b',{funding:-.001,fundingHours:8})),settings,now);const p=rows.find(p=>p.long.id==='a')!;assert.ok(p.hourly!>0);
 const q=calculateFundingPairs(snap(market('a',{funding:.001,fundingHours:1}),market('b',{funding:.002,fundingHours:8})),settings,now).find(p=>p.long.id==='a')!;assert.ok(q.hourly!<0);
});
test('entry cross-venue price gap is not booked as a funding profit',()=>{
 const p=calculateFundingPairs(snap(market('a',{funding:0}),market('b',{funding:0,mark:200,bids:[{price:199,shares:1000}],asks:[{price:200,shares:1000}]})),settings,now).find(p=>p.long.id==='a')!;
 assert.ok(p.gross!>900);assert.equal(p.netFunding,-20);
});
test('unknown schedules, historical/stale rates, near-settlement risk and missing FX are explicit',()=>{
 const p=calculateFundingPairs(snap(market('a',{fundingNext:null,fundingKind:'historical',fundingObservedAt:now-150001}),market('b',{fundingNext:now+30000,quote:'USDC'})),settings,now)[0];
 assert.equal(p.scheduled,null);assert.ok(p.reasons.some(r=>r.includes('预估')));assert.ok(p.reasons.some(r=>r.includes('过期')));assert.ok(p.reasons.some(r=>r.includes('60秒')));assert.ok(p.reasons.some(r=>r.includes('汇率')));
 assert.equal(settlementCount(now,8,1,now),null);assert.equal(settlementCount(now+1000,0,1,now),null);
});
test('Lighter percent rate and microsecond book time are converted once, missing stays null',()=>{
 assert.equal(lighterRate('0.0004'),.000004);assert.equal(lighterRate(''),null);assert.equal(lighterRate(null),null);assert.equal(lighterRate('0'),0);assert.equal(lighterTime(1792571624797434),1792571624797.434);assert.equal(lighterTime(null),null);
 assert.equal(validateExtraVenues({collectedAt:now,bitget:{specs:[],tickers:[],funding:[]},lighter:{details:[],quotes:{}}},now),true);assert.equal(validateExtraVenues({collectedAt:now+120000},now),false);
});

test('invalid time windows cannot contribute a numerical spread or APR',()=>{
 for(const change of [{fundingNext:null},{fundingNext:now},{fundingObservedAt:now+1},{fundingObservedAt:now-150001}]){
  const input=snap(market('a',change),market('b'));
  const row=calculateAnnualFundingPairs(input,settings,now)[0];
  assert.equal(row.netApr,null);
  assert.equal(row.apr,null);
  assert.equal(calculateFundingPairs(input,settings,now)[0].netFunding,null);
 }
});
