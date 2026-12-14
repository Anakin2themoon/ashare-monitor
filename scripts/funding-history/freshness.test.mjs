import test from 'node:test';
import assert from 'node:assert/strict';
import {archiveCutoff,nextRun,retryNetwork} from './freshness.mjs';
import {historyRequest,fetchHistory} from './adapters.mjs';

const hour=Date.UTC(2026,11,14,10),end=hour+120000,start=hour-86400000;
test('hourly backfill waits for publication, failed runs retry without skipping a slot',()=>{
 assert.equal(archiveCutoff(end-1),end-3600000);
 assert.equal(archiveCutoff(end),end);
 assert.equal(nextRun(end+1,true),end+3600000);
 assert.equal(nextRun(end+1,false),end+180001);
 assert.equal(nextRun(end+3599999,false),end+3600000);
});
test('incremental requests use bounded inclusive milliseconds and no future tolerance',async()=>{
 const p=new URL(historyRequest('Binance','UNITREEUSDT',{start,end}).url).searchParams;
 assert.equal(+p.get('limit'),200);
 assert.equal(+p.get('endTime'),end-1);
 assert.equal(historyRequest('trade.xyz','xyz:UNITREE',{start,end}).body.endTime,end-1);
 const out=await fetchHistory({asset:'UNITREE',venue:'Binance',symbol:'UNITREEUSDT',start,end},
  {clock:()=>end,request:async()=>[{symbol:'UNITREEUSDT',fundingRate:'0',fundingTime:end+1}]});
 assert.match(out.error,/Future/);
 assert.equal(out.exhausted,false);
});
test('transient transport failures retry, HTTP rejections are never retried directly',async()=>{
 let calls=0;
 assert.equal(await retryNetwork(async()=>{if(++calls<3)throw Error('fetch failed');return true;},async()=>{}),true);
 assert.equal(calls,3);
 await assert.rejects(retryNetwork(async()=>{calls++;throw Error('HTTP 451');},async()=>{}));
 assert.equal(calls,4);
});

test('archived spread retains negative results and is independent of storage order',async()=>{
 const {historyPairSummaries}=await import('./summary.mjs');
 const day=86400000,cutoff=hour-10*3600000;
 const leg=(venue,rate)=>({asset:'UNITREE',venue,end:cutoff,events:[{at:cutoff-day*20,rate}],coverage:[{start:cutoff-day*30,end:cutoff,verified:true}]});
 const a=leg('Binance',.003),b=leg('trade.xyz',.001);
 for(const order of [[a,b],[b,a]]){
  const p=historyPairSummaries(order)[0];
  assert.equal(p.long,'Binance');
  assert.equal(p.rateDifference,-.002);
  assert.equal(p.consistent,false);
 }
});
