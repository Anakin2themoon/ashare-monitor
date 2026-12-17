import test from 'node:test';
import assert from 'node:assert/strict';
import {HOUR,settled,analyze,cryptoDefaults,validateCrypto} from '../lib/crypto-funding.mjs';
import {universe} from '../scripts/crypto-feed.mjs';
import {binancePublicUrl,registerCrypto} from '../scripts/binance-public-route.mjs';
const end=Date.parse('2026-12-17T00:00Z'),at=end+120000,fx={at,bid:1,ask:1};
const side={at,bids:[[99.99,100]],asks:[[100,100]]};
const r={coin:'ABC',bVol:1e8,hVol:1e7,bVolAt:at,hAt:at,bAt:at,hours:4,next:end+4*HOUR,bMark:100,hOracle:100,bRate:.001,hRate:.0001,step:1,min:1,max:1000,notional:5,b:side,h:side,history:[]};
test('intersection requires active same-unit coin perps, ranks by smaller venue, drops thin and mismatched assets',()=>{
 const names=['ABC','DEF','GHI','JKL','MNO','PQR'];
 const specs=names.map((baseAsset,i)=>({symbol:baseAsset+'USDT',baseAsset,status:i===3?'SETTLING':'TRADING',contractType:'PERPETUAL',underlyingType:'COIN',marginAsset:'USDT',quoteAsset:'USDT',filters:[{filterType:'MIN_NOTIONAL',notional:5},{filterType:'MARKET_LOT_SIZE',minQty:1,maxQty:1000,stepSize:.05}]}));
 const marks=specs.map(s=>({...s,indexPrice:100,time:at,lastFundingRate:.001,markPrice:100,nextFundingTime:r.next}));
 const tickers=specs.map((s,i)=>({...s,quoteVolume:i===0?1e9:2e7,closeTime:at}));
 const funding=specs.map(s=>({...s,fundingIntervalHours:4}));
 const meta={universe:names.map((name,i)=>({name,szDecimals:1,isDelisted:i===2}))};
 const ctx=names.map((k,i)=>({dayNtlVlm:i===0?1e7:i===4?1e5:5e7,openInterest:99,oraclePx:i===5?1:100,funding:.001}));
 const u=universe({specs,marks,tickers,funding},[meta,ctx],at);
 assert.deepEqual(u.rows.map(r=>r.coin),['DEF','ABC']);assert.equal(u.rows[0].step,.1);
});
test('private collector allowlist restricts symbol, query and limits',()=>{
 const p='/fapi/v1/fundingRate?symbol=ABCUSDT&limit=100';
 assert.equal(binancePublicUrl(p),null);registerCrypto(['ABC']);assert.ok(binancePublicUrl(p));
 assert.equal(binancePublicUrl(p+'0'),null);assert.equal(binancePublicUrl(p+'&signature=x'),null);registerCrypto([]);
});
test('payments use native clocks and matched units, reverse when rate sign changes',()=>{
 const a=analyze(r,fx,at);
 assert.equal(a.qty,50);assert.equal(a.countB,6);assert.equal(a.countH,24);
 assert.equal(a.best.d,1);assert.equal(a.best.b,30);assert.ok(Math.abs(a.best.h+12)<1e-8);
 assert.ok(Math.abs(a.best.net-18+a.cost)<1e-8);
 assert.equal(analyze({...r,bRate:-.001},fx,at).best.d,-1);
 assert.ok(analyze({...r,bRate:.0004},fx,at).best.net<0);
 assert.ok(analyze(r,fx,at,{...cryptoDefaults,hours:8}).best.net<a.best.net);
});
test('reject stale, future, crossed, skewed, insufficient or missing market inputs',()=>{
 assert.equal(validateCrypto({at,rows:[r],shared:1,fx},at),true);
 assert.equal(validateCrypto({at,rows:[r,r],shared:2},at),false);
 assert.equal(validateCrypto({at,rows:[{...r,bAt:at+1}],shared:1},at),false);
 for(const row of [{...r,next:at},{...r,hAt:at+1},{...r,b:{...side,at:at-5001}},{...r,h:{...side,bids:[[110,100]]}},{...r,h:{...side,bids:[[99,1]]}}])assert.ok(analyze(row,fx,at).reason);
 assert.ok(analyze(r,null,at).reason);assert.ok(analyze(r,fx,at+101000).reason);
});
test('8h history uses actual funding payments including delayed timestamps; null for missing or future settlement',()=>{
 const b=[0,4].map(i=>({symbol:'ABCUSDT',fundingTime:end-i*HOUR+1,fundingRate:.001}));
 const h=Array.from({length:8},(_,i)=>({coin:'ABC',time:end-i*HOUR+50,fundingRate:.0001}));
 const a=settled(b,h,'ABC',at,4).at(-1);
 assert.equal(a[1],.002);assert.ok(Math.abs(a[2]-.0008)<1e-9);
 assert.equal(settled(b,h.slice(1),'ABC',at,4).at(-1)[2],null);
 assert.equal(settled(b,h,'ABC',end,4).at(-1)[1],null);
});
