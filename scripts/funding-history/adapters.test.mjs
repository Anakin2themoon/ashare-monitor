import test from 'node:test';import assert from 'node:assert/strict';
import {fetchHistory,parseHistory,validateCoverage,historyRequest} from './adapters.mjs';
import {DAY} from './core.mjs';
const start=Date.UTC(2026,8,29),end=start+30*DAY,clock=()=>end+DAY;
const row=(at,rate='0.0001')=>({coin:'xyz:NVDA',time:at,fundingRate:rate});
test('xyz paginates beyond 500, overlaps the last timestamp and removes duplicates',async()=>{
 const all=Array.from({length:720},(_,i)=>row(start+i*3600000)),calls=[];
 const result=await fetchHistory({asset:'NVDA',venue:'trade.xyz',symbol:'xyz:NVDA',start,end},{clock,request:async(_v,s)=>{calls.push(s.body.startTime);return all.filter(x=>x.time>=s.body.startTime).slice(0,500);}});
 assert.equal(result.events.length,720);assert.equal(result.exhausted,true);assert.equal(calls[1],all[499].time);assert.equal(result.pages.length,2);assert.equal(result.coverage.length,0);assert.ok(result.reasons.some(x=>x.includes('日程')));
});
test('Bitget walks descending pages until it crosses the requested start',async()=>{
 const all=Array.from({length:800},(_,i)=>({symbol:'NVDAUSDT',fundingTime:String(end-3600000*(i+1)),fundingRate:'0'}));let count=0;
 const r=await fetchHistory({asset:'NVDA',venue:'Bitget',symbol:'NVDAUSDT',start,end},{clock,request:async(_v,s)=>{count++;const page=Number(new URL(s.url).searchParams.get('pageNo'));return {code:'00000',data:all.slice((page-1)*100,page*100)};}});
 assert.equal(count,8);assert.equal(r.events.length,720);assert.ok(r.events.every(x=>x.rate===0));assert.equal(r.exhausted,true);
});
test('Gate descending pagination stays in seconds and excludes the previous boundary',async()=>{
 const all=Array.from({length:1400},(_,i)=>({t:(end-1800000*(i+1))/1000,r:'0.00002'}));let calls=0;
 const r=await fetchHistory({asset:'NVDA',venue:'Gate',symbol:'NVDA_USDT',start,end},{clock,request:async(_v,s)=>{calls++;const p=new URL(s.url).searchParams;return all.filter(x=>x.t>=Number(p.get('from'))&&x.t<=Number(p.get('to'))).slice(0,1000);}});
 assert.equal(calls,2);assert.equal(r.exhausted,true);assert.equal(r.events.length,1400);assert.equal(r.events[0].at,all.at(-1).t*1000);
});
test('Binance shared-time Special event survives a full page boundary',async()=>{
 const all=Array.from({length:1100},(_,i)=>({symbol:'NVDAUSDT',fundingTime:start+i*1000000,fundingRate:'0.0001',rateType:'Regular'}));all.splice(1000,0,{...all[999],fundingRate:'0.003',rateType:'Special'});
 const r=await fetchHistory({asset:'NVDA',venue:'Binance',symbol:'NVDAUSDT',start,end},{clock,request:async(_v,s)=>all.filter(x=>x.fundingTime>=Number(new URL(s.url).searchParams.get('startTime'))).slice(0,1000)});
 assert.equal(r.events.length,1101);assert.equal(r.events.filter(x=>x.kind==='Special').length,1);assert.equal(r.exhausted,true);
});
test('failed pages, repeated pages and safety caps never assert coverage',async()=>{
 const base={asset:'NVDA',venue:'trade.xyz',symbol:'xyz:NVDA',start,end},full=Array.from({length:500},(_,i)=>row(start+i*3600000));
 for(const options of [{maxPages:1,request:async()=>full},{request:async()=>{throw Error('HTTP 429');}},{request:async()=>full}]){const r=await fetchHistory(base,{clock,...options});assert.equal(r.exhausted,false);assert.equal(r.coverage.length,0);assert.ok(r.error);}
});
test('transport completeness alone cannot prove the historical settlement calendar',()=>{
 const events=Array.from({length:90},(_,i)=>({at:start+i*8*3600000,rate:0,kind:'Regular'}));
 assert.equal(validateCoverage(events,start,end,{exhausted:true}).coverage.length,0);
 const schedule=[{start,end,anchor:0,intervalMs:8*3600000,evidence:'fixture verified historical schedule'}];
 const good=validateCoverage(events,start,end,{exhausted:true,schedule});assert.deepEqual(good.coverage,[{start,end,verified:true}]);
 events.splice(20,1);const missing=validateCoverage(events,start,end,{exhausted:true,schedule});assert.ok(missing.reasons[0].includes('缺失'));assert.equal(missing.coverage[0].end,start+20*8*3600000);assert.equal(missing.coverage[1].start,start+21*8*3600000);
 assert.ok(validateCoverage(events,start,end,{exhausted:true,schedule,unitVerified:false}).coverage.every(x=>!x.verified));
});
test('Lighter count_back overshoot is filtered; unverified protocol versions stay quarantined',async()=>{
 const raw=[{timestamp:start/1000-3600,rate:'0.01',value:'0.02',direction:'long'},{timestamp:start/1000,rate:'0.01',value:'0.02',direction:'short'}];
 const r=await fetchHistory({asset:'NVDA',venue:'Lighter',symbol:'NVDA',marketId:110,start,end,unitVerified:false},{clock,request:async()=>({code:200,resolution:'1h',fundings:raw})});
 assert.equal(r.events.length,1);assert.equal(r.events[0].rate,-.0001);assert.equal(r.unitVerified,false);assert.ok(r.reasons.some(x=>x.includes('单位')));
});
test('malformed rows, wrong identities, future events and bad windows cannot quietly become zero',async()=>{
 assert.throws(()=>parseHistory('Binance','NVDAUSDT',[{symbol:'TSLAUSDT',fundingTime:start,fundingRate:0}]));assert.throws(()=>parseHistory('Gate','NVDA_USDT',[{t:start/1000,r:null}]));assert.throws(()=>historyRequest('Lighter','NVDA',{start,end}));
 const r=await fetchHistory({asset:'NVDA',venue:'trade.xyz',symbol:'xyz:NVDA',start,end},{clock,request:async()=>[row(clock()+10001)]});assert.ok(r.error.includes('Future'));assert.equal(r.exhausted,false);
 await assert.rejects(fetchHistory({asset:'NVDA',venue:'Gate',symbol:'NVDA_USDT',start,end:start+32*DAY},{clock,request:async()=>[]}));
});
