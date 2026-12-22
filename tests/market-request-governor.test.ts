import test from 'node:test';
import assert from 'node:assert/strict';
import {MarketRequestGovernor,researchBudgetAvailable,requestPolicy,retryAfterMs} from '../scripts/market-request-governor.mjs';
import {registerCrypto} from '../scripts/binance-public-route.mjs';
const path='/fapi/v1/ticker/bookTicker';
test('all-market volume fetch reserves documented 40 weight and stays within the shared IP budget',()=>{assert.equal(requestPolicy('binance','https://fapi.binance.com/fapi/v1/ticker/24hr').weight,40);});
function setup(fetcher:any,state:any={}){let now=1000000;const starts:number[]=[];const governor=new MarketRequestGovernor({state,clock:()=>now,sleep:async(ms:number)=>{now+=ms;},fetcher:async(url:any,opts:any)=>{starts.push(now);return fetcher(url,opts);}});return {governor,state,starts,advance:(ms:number)=>{now+=ms;},now:()=>now};}
test('concurrent visitors coalesce the same request and cache retains source timestamp',async()=>{
 const x=setup(()=>Response.json({time:123,bidPrice:'100'}));
 const results=await Promise.all(Array.from({length:20},()=>x.governor.request('binance',path)));
 assert.equal(x.starts.length,1);assert.equal(results.length,20);
 const cached=await x.governor.request('binance',path);assert.equal(cached.headers['X-Market-Cache'],'HIT');assert.equal(JSON.parse(cached.body).time,123);
 x.advance(10001);await x.governor.request('binance',path);assert.equal(x.starts.length,2);
});
test('provider requests are paced at conservative 4/sec and MEXC one per 5 seconds',async()=>{
 const x=setup(()=>Response.json({code:0}));
 await Promise.all([x.governor.request('binance',path),x.governor.request('binance','/fapi/v1/premiumIndex'),x.governor.request('binance','/fapi/v1/fundingInfo')]);
 assert.deepEqual(x.starts,[1000000,1000250,1000500]);
 const m=setup(()=>Response.json({code:0}));await Promise.all([m.governor.request('mexc','/api/v1/contract/detail'),m.governor.request('mexc','/api/v1/contract/depth/CXMTSTOCK_USDT')]);assert.deepEqual(m.starts,[1000000,1005000]);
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
test('funding history quotas are separate, and a local quota cannot block live prices',async()=>{
 registerCrypto(['BTC']);
 const state:any={binance:{lastStart:0,until:0,status:0,reason:'',failures:0,events:Array.from({length:124},()=>({at:999999,weight:0,funding:'shared'})),requests:124,weightLimit:1200}};
 const x=setup(()=>Response.json({ok:true}),state);
 assert.equal((await x.governor.request('binance','/fapi/v1/fundingRate?symbol=BTCUSDT&limit=100')).status,200);
 const limited=await x.governor.request('binance','/fapi/v1/fundingInfo');
 assert.equal(limited.status,429);
 assert.equal(limited.headers['Retry-After'],'300');
 assert.equal(x.starts.length,1);
 assert.equal((await x.governor.request('binance','/fapi/v1/fundingRate?limit=1000')).status,200);
 assert.equal((await x.governor.request('binance',path)).status,200);
 assert.equal(state.binance.until,0);
 state.binance.events.push(...Array.from({length:24},()=>({at:999999,weight:0,funding:'large'})));
 x.advance(120001);
 assert.equal((await x.governor.request('binance','/fapi/v1/fundingRate?limit=1000')).status,429);
 x.advance(180001);
 assert.equal((await x.governor.request('binance','/fapi/v1/fundingInfo')).status,200);
});

test('recent upstream weight includes subsequent ticker weights without trusting the ticker header',async()=>{
 const x=setup((url:string)=>Response.json({ok:true},{headers:{'X-MBX-USED-WEIGHT-1M':url.includes('premiumIndex')?'1180':'0'}}));
 await x.governor.request('binance','/fapi/v1/premiumIndex');
 await x.governor.request('binance',path);
 assert.equal(x.governor.diagnostics('binance').estimatedWeight,1185);
 assert.equal((await x.governor.request('binance','/fapi/v1/ticker/24hr')).status,429);
 assert.equal(x.starts.length,2);
 assert.equal(x.governor.diagnostics('binance').cooling,false);
 x.advance(60_000);
 assert.equal((await x.governor.request('binance','/fapi/v1/ticker/24hr')).status,200);
});

test('public Spot ticker has its own cadence, cost and Retry-After without adding an arbitrary proxy',async()=>{
 const spot='/api/v3/ticker/24hr?symbol=USDCUSDT';
 assert.equal(requestPolicy('binance-spot','https://data-api.binance.vision'+spot).weight,2);
 const x=setup((url:string)=>url.includes('binance.vision')?new Response('{}',{status:429,headers:{'Retry-After':'120'}}):Response.json({ok:true}));
 assert.equal((await x.governor.request('binance-spot','/api/v3/ticker/24hr')).status,400);
 assert.equal((await x.governor.request('binance-spot',spot)).headers['Retry-After'],'120');
 assert.equal((await x.governor.request('binance',path)).status,200);
 assert.equal((await x.governor.request('binance-spot',spot)).status,429);
 assert.equal(x.starts.length,2);
});

test('directory and settled data cache for two minutes while the next live book refreshes',async()=>{
 const x=setup(()=>Response.json({time:123}));
 const slow=['/fapi/v1/exchangeInfo','/fapi/v1/fundingInfo','/fapi/v1/fundingRate?limit=1000','/fapi/v1/tradingSchedule'];
 const first=await Promise.all(slow.map(target=>x.governor.request('binance',target)));
 await x.governor.request('binance',path);
 x.advance(60_000);
 const second=await Promise.all(slow.map(target=>x.governor.request('binance',target)));
 second.forEach((result,i)=>{
  assert.equal(result.headers['X-Market-Cache'],'HIT');
  assert.equal(result.headers['X-Market-Observed-At'],first[i].headers['X-Market-Observed-At']);
 });
 assert.equal((await x.governor.request('binance',path)).headers['X-Market-Cache'],'MISS');
 x.advance(60_000);
 assert.equal((await x.governor.request('binance',slow[0])).headers['X-Market-Cache'],'MISS');
});
test('default fetch wrapper does not call native fetch with a governor receiver',async()=>{
 const original=globalThis.fetch;
 try{
  globalThis.fetch=function(this:any){assert.ok(this===undefined||this===globalThis);return Promise.resolve(Response.json({time:123}));} as any;
  const g=new MarketRequestGovernor();assert.equal((await g.request('binance',path)).status,200);
 }finally{globalThis.fetch=original;}
});
test('418 business payload retains ban classification and 451 stops eligibility retries',async()=>{
 const x=setup(()=>Response.json({code:-1003,msg:'IP banned'},{status:418}));assert.equal((await x.governor.request('binance',path)).status,418);assert.equal(x.state.binance.reason,'ip-ban');
 const y=setup(()=>new Response('restricted location',{status:451}));await y.governor.request('binance',path);assert.equal(y.state.binance.reason,'eligibility-restricted');assert.equal(y.state.binance.until-y.now(),86400000);
});
test('invalid symbol cannot poison other endpoints and diagnostics do not send requests',async()=>{
 const x=setup((url:string)=>url.includes('depth')?Response.json({code:-1121,msg:'Invalid symbol'},{status:400}):Response.json({ok:true}));
 assert.equal((await x.governor.request('binance','/fapi/v1/depth?symbol=CXMTUSDT&limit=100')).status,400);assert.equal(x.state.binance.until,0);
 assert.equal((await x.governor.request('binance',path)).status,200);const n=x.starts.length;assert.equal(x.governor.diagnostics('binance').requests,n);assert.equal(x.starts.length,n);
 assert.equal(x.governor.diagnostics('binance').evidence.httpStatus,200);
});
test('observed weight uses configured safety budget, ignoring bookTicker header',async()=>{
 const x=setup(()=>Response.json({ok:true},{headers:{'X-MBX-USED-WEIGHT-1M':'1200'}}));await x.governor.request('binance','/fapi/v1/premiumIndex');assert.equal(x.state.binance.reason,'observed-weight');
});
test('MEXC static directory is reused for five minutes but cannot bypass a host cooldown',async()=>{
 const x=setup(()=>Response.json({code:0,data:[]}));await x.governor.request('mexc','/api/v1/contract/detail');x.advance(299000);assert.equal((await x.governor.request('mexc','/api/v1/contract/detail')).headers['X-Market-Cache'],'HIT');assert.equal(x.starts.length,1);x.advance(1001);await x.governor.request('mexc','/api/v1/contract/detail');assert.equal(x.starts.length,2);
 x.state.mexc.until=x.now()+60000;x.state.mexc.status=403;x.state.mexc.reason='access-denied';assert.equal((await x.governor.request('mexc','/api/v1/contract/detail')).status,403);
});
test('Tencent text and Gate quotes coalesce across viewers without rewriting source fields',async()=>{
 const x=setup((url:string)=>url.includes('gtimg')?new Response('v_sh600519="x~x~x~100~20261023150000";'):Response.json({current:123,bids:[['1','2']],asks:[['2','2']]}));
 const out=await Promise.all(Array.from({length:10},()=>x.governor.request('tencent','/q=sh600519')));assert.equal(x.starts.length,1);assert.ok(out.every(r=>r.body.includes('20261023150000')));
 const gate='/api/v4/spot/order_book?currency_pair=USDC_USDT&limit=5';await Promise.all(Array.from({length:10},()=>x.governor.request('gate',gate)));assert.equal(x.starts.length,2);assert.equal(JSON.parse((await x.governor.request('gate',gate)).body).current,123);
});

test('optional depth is capped before it can consume the primary snapshot budget',()=>{
 const prefix='https://fapi.binance.com/fapi/v1/depth?symbol=CXMTUSDT&limit=';
 assert.equal(requestPolicy('binance',prefix+50).weight,2);
 assert.equal(requestPolicy('binance',prefix+100).weight,5);
 const d={weightLimit:1200,cooling:false,evidence:{path:'/fapi/v1/depth',at:100000,usedWeight:'840'}};
 assert.equal(researchBudgetAvailable(d,100000),false);
 assert.equal(researchBudgetAvailable(d,160001),true);
 assert.equal(researchBudgetAvailable({...d,cooling:true},160001),false);
});

test('explicit ban expiry is honored without a Retry-After header',async()=>{
 const until=1797915775594;
 const x=setup(()=>Response.json({msg:'IP banned until '+until},{status:418}));
 await x.governor.request('binance',path);
 assert.equal(x.governor.diagnostics('binance').retryAt,until);
});
test('funding endpoint 429 defers funding while price reads continue below the weight cap',async()=>{
 const x=setup((url:string)=>url.includes('/fundingInfo')?new Response('{}',{status:429,headers:{'Retry-After':'120'}}):Response.json({ok:true}));
 await x.governor.request('binance','/fapi/v1/fundingInfo');
 assert.equal((await x.governor.request('binance',path)).status,200);
 assert.equal((await x.governor.request('binance','/fapi/v1/fundingInfo')).status,429);
 assert.equal(x.starts.length,2);
});
