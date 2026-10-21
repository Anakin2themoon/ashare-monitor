import test from 'node:test';
import assert from 'node:assert/strict';
import { chartCashQuote, latestCashQuote, cashReferenceStatus } from '../lib/us-cash-reference.ts';
import { usSession } from '../lib/equity-reference.ts';
import type { AQuote } from '../lib/market-types.ts';
const time=(s:string)=>Date.parse(s);
function quote(at:string,price=100):AQuote{return {price,bid:null,ask:null,sourceTime:time(at),receivedAt:time(at),source:'test',currency:'USD',session:usSession(time(at)),priceKind:'trade'};}
function chart(symbol:string,times:string[],prices:(number|null)[]){return {chart:{result:[{meta:{symbol,currency:'USD',instrumentType:'EQUITY'},timestamp:times.map(t=>time(t)/1000),indicators:{quote:[{close:prices}]}}]}};}
test('post-market minute replaces regular close; later HTTP arrival never wins over source time',()=>{
 const regular=quote('2026-10-20T20:00:01Z',216.47),now=time('2026-10-21T00:10:00Z');
 const post=chartCashQuote(chart('NVDA',['2026-10-20T23:59:00Z'],[221]),'NVDA',now)!;
 assert.equal(post.session,'美股盘后');assert.equal(post.priceKind,'minute-close');assert.equal(post.bid,null);
 assert.equal(latestCashQuote([post,{...regular,receivedAt:now}],now)?.price,221);
 assert.equal(cashReferenceStatus(post,now),'夜盘缺失 · 沿用盘后');
});
test('pre-market data, null bars, symbol verification and future timestamp guards',()=>{
 const now=time('2026-10-20T12:10:00Z');
 const r=chartCashQuote(chart('AAPL',['2026-10-20T12:08:00Z','2026-10-20T12:09:00Z'],[340,null]),'AAPL',now)!;
 assert.equal(r.price,340);assert.equal(r.session,'美股盘前');
 assert.equal(chartCashQuote(chart('NVDA',['2026-10-20T12:08:00Z'],[340]),'AAPL',now),null);
 assert.equal(latestCashQuote([quote('2026-10-20T12:20:00Z')],now),null);
 assert.equal(chartCashQuote(chart('AAPL',['2026-10-21T01:00:00Z'],[350]),'AAPL',time('2026-10-21T02:00:00Z')),null);
});
test('overnight follows upcoming trading date, weekends, holiday eves and winter DST',()=>{
 assert.equal(usSession(time('2026-10-19T00:30:00Z')),'美股夜盘'); // Sunday 20:30 ET
 assert.equal(usSession(time('2026-10-24T00:30:00Z')),'美股休市'); // Friday 20:30 ET
 assert.equal(usSession(time('2026-11-26T02:00:00Z')),'美股休市'); // holiday eve
 assert.equal(usSession(time('2026-12-01T02:00:00Z')),'美股夜盘');
 assert.equal(usSession(time('2026-12-01T09:00:00Z')),'美股盘前');
 assert.equal(cashReferenceStatus(quote('2026-10-23T23:59:00Z'),time('2026-10-24T01:00:00Z')),'休市 · 沿用盘后');
});
test('real new overnight reference is not labeled missing, and delayed feeds remain explicit',()=>{
 const now=time('2026-10-21T02:00:00Z');
 const q=quote('2026-10-21T01:59:30Z');assert.equal(cashReferenceStatus(q,now),'夜盘快照参考');
 assert.equal(cashReferenceStatus({...q,delayed:true},now),'夜盘延迟参考');
});
