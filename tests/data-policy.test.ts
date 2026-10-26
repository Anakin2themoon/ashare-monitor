import test from 'node:test';import assert from 'node:assert/strict';
import {DATA_POLICY,referenceInterval,nextSampleDelay} from '../scripts/data-policy.mjs';
import {createMetadataReader} from '../scripts/metadata-reader.mjs';
import {subscribePaced,reconnectDelay} from '../scripts/ws-retry.mjs';
import {startVisiblePolling} from '../lib/visible-polling.ts';
import {marketRoute} from '../lib/market-route.ts';
import {collectorHealth} from '../lib/data-health.ts';
import {venueStorageWrites,readVenueStorage} from '../lib/venue-storage.ts';
import {validateExtraVenues} from '../lib/extra-venues.ts';
import {registeredGateSpec} from '../scripts/expanded-venues.mjs';
import {SECURITIES} from '../lib/registry.ts';
import {CN_GATE_IDS,publicMarketUrl} from '../scripts/public-market-route.mjs';
import {verifiedLighterEquity} from '../scripts/lighter-equity-identities.mjs';
import {US_MARKETS} from '../scripts/us-universe.mjs';
import {readResponseCache,writeResponseCache} from '../lib/response-cache-storage.ts';
import {MarketRequestGovernor} from '../scripts/market-request-governor.mjs';
import {compactPublicPayload} from '../scripts/public-market-route.mjs';
import {marketDataStatus} from '../lib/market-data-status.ts';
test('minute monitoring cadence and online margins are explicit; source clocks remain separate',()=>{
 assert.equal(DATA_POLICY.browserMs,60000);assert.equal(DATA_POLICY.collectorMs,60000);assert.equal(DATA_POLICY.collectorTtlMs,90000);assert.equal(DATA_POLICY.quoteTtlMs,150000);assert.equal(nextSampleDelay(20000,41000),19000);assert.equal(nextSampleDelay(20000,40000),20000);
 assert.equal(referenceInterval(Date.parse('2026-10-23T09:30:00+08:00')),60000);assert.equal(referenceInterval(Date.parse('2026-10-23T12:00:00+08:00')),60000);assert.equal(referenceInterval(Date.parse('2026-10-24T09:30:00+08:00')),60000);
});
test('metadata failures honor date Retry-After and back off across REST/WS maintenance attempts',async()=>{
 let now=Date.parse('2026-10-23T00:00:00Z'),calls=0;const r=createMetadataReader({clock:()=>now,fetcher:async()=>{calls++;return new Response('{}',{status:429,headers:{'Retry-After':'Fri, 23 Oct 2026 00:05:00 GMT'}});}});
 await assert.rejects(r.read('lighter','https://example.com'));assert.equal(r.state.lighter.until-now,300000);await assert.rejects(r.read('lighter','https://example.com'));assert.equal(calls,1);
 now+=300001;await assert.rejects(r.read('lighter','https://example.com'));assert.equal(calls,2);assert.equal(r.state.lighter.until-now,120000);
});
test('access denial is not reclassified as quota and successive network errors have increasing cooloffs',async()=>{
 let now=1000000;const r=createMetadataReader({clock:()=>now,fetcher:async()=>new Response('Forbidden',{status:403})});await assert.rejects(r.read('xyz','https://example.com'));assert.equal(r.state.xyz.until-now,300000);
 const n=createMetadataReader({clock:()=>now,fetcher:async()=>{throw Error('timeout');}});await assert.rejects(n.read('gate','https://example.com'));assert.equal(n.state.gate.until-now,30000);now+=30001;await assert.rejects(n.read('gate','https://example.com'));assert.equal(n.state.gate.until-now,60000);
});
test('Lighter subscriptions stay below message budget and old sockets cannot send delayed subscriptions',()=>{
 const queued:{fn:()=>void;ms:number}[]=[],sent:number[]=[];let at=0;const socket={readyState:1,send:()=>sent.push(at)};
 subscribePaced(socket,Array.from({length:82},(_,i)=>({channel:i})),{delay:(fn:()=>void,ms:number)=>{queued.push({fn,ms});}});
 for(const task of queued){at=task.ms;task.fn();}assert.equal(sent.length,82);assert.equal(sent.at(-1),40500);assert.ok(sent.length+6<200);
 socket.readyState=3;queued[0].fn();assert.equal(sent.length,82);assert.equal(reconnectDelay(1),15000);assert.equal(reconnectDelay(8),300000);
});
test('visible polling pauses hidden tabs, wakes once, avoids overlap and cleans up',async()=>{
 let handler:()=>void=()=>{},tick:()=>void=()=>{},calls=0,cleared=false,release:()=>void=()=>{};const doc={hidden:true,addEventListener:(_e:string,fn:any)=>handler=fn,removeEventListener:()=>handler=()=>{}};
 const stop=startVisiblePolling(doc as any,async()=>{calls++;await new Promise<void>(r=>release=r);},30000,{setInterval:((fn:any)=>{tick=fn;return 1;}) as any,clearInterval:(()=>{cleared=true;}) as any});
 tick();assert.equal(calls,0);doc.hidden=false;handler();tick();assert.equal(calls,1);release();await Promise.resolve();await Promise.resolve();tick();assert.equal(calls,2);stop();release();await Promise.resolve();tick();assert.equal(calls,2);assert.equal(cleared,true);
});
test('market API has a bounded canonical set of groups and rejects duplicate/unknown parameters',()=>{
 assert.equal(marketRoute('https://x/api/markets')?.key,'CN');assert.equal(marketRoute('https://x/api/markets?region=US&segment=dex')?.key,'US:dex');
 for(const q of ['region=US','region=CN&segment=cex','region=US&segment=no','region=CN&region=US','target=https://other'])assert.equal(marketRoute('https://x/api/markets?'+q),null);
});
test('stored provider snapshots exceeding one DO value reassemble exactly and missing chunks fail closed',async()=>{
 const data={collectedAt:123,gate:{quotes:Array.from({length:3000},(_,i)=>({name:'测试😀'+i,levels:'x'.repeat(80)}))},xyz:null,collectionStats:{bitget:{requests:12}}},writes=venueStorageWrites(data);
 assert.ok(Buffer.byteLength(JSON.stringify(data.gate))>128*1024);for(const value of Object.values(writes))assert.ok(Buffer.byteLength(JSON.stringify(value))<128*1024);
 const read=await readVenueStorage(writes['venues-meta'],async k=>writes[k]);assert.deepEqual(read.gate,data.gate);assert.deepEqual(read.collectionStats,data.collectionStats);
 delete writes['venues-gate-1'];await assert.rejects(readVenueStorage(writes['venues-meta'],async k=>writes[k]));
 const legacy=await readVenueStorage({collectedAt:100},async k=>k==='venues-gate'?data.gate:null);assert.deepEqual(legacy.gate,data.gate);
});
test('shared CN catalog admits only reviewed identities and cannot poison all-market collector',()=>{
 assert.deepEqual(new Set(SECURITIES.filter(s=>s.gate).map(s=>s.id)),new Set(CN_GATE_IDS));assert.equal(registeredGateSpec({name:'CXMT_USDT',contract_type:'stocks'}),true);assert.equal(registeredGateSpec({name:'CXMT_USDT',contract_type:'direct'}),false);
 const d={collectedAt:Date.now(),bitget:{specs:[],tickers:[],funding:[]},lighter:{details:[],quotes:{}},gate:{specs:[{name:'CXMT_USDT'}],quotes:{CXMT_USDT:{}}},xyz:{specs:[{name:'xyz:CXMT'}],quotes:{'xyz:CXMT':{}}}};
 assert.equal(validateExtraVenues(d),true);d.gate.specs[0].name='UNREVIEWED_USDT';assert.equal(validateExtraVenues(d),false);
});
test('collection liveness does not upgrade stale/future/error feeds to healthy quotes',()=>{
 const now=1000000;const h=collectorHealth({collectedAt:now-90001},{collectedAt:now,bitget:{observedAt:now,error:'403'},gate:{quotes:{}},xyz:{quotes:{}},lighter:{quotes:{}}},{collectedAt:now+10000},now);
 assert.equal(h.collectors.find(c=>c.source==='Binance')?.online,false);assert.equal(h.collectors.find(c=>c.source==='Bitget')?.online,false);assert.equal(h.collectors.find(c=>c.source==='长桥')?.online,false);
});
test('Tencent shared proxy allows only bounded public CN batch paths',()=>{
 assert.equal(publicMarketUrl('tencent','/q=sh600519,sz300502'),'https://qt.gtimg.cn/q=sh600519,sz300502');for(const target of ['/q=usNVDA','/q=sh600519?redirect=x','//evil/q=sh600519','/q=sh600519&x=1'])assert.equal(publicMarketUrl('tencent',target),null);
});
test('equity identity requires official RWA specification and pinned market id, not ticker equality',()=>{
 assert.equal(verifiedLighterEquity({symbol:'NVDA',market_id:110,market_type:'perp',multiplier:'1'}),true);
 assert.equal(verifiedLighterEquity({symbol:'NVDA',market_id:999,market_type:'perp',multiplier:'1'}),false);
 assert.equal(verifiedLighterEquity({symbol:'DASH',market_id:127,market_type:'perp',multiplier:'1'}),false);
 assert.equal(US_MARKETS.DASH?.Lighter,undefined);assert.equal(US_MARKETS.CL?.['trade.xyz'],undefined);
});
test('static cache survives actor recreation without renewing source time and refuses old or future entries',async()=>{
 let now=1000000,calls=0;const values:Record<string,any>={},storage={get:async(k:string)=>values[k],put:async(v:Record<string,unknown>)=>Object.assign(values,v)};
 const options={clock:()=>now,sleep:async()=>{},loadCache:(k:string)=>readResponseCache(storage,k),saveCache:(k:string,v:any)=>writeResponseCache(storage,k,v),fetcher:async()=>{calls++;return Response.json({code:0,data:[{symbol:'CXMTSTOCK_USDT',state:0}]});}};
 const first=new MarketRequestGovernor(options);await first.request('mexc','/api/v1/contract/detail');now+=60000;
 const next=new MarketRequestGovernor(options);const hit=await next.request('mexc','/api/v1/contract/detail');assert.equal(calls,1);assert.equal(hit.headers['X-Market-Observed-At'],'1000000');
 now+=240001;await new MarketRequestGovernor(options).request('mexc','/api/v1/contract/detail');assert.equal(calls,2);
});
test('persistent response cache handles a catalog larger than one value and compact MEXC data preserves native specs',async()=>{
 const values:Record<string,any>={},storage={get:async(k:string)=>values[k],put:async(v:Record<string,unknown>)=>Object.assign(values,v)},body='字😀'.repeat(60000);
 await writeResponseCache(storage,'catalog',{at:123,result:{status:200,headers:{},body}});assert.equal((await readResponseCache(storage,'catalog'))?.result.body,body);assert.ok(Object.values(values).every(v=>Buffer.byteLength(JSON.stringify(v))<128*1024));
 const data=compactPublicPayload('mexc','https://contract.mexc.com/api/v1/contract/detail',{code:0,data:[{symbol:'CXMTSTOCK_USDT',contractSize:'0.01',volUnit:1,state:0,irrelevant:'x'},{symbol:'BTC_USDT',contractSize:1}]});assert.deepEqual(data.data,[{symbol:'CXMTSTOCK_USDT',contractSize:'0.01',volUnit:1,state:0}]);
});
test('health labels distinguish native trading status from stale, missing and unreviewed data',()=>{
 const m={mapping:'verified',bids:[{}],asks:[{}],sourceTime:10000,status:'trading'} as any;assert.equal(marketDataStatus(m,20000,30),'有效快照');assert.equal(marketDataStatus(m,50000,30),'盘口过期');assert.equal(marketDataStatus({...m,sourceTime:null},20000,30),'源时间缺失');assert.equal(marketDataStatus({...m,mapping:'pending'},20000,30),'映射待核');assert.equal(marketDataStatus({...m,asks:[]},20000,30),'盘口缺失');
});
