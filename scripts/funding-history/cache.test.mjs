import test from 'node:test';import assert from 'node:assert/strict';import {mkdtemp,rm} from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
import {auditReturnedGrid,updateCachedHistory,readJson,cacheKey} from './cache.mjs';import {DAY,selectFixedDirection} from './core.mjs';
const HOUR=3600000,start=Date.UTC(2026,8,29),end=start+30*DAY;
const fixture=()=>({asset:'NVDA',venue:'Gate',symbol:'NVDA_USDT',quote:'USDT',start,end,exhausted:true,unitVerified:true,error:null,events:Array.from({length:90},(_,i)=>({at:start+i*8*HOUR,rate:0,kind:'Regular'}))});
test('returned grid audit recognizes fixed cadence but rejects holes, changed cadence and short listing history',()=>{
 const s=fixture();assert.equal(auditReturnedGrid(s).coverage[0].start,start);assert.equal(auditReturnedGrid(s).coverage[0].end,end);assert.equal(auditReturnedGrid(s).intervalMs,8*HOUR);
 s.events.splice(20,1);assert.equal(auditReturnedGrid(s).coverage.length,0);
 const short={...fixture(),events:fixture().events.slice(-5)};assert.equal(auditReturnedGrid(short).coverage.length,0);
 const unverified={...fixture(),unitVerified:false};assert.equal(auditReturnedGrid(unverified).coverage.length,0);
 const late={...fixture(),events:fixture().events.slice(30)};assert.ok(auditReturnedGrid(late).coverage[0].start>start);
});
test('last seven days cannot retrospectively reverse the direction picked in the first 23 days',()=>{
 const left={...fixture(),venue:'Gate',coverage:[{start,end,verified:true}],events:Array.from({length:30},(_,i)=>({at:start+i*DAY,rate:i<23?0:.003,kind:'Regular'}))};
 const right={...left,venue:'Binance',events:left.events.map(e=>({...e,rate:.0005}))};
 const r=selectFixedDirection(left,right,{start,end,costU:0});assert.equal(r.long,'Gate');assert.equal(r.short,'Binance');assert.ok(r.selection.trainingDifference>0);assert.ok(r.selection.validationDifference<0);assert.equal(r.selection.validationPositive,false);
});
test('persistent cache reuses the same window and fetches only an overlapping increment',async()=>{
 const directory=await mkdtemp(path.join(os.tmpdir(),'funding-history-'));let calls=0,firstStart;
 const instrument={asset:'NVDA',venue:'trade.xyz',symbol:'xyz:NVDA',quote:'USDC'};
 const all=Array.from({length:31*24},(_,i)=>({coin:'xyz:NVDA',time:start+i*HOUR,fundingRate:'0.00001'}));
 const request=async(_v,s)=>{calls++;firstStart??=s.body.startTime;return all.filter(x=>x.time>=s.body.startTime&&x.time<=s.body.endTime).slice(0,500);};
 try{
  const a=await updateCachedHistory(instrument,{directory,start,end,request,clock:()=>end+DAY*2});assert.equal(a.events.length,720);assert.equal(calls,2);
  const b=await updateCachedHistory(instrument,{directory,start,end,request,clock:()=>end+DAY*2});assert.equal(b.cacheHit,true);assert.equal(calls,2);
  firstStart=null;const c=await updateCachedHistory(instrument,{directory,start:start+DAY,end:end+DAY,request,clock:()=>end+DAY*2});assert.equal(firstStart,end-DAY);assert.equal(c.events.length,720);assert.equal(c.quote,'USDC');assert.equal(c.start,start+DAY);
  assert.equal((await readJson(path.join(directory,cacheKey(instrument)+'.json'))).end,end+DAY);
 }finally{await rm(directory,{recursive:true,force:true});}
});
