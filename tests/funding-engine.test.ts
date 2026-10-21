import test from 'node:test';import assert from 'node:assert/strict';
import type {Market,Snapshot} from '../lib/market-types';import {DEFAULT_SETTINGS} from '../lib/market-types.ts';
import {calculateFundingPairs,settlementCount} from '../lib/funding-engine.ts';
import {lighterRate,lighterTime,validateExtraVenues} from '../lib/extra-venues.ts';
const now=Date.parse('2026-10-21T08:10:00Z');
function market(id:string,extra:Partial<Market>={}):Market{return {id,asset:'NVDA',venue:id==='a'?'Gate':'Bitget',symbol:'NVDAUSDT',quote:'USDT',bids:[{price:99,shares:100}],asks:[{price:100,shares:100}],sourceTime:now,receivedAt:now,status:'trading',mapping:'verified',fee:0,funding:.001,fundingHours:8,fundingObservedAt:now,fundingNext:now+900000,fundingKind:'predicted',mark:100,index:100,evidence:'test',quantityStep:.01,...extra};}
function snap(a:Market,b:Market):Snapshot{return {region:'US',assets:[{id:'NVDA',name:'Nvidia',code:'NVDA',gate:'NVDA',sector:'tech'}],markets:[a,b],aquotes:{},at:now,health:[],fx:null,mode:'live',pollingSeconds:15};}
const settings={...DEFAULT_SETTINGS,budget:1000,holdHours:1,residualBps:0,exitBps:0,bufferBps:0};
test('funding cashflow uses matched shares, signed rates, mark notionals and discrete counts',()=>{
 const rows=calculateFundingPairs(snap(market('a',{funding:.01}),market('b',{funding:.02})),settings,now);const p=rows.find(p=>p.long.id==='a')!;
 assert.equal(p.shares,10);assert.equal(p.scheduled,10);assert.equal(p.continuous,1.25);assert.equal(p.allCosts,20);assert.equal(p.netFunding,-10);assert.equal(p.reasons.length,0);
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
 const p=calculateFundingPairs(snap(market('a',{funding:0}),market('b',{funding:0,mark:200,bids:[{price:199,shares:100}],asks:[{price:200,shares:100}]})),settings,now).find(p=>p.long.id==='a')!;
 assert.ok(p.gross!>900);assert.equal(p.netFunding,-20);
});
test('unknown schedules, historical/stale rates, near-settlement risk and missing FX are explicit',()=>{
 const p=calculateFundingPairs(snap(market('a',{fundingNext:null,fundingKind:'historical',fundingObservedAt:now-100000}),market('b',{fundingNext:now+30000,quote:'USDC'})),settings,now)[0];
 assert.equal(p.scheduled,null);assert.ok(p.reasons.some(r=>r.includes('预估')));assert.ok(p.reasons.some(r=>r.includes('过期')));assert.ok(p.reasons.some(r=>r.includes('60秒')));assert.ok(p.reasons.some(r=>r.includes('汇率')));
 assert.equal(settlementCount(now,8,1,now),null);assert.equal(settlementCount(now+1000,0,1,now),null);
});
test('Lighter percent rate and microsecond book time are converted once, missing stays null',()=>{
 assert.equal(lighterRate('0.0004'),.000004);assert.equal(lighterRate(''),null);assert.equal(lighterRate(null),null);assert.equal(lighterRate('0'),0);assert.equal(lighterTime(1792571624797434),1792571624797.434);assert.equal(lighterTime(null),null);
 assert.equal(validateExtraVenues({collectedAt:now,bitget:{specs:[],tickers:[],funding:[]},lighter:{details:[],quotes:{}}},now),true);assert.equal(validateExtraVenues({collectedAt:now+120000},now),false);
});
