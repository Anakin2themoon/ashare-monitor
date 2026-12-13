import test from 'node:test';import assert from 'node:assert/strict';
import {validCollectorStatus} from '../lib/collector-status.ts';
import {collectorHealth} from '../lib/data-health.ts';
import {localCollectorStatus} from '../scripts/local-collector-status.mjs';
test('Binance failure reports distinguish last successful upload from HTTP 451 and cooldown',()=>{
 const now=1_000_000;
 const state={collectedAt:now-300_000,collectorFailure:{observedAt:now-120_000,status:451,retryAt:now+600_000}};
 const check=()=>{
  const result=collectorHealth(state,null,null,now).collectors[0];
  assert.ok('lastFailure' in result);
  return result;
 };
 assert.equal(check().online,false);
 assert.equal(check().lastUpload,state.collectedAt);
 assert.equal(check().lastFailure,state.collectorFailure.observedAt);
 assert.match(check().error??'',/最后上报.*HTTP 451/);
 state.collectedAt=now-1000;
 assert.equal(check().online,true);
 assert.equal(check().retryAt,null);
});
const response=()=>{let body='';const res={statusCode:200,setHeader:()=>{},end:(s:string)=>{body=s;}};return {res,body:()=>body};};
test('local diagnostics uses bounded Node transport and preserves upstream failures',async()=>{
 const urls:string[]=[];const handler=localCollectorStatus(async u=>{urls.push(String(u));return Response.json({error:'unavailable'},{status:503})});const r=response();
 await handler({method:'GET',url:''},r.res);assert.deepEqual(urls,['https://ashare.date/api/data/status']);assert.equal(r.res.statusCode,503);assert.equal(JSON.parse(r.body()).error,'unavailable');
});
test('local diagnostic proxy cannot be used for mutations or arbitrary targets',async()=>{
 let calls=0;const h=localCollectorStatus(async()=>{calls++;return Response.json({})});
 for(const req of [{method:'POST',url:''},{method:'GET',url:'?target=https://other'},{method:'GET',url:'/unknown'}]){const r=response();await h(req,r.res);assert.equal(r.res.statusCode,400);}assert.equal(calls,0);
});
test('local network errors become explicit JSON errors rather than a false successful status',async()=>{
 const r=response();await localCollectorStatus(async()=>{throw Error('network')})({method:'GET',url:'/'},r.res);assert.equal(r.res.statusCode,502);assert.match(JSON.parse(r.body()).error,/网络/);
});
test('diagnostics validates successful JSON shape before rendering collector rows',()=>{
 const row={source:'Binance',ageSeconds:12,lastUpload:1000,online:true,detail:'94 quotes',error:null},s={at:2000,collectors:[row],localGovernors:[],governors:[]};
 assert.equal(validCollectorStatus(s),true);
 for(const d of [null,{error:'offline'},{...s,collectors:null},{...s,collectors:[{...row,online:'yes'}]},{...s,collectors:[{...row,ageSeconds:NaN}]}])assert.equal(validCollectorStatus(d),false);
});
