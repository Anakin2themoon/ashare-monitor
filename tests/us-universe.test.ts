import test from 'node:test';import assert from 'node:assert/strict';
import {US_IDS,US_UNIVERSE,US_MARKETS,canonicalUsTicker,bitgetBase} from '../scripts/us-universe.mjs';
import {US_SECURITIES} from '../lib/registry.ts';
import {BINANCE_SYMBOLS} from '../scripts/binance-symbols.mjs';
import {publicMarketUrl} from '../scripts/public-market-route.mjs';
import {longbridgeQuotes} from '../lib/longbridge-reference.ts';
import {validateExtraVenues} from '../lib/extra-venues.ts';
import {mergeUsSnapshots} from '../lib/snapshot-parts.ts';
import {intersectUniverse,refreshIndices} from '../scripts/update-us-universe.mjs';
test('issuer holdings intersection expands beyond 20 and SNDK maps to all six real contracts',()=>{
 assert.ok(US_UNIVERSE.constituents.length>=500);assert.ok(US_IDS.length>200);assert.equal(new Set(US_IDS).size,US_IDS.length);assert.equal(US_SECURITIES.length,US_IDS.length);
 assert.deepEqual(US_MARKETS.SNDK,{Binance:'SNDKUSDT',Gate:'SNDK_USDT',Bitget:'SNDKUSDT','trade.xyz':'xyz:SNDK',Lighter:'SNDK',MEXC:'SNDKSTOCK_USDT'});
 assert.ok(US_UNIVERSE.securities.find(s=>s.id==='SNDK')?.indices.includes('NDX100'));assert.ok(US_UNIVERSE.securities.find(s=>s.id==='SNDK')?.indices.includes('SP500'));
 assert.ok(BINANCE_SYMBOLS.includes('SNDKUSDT'));assert.ok(publicMarketUrl('gate','/api/v4/futures/usdt/order_book?contract=SNDK_USDT&limit=20&with_id=true'));
});
test('stock-class and platform aliases remain distinct from unrelated tokens and commodities',()=>{
 assert.equal(canonicalUsTicker('BRK.B'),'BRKB');assert.equal(US_SECURITIES.find(s=>s.id==='BRKB')?.code,'BRK.B.US');
 assert.equal(US_MARKETS.ACN.Bitget,'ACNSTOCKUSDT');assert.equal(bitgetBase('STX'),'STXSTOCK');assert.equal(US_MARKETS.CL?.Bitget,undefined);assert.equal(US_MARKETS.MET?.Lighter,undefined);
 assert.equal(US_IDS.includes('BTC'),false);assert.equal(US_IDS.includes('SPY'),false);assert.equal(US_IDS.includes('QQQ'),false);assert.equal(US_IDS.includes('GOOG'),false);
});
test('expanded Longbridge batches over 100 map dotted cash tickers without altering timestamps',()=>{
 const now=Date.parse('2026-10-22T15:00:00Z');const assets=[US_SECURITIES.find(s=>s.id==='BRKB')!,...US_SECURITIES.filter(s=>s.id!=='BRKB').slice(0,129)];
 const rows=assets.map(a=>({symbol:a.code,last_done:'100',timestamp:new Date(now).toISOString()}));const quotes=longbridgeQuotes(rows,US_IDS,now);
 assert.equal(Object.keys(quotes).length,130);assert.equal(quotes.BRKB.sourceTime,now);assert.equal(quotes.BRKB.price,100);
});
test('snapshot merge accepts the expanded consistent registry and rejects duplicates',()=>{
 const part=(id:string)=>({assets:US_SECURITIES,region:'US',at:1,markets:[{id}],aquotes:{},health:[],fx:null}) as any;
 assert.equal(mergeUsSnapshots([part('a'),part('b'),part('c')]).assets.length,US_IDS.length);
 assert.throws(()=>mergeUsSnapshots([{...part('a'),assets:[US_SECURITIES[0],US_SECURITIES[0]]},part('b'),part('c')]));
});
test('expanded collector accepts >21 registered instruments but rejects coin and commodity collisions',()=>{
 const now=Date.now(),specs=Object.values(US_MARKETS).filter(m=>m.Bitget).slice(0,40).map(m=>({symbol:m.Bitget}));
 const d={collectedAt:now,bitget:{specs,tickers:specs,funding:specs},lighter:{details:[],quotes:{}}};assert.equal(validateExtraVenues(d,now),true);
 assert.equal(validateExtraVenues({...d,bitget:{...d.bitget,specs:[...specs,{symbol:'CLUSDT'}]}},now),false);
 assert.equal(validateExtraVenues({...d,lighter:{details:[{symbol:'MET',market_id:95}],quotes:{}}},now),false);
});
test('incomplete issuer holdings cannot replace the reviewed universe',()=>{assert.throws(()=>intersectUniverse({holdings:[]},[],{}));});

test('index refresh changes labels only and keeps every monitored contract',()=>{
 const spy=[[],[],[],[],...Array.from({length:500},(_,i)=>['Company '+i,'T'+i,'',String(i)]),['Berkshire','BRK.B','','x']];
 const ndx=Array.from({length:100},(_,i)=>'N'+i);
 const current={asOf:{SPY:'old'},constituents:[{id:'T1',cashTicker:'T1',name:'Kept name',indices:['SP500']}],
  securities:[{id:'T1',indices:['SP500']},{id:'GONE',indices:['SP500']}],markets:{GONE:{Binance:'GONEUSDT'}}};
 const next=refreshIndices(current,spy,[...ndx,'T1'],{SPY:'new'});
 assert.deepEqual(next.securities,[{id:'T1',indices:['SP500','NDX100']},{id:'GONE',indices:[]}]);
 assert.equal(next.markets,current.markets);
 assert.equal(next.constituents.find((s:{id:string})=>s.id==='T1')?.name,'Kept name');
 assert.ok(next.constituents.some((s:{id:string})=>s.id==='BRKB'));
 assert.throws(()=>refreshIndices(current,spy.slice(0,200),ndx,{}),/incomplete/);
});
test('published index labels include the December changes',()=>{
 const member=(id:string)=>US_UNIVERSE.constituents.find(s=>s.id===id)?.indices??[];
 for(const id of ['LNG','ROIV','SN','RKT','OKTA'])assert.ok(member(id).includes('SP500'),id);
 for(const id of ['ANT','GM','HLT','KMB','MDLN'])assert.ok(member(id).includes('NDX100'),id);
 assert.ok(member('HONA').includes('NDX100'));
 assert.deepEqual(member('KHC'),['SP500']);
 for(const id of ['ARE','MOS'])assert.equal(member(id).length,0,id);
 assert.ok(!member('MCHP').includes('NDX100')&&member('MCHP').includes('SP500'));
});
