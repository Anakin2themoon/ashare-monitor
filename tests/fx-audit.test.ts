import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_SETTINGS,normalizeSettings,type Snapshot,type Market} from '../lib/market-types.ts';
import {referenceInUsdt} from '../lib/equity-reference.ts';
import {collectedUsdFx,usdReferenceRate,validUsdFx} from '../lib/usdt-usd-reference.ts';
import {marketMid,calculatePairs} from '../lib/spread-engine.ts';
import {referenceComparison} from '../lib/reference-comparison.ts';
import {registeredGateSpec} from '../scripts/expanded-venues.mjs';
import {US_MARKETS,US_UNIVERSE} from '../scripts/us-universe.mjs';
import {intersectUniverse} from '../scripts/update-us-universe.mjs';
import {loadLongbridgeReference} from '../lib/longbridge-reference.ts';
const now=Date.parse('2026-10-23T10:43:52Z');
const fx={bid:.99871,ask:.99872,observedAt:now,tradeTime:null,source:'Kraken' as const};
const asset={id:'NVDA',name:'Nvidia',code:'NVDA.US',gate:'NVDA',sector:'tech',currency:'USD' as const};
const snap={aquotes:{NVDA:{price:213.25,currency:'USD',sourceTime:now}},usdFx:fx} as unknown as Snapshot;
test('live USD/USDT divides cash dollars, preserves depeg and removes common peg bias',()=>{
 const rate=.998715,ref=referenceInUsdt(snap,asset,DEFAULT_SETTINGS,now)!;
 assert.ok(Math.abs(ref-213.25/rate)<1e-10);
 const gap=(213.585/ref-1)*100;assert.ok(Math.abs(gap-.02839075)<1e-7);
 assert.equal(referenceInUsdt({...snap,usdFx:{...fx,bid:.5,ask:.5}},asset,DEFAULT_SETTINGS,now),426.5);
 assert.equal(referenceInUsdt(snap,asset,{...DEFAULT_SETTINGS,fx:9,usdPerUsdt:2},now),ref);
 assert.equal(referenceInUsdt(snap,asset,{...DEFAULT_SETTINGS,usdFxMode:'manual',usdPerUsdt:2},now),106.625);
});
test('automatic USD estimates fail closed on missing, stale, crossed, future or offline FX',()=>{
 for(const usdFx of [null,{...fx,observedAt:now-150001},{...fx,observedAt:now+5001},{...fx,bid:2},{...fx,ask:NaN}])assert.equal(referenceInUsdt({...snap,usdFx},asset,DEFAULT_SETTINGS,now),null);
 assert.equal(validUsdFx({...fx,tradeTime:now+5001},now),false);
 const payload={collectedAt:now,hkdFx:{usdPerUsdtBid:fx.bid,usdPerUsdtAsk:fx.ask,usdtObservedAt:now,usdtTradeTime:null,usdtSource:'Kraken'}};
 assert.deepEqual(collectedUsdFx(payload,now),fx);
 assert.equal(collectedUsdFx({...payload,collectedAt:now-90001},now),null);
 assert.equal(collectedUsdFx({...payload,hkdFx:{...payload.hkdFx,usdtSource:undefined}},now),null);
 assert.equal(usdReferenceRate(null,DEFAULT_SETTINGS,now),null);
});
test('legacy persisted settings migrate to live; manual mode requires an explicit selection',()=>{
 assert.equal(normalizeSettings({usdPerUsdt:1}).usdFxMode,'live');
 assert.equal(normalizeSettings({usdFxMode:'manual',usdPerUsdt:.98}).usdFxMode,'manual');
 assert.equal(normalizeSettings({usdFxMode:'invalid'}).usdFxMode,'live');
});
test('Gate TFC optical China cannot be paired with US Truist by ticker equality',()=>{
 assert.equal(US_MARKETS.TFC?.Gate,undefined);
 assert.equal(registeredGateSpec({name:'TFC_USDT',contract_type:'stocks'}),false);
 assert.ok(US_UNIVERSE.excluded.some(x=>x.venue==='Gate'&&x.symbol==='TFC_USDT'));
 const names=['TFC','NVDA',...Array.from({length:498},(_,i)=>'ZZ'+i)];
 const qqq={holdings:names.slice(0,100).map(ticker=>({ticker,issuerName:ticker,securityTypeName:'Common Stock'}))};
 const spy=[[],[],[],[],...names.map(id=>[id,id,null,'Equity'])];
 const rebuilt=intersectUniverse(qqq,spy,{binance:{symbols:[]},gate:[{name:'TFC_USDT',contract_type:'stocks'},{name:'NVDA_USDT',contract_type:'stocks'}],bitget:{data:[]},xyz:[{universe:[]}],lighter:{order_book_details:[]},mexc:{data:[]}});
 assert.equal(rebuilt.markets.TFC,undefined);assert.equal(rebuilt.markets.NVDA.Gate,'NVDA_USDT');
});
test('Longbridge shared payload exposes USD FX without creating new exchange requests',async()=>{
 const current=Date.now();let calls=0;
 const payload={rows:[],collectedAt:current,hkdFx:{usdPerUsdtBid:fx.bid,usdPerUsdtAsk:fx.ask,usdtObservedAt:current,usdtTradeTime:null,usdtSource:'Kraken'}};
 const ref=await loadLongbridgeReference([],async()=>{calls++;return Response.json(payload)});
 assert.equal(calls,1);assert.equal(ref.usdFx?.bid,fx.bid);assert.ok(ref.health.find(h=>h.source==='USD/USDT市场估值')?.ok);
});
test('USDC estimates reject invalid and future conversion books; multiply USDT per USDC once',()=>{
 const m={id:'xyz',asset:'NVDA',venue:'trade.xyz',quote:'USDC',bids:[{price:100,shares:10}],asks:[{price:102,shares:10}],status:'trading',sourceTime:now} as Market;
 const s={fx:{bid:1.001,ask:1.003,sourceTime:now}} as Snapshot;
 assert.ok(Math.abs(marketMid(m,s,now)!-101*1.002)<1e-10);
 for(const fx of [null,{...s.fx!,bid:2},{...s.fx!,ask:-1},{...s.fx!,sourceTime:now+5001},{...s.fx!,sourceTime:now-150001}])assert.equal(marketMid(m,{...s,fx},now),null);
 assert.equal(marketMid({...m,sourceTime:now+5001},s,now),null);
 assert.equal(marketMid({...m,asks:[{price:99,shares:10}]},s,now),null);
});
test('reference comparison distinguishes stale cash and asynchronous prints',()=>{
 const q=snap.aquotes.NVDA,m={sourceTime:now} as Market;
 assert.match(referenceComparison({...q,sourceTime:now-3600000},m,now),/旧成交/);
 assert.match(referenceComparison({...q,sourceTime:now-6000},m,now),/超过5秒/);
 assert.match(referenceComparison(q,m,now),/非可成交价/);
});
