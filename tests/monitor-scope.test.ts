import test from 'node:test';
import assert from 'node:assert/strict';
import {equityScope,monitorScope} from '../lib/monitor-scope.ts';
import {calculateCrossVenuePairs} from '../lib/cross-venue-engine.ts';
import {DEFAULT_SETTINGS} from '../lib/market-types.ts';
import type {Market, Snapshot} from '../lib/market-types.ts';

const leg=(asset:string,xyz=false,patch:Partial<Market>={}):Market=>({
 asset,id:asset+xyz,symbol:xyz?'xyz:'+asset:asset+'USDT',venue:xyz?'trade.xyz':'Binance',
 quote:xyz?'USDC':'USDT',mapping:'verified',status:'trading',bids:[],asks:[],sourceTime:null,
 fee:null,funding:null,fundingHours:null,mark:null,index:null,evidence:'fixture',quantityStep:null,receivedAt:1,...patch,
});
function fixture(markets:Market[]):Snapshot{
 const assets=[...new Set(markets.map(m=>m.asset))].map(id=>({id,name:id,code:id,gate:id,sector:''}));
 const aquotes=Object.fromEntries(assets.map(({id})=>[id,{price:1,bid:null,ask:null,receivedAt:1,sourceTime:1,source:'fixture'}]));
 return {markets,assets,aquotes,health:[],at:1,fx:null,mode:'live',pollingSeconds:60};
}
test('only exact verified listings survive in monitor rows, reference quotes and export, without changing the shared snapshot',()=>{
 const raw=fixture([leg('CAMBRICON',true),leg('ZHONGJI'),leg('UNITREE'),leg('UNITREE',true),leg('CXMT'),leg('CXMT',true)]);
 const both=monitorScope(raw);
 assert.deepEqual(both.assets.map(a=>a.id),['UNITREE','CXMT']);
 assert.equal(both.markets.length,4);
 assert.deepEqual(Object.keys(both.aquotes),['UNITREE','CXMT']);
 assert.equal(monitorScope(raw,id=>id==='CXMT').markets.length,2);
 assert.equal(raw.assets.length,4);
});
test('delisting, mismatched symbols, pending mapping, wrong currency, duplicate venues and missing metadata cannot form a pair',()=>{
 for(const patch of [{status:'unlisted'},{status:'restricted'},{status:'delisted'},{status:'unavailable'},
  {symbol:'xyz:OTHER'},{mapping:'pending' as const},{quote:'USDT' as const}]){
  assert.equal(monitorScope(fixture([leg('A'),leg('A',true,patch)])).assets.length,0);
 }
 assert.equal(monitorScope(fixture([leg('A'),leg('A')])).assets.length,0);
});
test('a listed contract temporarily lacking a quote stays visible for diagnosis',()=>{
 const s=fixture([leg('A',false,{status:'unavailable',error:'已上市，但本轮缺少盘口'}),leg('A',true)]);
 assert.equal(monitorScope(s).assets.length,1);
});

test('an outage leaves only previously verified pairs visible and blocks spread calculations',()=>{
 const frozen={status:'unavailable',lastVerifiedListingAt:1};
 const raw=fixture([leg('CXMT',false,frozen),leg('CXMT',true),leg('ZHONGJI',false,frozen),leg('OTHER'),leg('OTHER',true,{status:'unavailable'})]);
 const scoped=monitorScope(raw);
 assert.deepEqual(scoped.assets.map(a=>a.id),['CXMT']);
 const pairs=calculateCrossVenuePairs(scoped,DEFAULT_SETTINGS,raw.at,'visible50');
 assert.equal(pairs.length,2);
 assert.ok(pairs.every(pair=>pair.reasons.length&&pair.gapPct===null&&pair.net===null));
 const resumed=fixture([leg('CXMT',false,{...frozen,status:'delisted'}),leg('CXMT',true)]);
 assert.equal(monitorScope(resumed).markets.length,0);
});

test('Bitget replaces a stale Binance leg and shows market difference even when clocks exceed five seconds',()=>{
 const now=1000000;
 const price=(p:number)=>({bids:[{price:p-.01,shares:200}],asks:[{price:p+.01,shares:200}]});
 const raw=fixture([
  leg('CXMT',false,{...price(100),sourceTime:now-151000}),
  leg('CXMT',false,{...price(102),id:'Bitget:CXMTUSDT',venue:'Bitget',sourceTime:now-1000}),
  leg('CXMT',true,{...price(100),sourceTime:now-7000}),
 ]);
 const scoped=monitorScope({...raw,at:now,fx:{bid:1,ask:1,receivedAt:now,sourceTime:now,source:'fixture'}});
 assert.deepEqual(scoped.markets.map(m=>m.venue),['Bitget','trade.xyz']);
 const pairs=calculateCrossVenuePairs(scoped,DEFAULT_SETTINGS,now,'visible50');
 assert.equal(pairs.length,2);
 for(const pair of pairs){
  assert.ok(Math.abs(pair.indicativeGap!-2)<1e-8);
  assert.ok(pair.reasons.includes('两所报价相差超过5秒'));
 }
 assert.ok(calculateCrossVenuePairs(scoped,DEFAULT_SETTINGS,now+151000,'visible50').every(p=>p.indicativeGap===null));
});

test('equity comparisons keep both venues and single listings independently, never substitute Bitget',()=>{
 const offline=leg('NVDA',false,{status:'unavailable',lastVerifiedListingAt:1});
 const raw=fixture([leg('CAMBRICON',true),leg('AAPL'),offline,leg('NVDA',true),
  leg('NVDA',false,{venue:'Bitget'}),leg('UNKNOWN',false,{mapping:'pending'}),leg('TSLA',true,{symbol:'xyz:OTHER'})]);
 const scope=equityScope(raw);
 assert.deepEqual(scope.assets.map(a=>a.id),['CAMBRICON','AAPL','NVDA']);
 assert.deepEqual(scope.markets.map(m=>m.venue),['trade.xyz','Binance','Binance','trade.xyz']);
 assert.equal(equityScope(raw,id=>id==='NVDA').markets.length,2);
 assert.equal(scope.markets[2].sourceTime,null);
});
