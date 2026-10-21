import test from 'node:test';
import assert from 'node:assert/strict';
import {MarketRequestGovernor,requestPolicy,retryAfterMs} from '../scripts/market-request-governor.mjs';
const path='/fapi/v1/ticker/bookTicker';
function setup(fetcher:any,state:any={}){let now=1000000;const starts:number[]=[];const governor=new MarketRequestGovernor({state,clock:()=>now,sleep:async(ms:number)=>{now+=ms;},fetcher:async(url:any,opts:any)=>{starts.push(now);return fetcher(url,opts);}});return {governor,state,starts,advance:(ms:number)=>{now+=ms;},now:()=>now};}
test('concurrent visitors coalesce the same request and cache retains source timestamp',async()=>{
 const x=setup(()=>Response.json({time:123,bidPrice:'100'}));
 const results=await Promise.all(Array.from({length:20},()=>x.governor.request('binance',path)));
 assert.equal(x.starts.length,1);assert.equal(results.length,20);
 const cached=await x.governor.request('binance',path);assert.equal(cached.headers['X-Market-Cache'],'HIT');assert.equal(JSON.parse(cached.body).time,123);
 x.advance(3001);await x.governor.request('binance',path);assert.equal(x.starts.length,2);
});
test('provider requests are paced at conservative 4/sec and MEXC 2/sec',async()=>{
 const x=setup(()=>Response.json({code:0}));
 await Promise.all([x.governor.request('binance',path),x.governor.request('binance','/fapi/v1/premiumIndex'),x.governor.request('binance','/fapi/v1/fundingInfo')]);
 assert.deepEqual(x.starts,[1000000,1000250,1000500]);
 const m=setup(()=>Response.json({code:0}));await Promise.all([m.governor.request('mexc','/api/v1/contract/detail'),m.governor.request('mexc','/api/v1/contract/depth/CXMTSTOCK_USDT')]);assert.deepEqual(m.starts,[1000000,1000500]);
});
test('429 honors Retry-After and persists cooldown across governor restart',async()=>{
 const x=setup(()=>new Response('{"msg":"limited"}',{status:429,headers:{'Retry-After':'180'}}));
 const first=await x.governor.request('binance',path);assert.equal(first.headers['Retry-After'],'180');
 await x.governor.request('binance','/fapi/v1/exchangeInfo');assert.equal(x.starts.length,1);
 const y=setup(()=>{throw new Error('must not call');},x.state);const blocked=await y.governor.request('binance',path);assert.equal(blocked.status,429);assert.equal(y.starts.length,0);
});
test('403 is classified as access denial and repeated failures back off from 5 to 10 minutes',async()=>{
 const x=setup(()=>new Response('Forbidden',{status:403}));
 const a=await x.governor.request('binance',path);assert.equal(a.headers['Retry-After'],'300');assert.equal(JSON.parse(a.body).reason,'access-denied');
 x.advance(299000);await x.governor.request('binance',path);assert.equal(x.starts.length,1);
 x.advance(1001);const b=await x.governor.request('binance',path);assert.equal(x.starts.length,2);assert.equal(b.headers['Retry-After'],'600');
});
test('Binance weights, funding budget, dynamic limit and inaccurate ticker header are handled',async()=>{
 assert.equal(requestPolicy('binance','https://fapi.binance.com'+path).weight,5);
 assert.equal(requestPolicy('binance','https://fapi.binance.com/fapi/v1/premiumIndex').weight,10);
 const state:any={binance:{lastStart:0,until:0,status:0,reason:'',failures:0,events:[],requests:0,weightLimit:5}};
 const x=setup(()=>Response.json({ok:true}),state);const a=await x.governor.request('binance','/fapi/v1/premiumIndex');assert.equal(a.status,429);assert.equal(x.starts.length,0);
 const y=setup(()=>Response.json({time:123},{headers:{'X-MBX-USED-WEIGHT-1M':'9999'}}));await y.governor.request('binance',path);assert.equal(y.state.binance.until,0);
 const z=setup(()=>Response.json({rateLimits:[{rateLimitType:'REQUEST_WEIGHT',interval:'MINUTE',intervalNum:1,limit:1000}]}));await z.governor.request('binance','/fapi/v1/exchangeInfo');assert.equal(z.state.binance.weightLimit,500);
});
test('Retry-After dates, 418 and business rate errors trigger bounded retry behavior',async()=>{
 assert.equal(retryAfterMs('Wed, 21 Oct 2026 04:00:00 GMT',Date.parse('2026-10-21T03:59:00Z')),60000);assert.equal(retryAfterMs('invalid',0),0);
 const x=setup(()=>new Response('{}',{status:418}));const a=await x.governor.request('binance',path);assert.equal(a.status,418);assert.equal(a.headers['Retry-After'],'120');
 const m=setup(()=>Response.json({code:510,success:false}));assert.equal((await m.governor.request('mexc','/api/v1/contract/detail')).status,429);
});
test('funding requests use an independent conservative five-minute quota',async()=>{
 const state:any={binance:{lastStart:0,until:0,status:0,reason:'',failures:0,events:Array.from({length:100},()=>({at:999999,weight:0,funding:true})),requests:100,weightLimit:1200}};
 const x=setup(()=>{throw new Error('quota must prevent upstream');},state);
 const a=await x.governor.request('binance','/fapi/v1/fundingInfo');assert.equal(a.status,429);assert.equal(JSON.parse(a.body).reason,'local-budget');assert.equal(x.starts.length,0);
});
test('default fetch wrapper does not call native fetch with a governor receiver',async()=>{
 const original=globalThis.fetch;
 try{
  globalThis.fetch=function(this:any){assert.ok(this===undefined||this===globalThis);return Promise.resolve(Response.json({time:123}));} as any;
  const g=new MarketRequestGovernor();assert.equal((await g.request('binance',path)).status,200);
 }finally{globalThis.fetch=original;}
});
