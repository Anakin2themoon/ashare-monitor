import test from 'node:test';
import assert from 'node:assert/strict';
import {monitorScope} from '../lib/monitor-scope.ts';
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
