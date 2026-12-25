import test from 'node:test';
import assert from 'node:assert/strict';
import {calendars,dayStatus} from '../public/market-calendars.mjs';
import {isPartialMonth} from '../public/momentum-prices.mjs';
import {chinaSession} from '../lib/spread-engine.ts';
import {hkSession} from '../lib/hk-reference.ts';
import {usSession} from '../lib/equity-reference.ts';
import {referenceComparison} from '../lib/reference-comparison.ts';
import {cashReferenceStatus} from '../lib/us-cash-reference.ts';
import {DATA_POLICY} from '../scripts/data-policy.mjs';
import type {AQuote,Market} from '../lib/market-types.ts';

const at=(s:string)=>Date.parse(s);

test('every listed closure or half day is a real weekday inside its reviewed range',()=>{
 for(const [market,{from,to,closed,half}] of Object.entries(calendars)){
  for(const date of [...closed,...half]){
   assert.ok(date>=from&&date<=to,market+' '+date);
   assert.notEqual(dayStatus(market,date),'weekend',market+' '+date);
  }
  assert.ok([...half].every(date=>!closed.has(date)));
 }
 // HKEX lists thirteen weekday closures and three half days for 2027.
 const year=(set:Set<string>)=>[...set].filter(d=>d.startsWith('2027')).length;
 assert.deepEqual([year(calendars.HK.closed),year(calendars.HK.half)],[13,3]);
});

test('session labels know holidays and half days and flag unreviewed dates',()=>{
 assert.equal(hkSession(at('2026-12-25T11:00:00+08:00')),'港股节假日休市');
 assert.equal(hkSession(at('2026-12-24T11:00:00+08:00')),'港股交易时段 · 半日市');
 assert.equal(hkSession(at('2026-12-24T14:00:00+08:00')),'港股休市参考');
 assert.equal(hkSession(at('2026-12-28T14:00:00+08:00')),'港股交易时段');
 assert.equal(chinaSession(at('2026-12-25T10:00:00+08:00')),'交易时段');
 assert.equal(chinaSession(at('2027-02-08T10:00:00+08:00')),'A股节假日休市');
 assert.equal(chinaSession(at('2028-03-01T10:00:00+08:00')),'交易时段 · 假日待核');
 assert.equal(usSession(at('2026-12-25T15:00:00Z')),'美股休市');
});

test('months outside the calendar still resolve',()=>{
 assert.equal(isPartialMonth('2016-03-31'),false);
 assert.equal(isPartialMonth('2016-03-30'),true);
 assert.equal(isPartialMonth('2030-05-31'),false);
});

test('all stock reference labels share the sampling policy age limit',()=>{
 const now=at('2026-12-01T16:00:00Z'),limit=DATA_POLICY.quoteTtlMs;
 const quote=(age:number)=>({price:100,bid:null,ask:null,sourceTime:now-age,receivedAt:now,source:'t',currency:'USD',priceKind:'trade'} as AQuote);
 const market=(age:number)=>({sourceTime:now-age} as Market);
 for(const age of [40_000,130_000,limit]){
  assert.match(referenceComparison(quote(age),market(age),now),/近时/);
  assert.equal(cashReferenceStatus(quote(age),now),'常规时段快照参考');
 }
 assert.match(referenceComparison(quote(limit+1),market(limit+1),now),/旧成交/);
 assert.match(cashReferenceStatus(quote(limit+1),now),/旧参考/);
});
