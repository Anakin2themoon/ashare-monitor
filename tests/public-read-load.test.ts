import test from 'node:test';
import assert from 'node:assert/strict';
import {SharedPublicReads,edgePublicRead} from '../lib/public-read-cache';
import {validCollectorStatus} from '../lib/collector-status';
import {binanceHealthInput,venueHealthInput,collectorHealth} from '../lib/data-health';

test('500 cold concurrent dashboard reads build once per partition, preserve source time and expire',async()=>{
 let now=3000,calls=0;
 const reads=new SharedPublicReads(()=>now);
 const keys=['CN','US:reference','US:cex','US:dex','status'];
 const load=async(key:string)=>{calls++;await new Promise(r=>setTimeout(r,3));return {key,at:now-2000};};
 await Promise.all(Array.from({length:500},async(_,i)=>{
  const key=keys[i%keys.length],r=await reads.json(key,()=>load(key));
  assert.deepEqual(await r.json(),{key,at:1000});
 }));
 assert.equal(calls,5);
 now+=3001;
 const r=await reads.json('CN',()=>load('CN'));
 assert.equal(((await r.json()) as {at:number}).at,4001);assert.equal(calls,6);
});

test('a failed build is retried and never cached',async()=>{
 const reads=new SharedPublicReads();
 await assert.rejects(reads.json('CN',async()=>{throw Error('upstream')}));
 assert.equal(await (await reads.json('CN',async()=>123)).json(),123);
});

test('edge caches successful public JSON only, preserves source timestamps, tolerates cache outage',async()=>{
 const map=new Map<string,Response>(),jobs:Promise<unknown>[]=[];
 const cache={match:async(k:string)=>map.get(k)?.clone(),put:async(k:string,r:Response)=>{map.set(k,r);}};
 let calls=0;
 const load=async()=>{calls++;return Response.json({at:100});};
 const read=(key:string)=>edgePublicRead(key,cache,p=>jobs.push(p),load);
 assert.equal((await read('CN')).headers.get('X-Market-Read'),'MISS');await Promise.all(jobs);
 const hit=await read('CN');assert.equal(hit.headers.get('X-Market-Read'),'HIT');assert.equal(hit.headers.get('Cache-Control'),'no-store');
 assert.deepEqual(await hit.json(),{at:100});assert.equal(calls,1);
 assert.equal((await edgePublicRead('status',cache,p=>jobs.push(p),async()=>Response.json({}, {status:503}))).status,503);assert.equal(map.size,1);
 const bad={match:async()=>{throw Error('read');},put:async()=>{throw Error('write');}};
 assert.deepEqual(await (await edgePublicRead('CN',bad,p=>jobs.push(p),load)).json(),{at:100});await Promise.all(jobs);
});

test('compact health counters preserve source errors and freshness across a minute boundary',()=>{
 const t=1000000,bin={collectedAt:t,book:[{}]},venues={collectedAt:t,bitget:{tickers:[],observedAt:t,error:'failed'},gate:{metaAt:t,quotes:{a:{}}},xyz:{observedAt:t,quotes:{}},lighter:{catalogAt:t,quotes:{}}};
 for(const now of [t,t+100000,t+200000])assert.deepEqual(collectorHealth(bin,venues,null,now),collectorHealth(binanceHealthInput(bin),venueHealthInput(venues),null,now));
});

test('warming input does not invalidate the entire public health document',()=>{
 const d=collectorHealth(null,{bitget:{observedAt:0,error:'warming'}},null,100000);
 assert.equal(d.collectors[1].lastUpload,null);
 assert.equal(d.collectors[1].online,false);
 assert.equal(validCollectorStatus({...d,governors:[]}),true);
});
