import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
import {DAY,compareFunding,covered} from './core.mjs';import {historyPairSummaries,rankHistoricalPairs} from './summary.mjs';import {fetchHistory} from './adapters.mjs';import {auditHistoryWindows} from './grid.mjs';import {updateCachedHistory,atomicJson,cacheKey} from './cache.mjs';
const start=Date.UTC(2026,6,1),end=start+90*DAY,HOUR=3600000;
const series=(venue,rate)=>({version:1,asset:'NVDA',venue,symbol:venue==='Gate'?'NVDA_USDT':'xyz:NVDA',start,end,unitVerified:true,exhausted:true,error:null,coverage:[{start,end,verified:true}],events:Array.from({length:2160},(_,i)=>({at:start+i*HOUR,rate,kind:'Regular'}))});
test('90 days uses real 2160 hourly settlements, scaled consistency gates and same-direction monthly comparison',()=>{
 const a=series('Gate',0),b=series('trade.xyz',.00001),q=historyPairSummaries([a,b],90)[0],m=historyPairSummaries([a,b],30)[0];
 assert.equal(q.completeDays,90);assert.equal(q.minimumDays,63);assert.equal(q.minimumPositiveWeeks,9);assert.ok(q.consistent);assert.ok(Math.abs(q.rateDifference-.0216)<1e-12);assert.ok(Math.abs(q.otherDifference-m.rateDifference)<1e-12);assert.ok(Math.abs(m.otherDifference-q.rateDifference)<1e-12);assert.ok(Math.abs(q.sampleApr-q.rateDifference/2*365/90)<1e-12);
 const short={...a,coverage:[{start:end-30*DAY,end,verified:true}]};assert.equal(historyPairSummaries([short,b],90)[0].monthlyCovered,false);assert.equal(historyPairSummaries([short,b],30)[0].monthlyCovered,true);
});
test('top ten is stable-first then sample APR, excludes incomplete and non-positive windows, and never mixes periods',()=>{
 const rows=Array.from({length:14},(_,i)=>({asset:'A'+i,long:'Gate',short:'trade.xyz',days:90,monthlyCovered:true,selectionVerified:true,rateDifference:(i+1)/100,sampleApr:(i+1)/10,consistent:true,positiveDayRatio:.8,maxDrawdownRate:.001}));
 rows.push({...rows[0],asset:'incomplete',rateDifference:1,sampleApr:10,monthlyCovered:false},{...rows[0],asset:'month',days:30,sampleApr:100},{...rows[0],asset:'loss',rateDifference:-.1,sampleApr:20},{...rows[0],asset:'unstable',consistent:false,sampleApr:99});
 const top=rankHistoricalPairs(rows,90);assert.equal(top.length,10);assert.equal(top[0].asset,'A13');assert.ok(top.every(p=>p.days===90&&p.monthlyCovered&&p.consistent));assert.equal(rows[0].asset,'A0');
});
test('an older schedule change cannot wipe out independently verified recent-month coverage',()=>{
 const s=series('trade.xyz',.00001);s.events.splice(100,1);const grid=auditHistoryWindows(s);assert.equal(covered({coverage:grid.coverage},start,end),false);assert.equal(covered({coverage:grid.coverage},end-30*DAY,end),true);
});
test('Lighter short 749-row pages must continue backwards for a true 90-day archive',async()=>{
 const all=Array.from({length:2250},(_,i)=>({timestamp:(end-HOUR*(i+1))/1000,rate:'0.001',value:'0.002',direction:'long'}));let calls=0;
 const r=await fetchHistory({asset:'NVDA',venue:'Lighter',symbol:'NVDA',marketId:110,start,end},{clock:()=>end+DAY,request:async(_v,s)=>{calls++;const cutoff=Number(new URL(s.url).searchParams.get('end_timestamp'));return {code:200,resolution:'1h',fundings:all.filter(x=>x.timestamp<=cutoff).slice(0,749)};}});
 assert.equal(calls,3);assert.equal(r.events.length,2160);assert.equal(r.exhausted,true);assert.equal(r.error,null);
});
test('extending a cached month backwards must fetch the older 60 days, and a failure preserves the good archive',async()=>{
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'quarter-history-')),instrument={asset:'NVDA',venue:'trade.xyz',symbol:'xyz:NVDA',quote:'USDC'},old={...series('trade.xyz',.00001),start:end-30*DAY,events:series('trade.xyz',.00001).events.filter(e=>e.at>=end-30*DAY),updatedAt:end+1,pages:[]};let first;
 try{
  await atomicJson(path.join(directory,cacheKey(instrument)+'.json'),old);
  const failed=await updateCachedHistory(instrument,{directory,start,end,clock:()=>end+DAY,request:async(_v,s)=>{first=s.body.startTime;throw Error('HTTP 429');}});assert.equal(first,start);assert.equal(failed.start,old.start);assert.equal(failed.retainedPrevious,true);assert.equal(failed.events.length,720);
  const all=series('trade.xyz',.00001).events.map(e=>({coin:'xyz:NVDA',time:e.at,fundingRate:String(e.rate)}));
  const full=await updateCachedHistory(instrument,{directory,start,end,clock:()=>end+DAY,request:async(_v,s)=>all.filter(x=>x.time>=s.body.startTime&&x.time<=s.body.endTime).slice(0,500)});assert.equal(full.start,start);assert.equal(full.events.length,2160);assert.ok(covered(full,start,end));
 }finally{await fs.rm(directory,{recursive:true,force:true});}
});
