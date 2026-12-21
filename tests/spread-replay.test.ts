import test from 'node:test';
import assert from 'node:assert/strict';
import {parseReplayInput,reconcileReplay,replaySpread,REPLAY_CAPITAL} from '../lib/spread-replay';
import {spreadReplayExample} from '../lib/spread-replay-example';

test('marks signal separately from later fills and reconciles all four fees and both funding settlements',()=>{
 const input=parseReplayInput(spreadReplayExample());
 const result=replaySpread(input);
 assert.equal(result.state,'reconciled',JSON.stringify(result));
 assert.ok(result.estimatedStress!>0);
 assert.equal(result.fills.length,4);
 assert.ok(result.fills.every(fill=>fill.at>input.frames[0].at&&fill.sourceTime<=fill.at));
 assert.equal(new Set(result.fills.map(fill=>fill.shares)).size,1);
 assert.equal(result.postings.filter(p=>p.kind==='fee').length,4);
 assert.equal(result.postings.filter(p=>p.kind==='funding').length,2);
 assert.equal(result.postings.filter(p=>p.kind==='price').length,2);
 const x=result.reconciliation!;
 assert.ok(x.price<0&&x.funding>0&&x.fees>0);
 assert.ok(Math.abs(x.net-(x.funding+x.price-x.fees))<1e-8);
 assert.ok(Math.abs(x.ledgerEquity-REPLAY_CAPITAL-x.net)<1e-8);
 assert.deepEqual(replaySpread(input),result);
 const tampered=result.postings.map((p,i)=>i===0?{...p,amount:p.amount-1}:p);
 assert.ok(reconcileReplay(result.fills,tampered,input.settlements).issues.length>=1);
});

test('later profitable snapshots cannot retroactively create a signal, and missing FX disables entry',()=>{
 const input=spreadReplayExample(),first=input.frames[0];
 first.markets.forEach(m=>m.funding=0);
 const flat=replaySpread(input);
 assert.equal(flat.state,'no-signal');
 assert.deepEqual(flat.fills,[]);
 first.fx!.referenceOnly=true;
 assert.equal(replaySpread(input).state,'data');
});

test('future, stale, duplicate and nonmatching quotes cannot produce simulated fills',()=>{
 for(const change of ['future','stale','skew','unavailable'] as const){
  const input=spreadReplayExample(),frame=input.frames[1];
  const m=frame.markets[0];
  if(change==='future')m.sourceTime=frame.at+1;
  if(change==='stale')m.sourceTime=input.frames[0].at-1;
  if(change==='skew')m.sourceTime=frame.at-10_000;
  if(change==='unavailable')m.status='unavailable';
  assert.equal(replaySpread(input).state,'entry',change);
 }
 const input=spreadReplayExample();
 input.frames[1].at=input.frames[0].at;
 assert.throws(()=>parseReplayInput(input),/排序/);
});

test('missing or delayed exits leave exposure open, and unverified settlement blocks final equity',()=>{
 const input=spreadReplayExample();
 input.frames[2].markets[1].asks[0].shares=.1;
 const open=replaySpread(input);
 assert.equal(open.state,'exit');
 assert.equal(open.fills.length,2);
 assert.equal(open.reconciliation,undefined);
 const pending=spreadReplayExample();
 pending.settlements.pop();
 const result=replaySpread(pending);
 assert.equal(result.state,'settlement');
 assert.equal(result.fills.length,4);
 assert.equal(result.pending.length,1);
 assert.equal(result.reconciliation,undefined);
 const future=spreadReplayExample();
 future.settlements[0].observedAt=future.asOf+1;
 assert.throws(()=>parseReplayInput(future),/结算证据/);
 const special=spreadReplayExample();
 special.settlements[0].kind='special';
 assert.equal(replaySpread(special).state,'settlement');
});

test('duplicate settlement evidence is rejected before the ledger is generated',()=>{
 const input=spreadReplayExample();
 input.settlements.push(input.settlements[0]);
 assert.throws(()=>parseReplayInput(input),/重复/);
});
