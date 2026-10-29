import test from 'node:test';import assert from 'node:assert/strict';
import {cleanHistorySeries,historyStorageWrites,readHistorySeries,historyRoute} from '../lib/funding-history-storage.ts';
const start=Date.UTC(2026,8,29),end=start+30*86400000;
const fixture=()=>({version:1,asset:'NVDA',venue:'Binance',symbol:'NVDAUSDT',quote:'USDT',start,end,updatedAt:end+1000,requestedAt:end+1000,exhausted:true,unitVerified:true,error:null,pages:[{page:1,count:90,oldest:start,newest:end-8*3600000,fetchedAt:end+1000}],events:Array.from({length:90},(_,i)=>({at:start+i*8*3600000+2,rate:.0001,kind:'Regular'}))});
test('history API accepts only registered securities and a single bounded selection',()=>{
 assert.equal(historyRoute('https://x/api/funding/history?asset=NVDA')?.asset,'NVDA');assert.equal(historyRoute('https://x/api/funding/history')?.asset,null);
 for(const s of ['asset=unlisted','asset=NVDA&asset=TSLA','asset=NVDA&url=https://example.com','asset=../NVDA'])assert.equal(historyRoute('https://x/api/funding/history?'+s),null);
});
test('history ingest recalculates coverage instead of trusting client profitability or verification claims',()=>{
 const raw={...fixture(),coverage:[{start,end,verified:false}],eligible:true};const data=cleanHistorySeries(raw,end+2000);assert.equal(data.coverage[0].verified,true);assert.ok(!('eligible' in data));
 raw.events.splice(10,1);const missing=cleanHistorySeries(raw,end+2000);assert.equal(missing.coverage.length,0);
 for(const change of [{symbol:'TSLAUSDT'},{quote:'USDC'},{end:end+86400000*2},{events:[{at:start,rate:null,kind:'Regular'}]},{events:[{at:start,rate:1,kind:'Special'}],venue:'Gate',symbol:'NVDA_USDT'}])assert.throws(()=>cleanHistorySeries({...fixture(),...change},end+2000));
});
test('history storage chunks stay below DO limits and missing fragments fail closed',async()=>{
 const raw=fixture();raw.events=Array.from({length:720},(_,i)=>({at:start+i*3600000,rate:.00001,kind:'Regular'}));const data=cleanHistorySeries(raw,end+2000),writes=historyStorageWrites(data);
 assert.ok(Object.keys(writes).length>2);for(const value of Object.values(writes))assert.ok(Buffer.byteLength(JSON.stringify(value))<128*1024);
 assert.deepEqual(await readHistorySeries('NVDA','Binance',async k=>writes[k]),data);delete writes['history:NVDA:Binance:1'];await assert.rejects(readHistorySeries('NVDA','Binance',async k=>writes[k]));
});
