import test from 'node:test';import assert from 'node:assert/strict';
import {covered} from '../scripts/funding-history/core.mjs';
import {cleanHistorySeries,cleanHistoryBatch,historyIsNewer,historyStorageWrites,readHistorySeries,historyRoute} from '../lib/funding-history-storage.ts';
const start=Date.UTC(2026,8,29),end=start+30*86400000;
const fixture=()=>({version:1,asset:'NVDA',venue:'Binance',symbol:'NVDAUSDT',quote:'USDT',start,end,updatedAt:end+1000,requestedAt:end+1000,exhausted:true,unitVerified:true,error:null,pages:[{page:1,count:90,oldest:start,newest:end-8*3600000,fetchedAt:end+1000}],events:Array.from({length:90},(_,i)=>({at:start+i*8*3600000+2,rate:.0001,kind:'Regular'}))});
test('history API accepts only registered securities and a single bounded selection',()=>{
 assert.equal(historyRoute('https://x/api/funding/history?asset=NVDA')?.asset,'NVDA');assert.equal(historyRoute('https://x/api/funding/history')?.asset,null);
 for(const s of ['asset=unlisted','asset=NVDA&asset=TSLA','asset=NVDA&url=https://example.com','asset=../NVDA'])assert.equal(historyRoute('https://x/api/funding/history?'+s),null);
});
test('atomic history ingestion rejects duplicate venues, mismatched securities and mixed cutoff windows',()=>{
 const a=fixture(),b={...fixture(),venue:'Gate',symbol:'NVDA_USDT'},batch={series:[a,b],expectedVenues:['Binance','Gate']};
 const good=cleanHistoryBatch(batch,end+2000);assert.equal(good.atomic,true);assert.equal(good.series.length,2);
 for(const change of [{series:[a,a]},{series:[a,{...b,end:end-3600000}]},{series:[a,{...b,asset:'TSLA',symbol:'TSLA_USDT'}]},{expectedVenues:['Binance']},{expectedVenues:['Binance','Lighter']}])assert.throws(()=>cleanHistoryBatch({...batch,...change},end+2000));
 const normalized=cleanHistorySeries(a,end+2000);assert.equal(historyIsNewer({updatedAt:a.updatedAt,normalizationVersion:1},normalized),true);assert.equal(historyIsNewer({updatedAt:a.updatedAt,normalizationVersion:normalized.normalizationVersion,mappingPolicyVersion:normalized.mappingPolicyVersion,archivePolicyVersion:normalized.archivePolicyVersion,unitVerified:true},normalized),false);assert.equal(historyIsNewer({updatedAt:a.updatedAt+1,normalizationVersion:1},normalized),false);
});
test('verified funding units do not promote observation-only CXMT/Lighter share identity',()=>{
 const raw={...fixture(),asset:'CXMT',venue:'Lighter',symbol:'CXMT',marketId:217,quote:'USDC'};
 const data=cleanHistorySeries(raw,end+2000);assert.equal(data.unitVerified,true);assert.equal(data.mapping,'pending');assert.equal(data.coverage.length,0);assert.ok(data.reasons.some(x=>x.includes('迁移')));
 const unitree=cleanHistorySeries({...raw,asset:'UNITREE',symbol:'UNITREE',marketId:220},end+2000);assert.equal(unitree.mapping,'verified');assert.ok(unitree.coverage.length);
});
test('history ingest recalculates coverage instead of trusting client profitability or verification claims',()=>{
 const raw={...fixture(),coverage:[{start,end,verified:false}],eligible:true};const data=cleanHistorySeries(raw,end+2000);assert.equal(data.coverage[0].verified,true);assert.ok(!('eligible' in data));
 raw.events.splice(10,1);const missing=cleanHistorySeries(raw,end+2000);assert.equal(covered(missing,start,end),false);
 for(const change of [{symbol:'TSLAUSDT'},{quote:'USDC'},{end:end+86400000*2},{events:[{at:start,rate:null,kind:'Regular'}]},{events:[{at:start,rate:1,kind:'Special'}],venue:'Gate',symbol:'NVDA_USDT'}])assert.throws(()=>cleanHistorySeries({...fixture(),...change},end+2000));
});
test('history storage chunks stay below DO limits and missing fragments fail closed',async()=>{
 const raw=fixture();raw.events=Array.from({length:720},(_,i)=>({at:start+i*3600000,rate:.00001,kind:'Regular'}));const data=cleanHistorySeries(raw,end+2000),writes=historyStorageWrites(data);
 assert.ok(Object.keys(writes).length>2);for(const value of Object.values(writes))assert.ok(Buffer.byteLength(JSON.stringify(value))<128*1024);
 assert.deepEqual(await readHistorySeries('NVDA','Binance',async k=>writes[k]),data);delete writes['history:NVDA:Binance:1'];await assert.rejects(readHistorySeries('NVDA','Binance',async k=>writes[k]));
});
test('a 90-day hourly archive remains bounded and round-trips through chunked storage',async()=>{
 const raw={...fixture(),end:start+90*86400000,updatedAt:start+90*86400000+1000,requestedAt:start+90*86400000+1000};raw.events=Array.from({length:2160},(_,i)=>({at:start+i*3600000,rate:.00001,kind:'Regular'}));raw.pages=[];
 const data=cleanHistorySeries(raw,raw.end+2000),writes=historyStorageWrites(data);assert.equal(data.events.length,2160);assert.ok(data.coverage.some(c=>c.start===raw.start&&c.end===raw.end));for(const v of Object.values(writes))assert.ok(Buffer.byteLength(JSON.stringify(v))<128*1024);assert.deepEqual(await readHistorySeries('NVDA','Binance',async k=>writes[k]),data);
 assert.throws(()=>cleanHistorySeries({...raw,start:raw.start-4*86400000},raw.end+2000));
});

test('archive ingestion requires a closed observation window at request time',()=>{
 const raw=fixture();
 assert.throws(()=>cleanHistorySeries(raw,raw.updatedAt-1));
 assert.throws(()=>cleanHistorySeries({...raw,requestedAt:end-1},end+2000));
 assert.throws(()=>cleanHistorySeries({...raw,pages:[{...raw.pages[0],fetchedAt:end+1500}]},end+2000));
});
