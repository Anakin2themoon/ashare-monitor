import test from 'node:test';
import assert from 'node:assert/strict';
import {alpacaSnapshotQuotes,loadAlpacaReference} from '../lib/alpaca-reference.ts';
const now=Date.parse('2026-10-21T03:00:00Z');
const payload=(t:string,p=222)=>({NVDA:{latestTrade:{p,t},latestQuote:{bp:100,ap:400,t:'2026-10-21T03:00:00Z'}}});
test('authorized reference separates pre/regular/post and true overnight trade timestamps',()=>{
 for(const [t,session] of [['2026-10-20T12:00:00Z','美股盘前'],['2026-10-20T15:00:00Z','美股常规时段'],['2026-10-20T23:30:00Z','美股盘后']]){
  const q=alpacaSnapshotQuotes(payload(t),['NVDA'],'sip',now).NVDA;assert.equal(q.session,session);assert.equal(q.sourceTime,Date.parse(t));assert.equal(q.bid,null);
 }
 const night=alpacaSnapshotQuotes(payload('2026-10-21T02:59:00Z'),['NVDA'],'boats',now).NVDA;assert.equal(night.session,'美股夜盘');assert.equal(night.delayed,false);
 assert.deepEqual(alpacaSnapshotQuotes(payload('2026-10-20T23:30:00Z'),['NVDA'],'boats',now),{});
});
test('missing credentials, unzoned/future times and unknown symbols cannot invent coverage',async()=>{
 let called=false;await assert.rejects(()=>loadAlpacaReference({},['NVDA'],async()=>{called=true;return Response.json({});}));assert.equal(called,false);
 assert.deepEqual(alpacaSnapshotQuotes(payload('2026-10-21T03:30:00Z'),['NVDA'],'boats',now),{});
 assert.deepEqual(alpacaSnapshotQuotes(payload('2026-10-20T15:00:00'),['NVDA'],'sip',now),{});
 assert.deepEqual(alpacaSnapshotQuotes(payload('invalidZ'),['NVDA'],'sip',now),{});
 assert.deepEqual(alpacaSnapshotQuotes(payload('2026-10-20T15:00:00Z'),['AAPL'],'sip',now),{});
 const q=alpacaSnapshotQuotes(payload('2026-10-21T02:45:00Z'),['NVDA'],'overnight',now).NVDA;assert.equal(q.delayed,true);
});
test('batch adapter merges both feeds and reports failed permissions without mixing legacy data',async()=>{
 const calls:string[]=[];
 const good=await loadAlpacaReference({key:'test-key',secret:'test-secret'},['NVDA'],async(input,init)=>{
  const u=new URL(String(input));calls.push(u.searchParams.get('feed')!);assert.equal((init?.headers as Record<string,string>)['APCA-API-KEY-ID'],'test-key');
  return Response.json(payload(u.searchParams.get('feed')==='boats'?'2026-10-21T02:59:00Z':'2026-10-20T23:59:00Z'));
 });
 assert.deepEqual(calls.sort(),['boats','sip']);assert.equal(good.aquotes.NVDA.price,222);assert.ok(good.aquotes.NVDA.source.includes('BOATS'));
 const denied=await loadAlpacaReference({key:'test-key',secret:'test-secret'},['NVDA'],async()=>new Response('denied',{status:403}));assert.deepEqual(denied.aquotes,{});assert.equal(denied.health.filter(h=>!h.ok).length,2);assert.ok(!JSON.stringify(denied).includes('test-secret'));
});
