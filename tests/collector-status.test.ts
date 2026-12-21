import test from 'node:test';import assert from 'node:assert/strict';
import {collectorState,dependentFeedState,validCollectorStatus} from '../lib/collector-status.ts';
import {fxHealth} from '../lib/market-data-status.ts';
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
 assert.equal(collectorState(check(),now),'访问受限 · HTTP 451');
 assert.equal(collectorState(check(),now,true),'上次记录');
 assert.match(check().error??'',/最后上报.*HTTP 451/);
 state.collectedAt=now-1000;
 assert.equal(check().online,true);
 assert.equal(check().retryAt,null);
 assert.equal(collectorState(check(),now),'上传正常');
 assert.equal(collectorState(check(),now+92000),'上传过期');
});

test('healthy transport can publish reference-only FX and can retain stale dependent feeds',()=>{
 const now=1_000_000;
 const fx={bid:1,ask:1.0001,receivedAt:now-300,sourceTime:now-300,source:'test'};
 assert.equal(fxHealth(fx,now),'双边报价有效');
 assert.equal(fxHealth({...fx,sourceTime:null,referenceOnly:true},now),'仅估值 · 跨币种测算暂停');
 assert.equal(fxHealth({...fx,sourceTime:now-150001},now),'汇率已过期');
 assert.equal(fxHealth({...fx,sourceTime:now+1},now),'源时间待核');
 const feed={source:'分红套利',lastUpload:now-90001,ttlMs:90000};
 assert.equal(dependentFeedState(feed,now),'快照已过期');
 assert.equal(dependentFeedState({...feed,lastUpload:now-1},now),'快照已更新');
 assert.equal(dependentFeedState({...feed,lastUpload:null},now),'暂无快照');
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
