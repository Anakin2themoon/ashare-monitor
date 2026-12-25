import test from 'node:test'
import assert from 'node:assert/strict'
import {simulatePair} from '../lib/dividend-pair.ts'

const leg={nav:100,dividend:1,premium:0,compensation:0,funding:-1}
const s={inverse:leg,bull:{...leg,dividend:0},intraday:1,gross:10000,cost:0,closes:[2,-1],hours:[3,24,17]}
const close=(x:number,y:number)=>assert.ok(Math.abs(x-y)<1e-8)
test('intraday hedge matches prior NAV exposure, then resets at both closes',()=>{
  const v=simulatePair(s,false)!
  close(v.entry.inverse,4850)
  close(v.entry.bull,5150)
  assert.ok(v.entry.equalDelta>0)
  assert.equal(v.steps.length,2)
  close(v.steps[0].trade,-600)
  close(v.steps[1].trade,282)
  close(v.bp[0],10000/96.82)
  close(simulatePair(s,true)!.steps[1].trade,232)
})
test('flat index, funding break-even and full compensation',()=>{
  const flat={...s,intraday:0,closes:[0],hours:[10,40]}
  const v=simulatePair(flat,false)!
  close(v.breakEven!,-1)
  close(v.net,0)
  close(simulatePair({...flat,inverse:{...leg,compensation:100}},false)!.net,-50)
  close(simulatePair({...flat,cost:1},false,0)!.net,-52)
})
test('reject incomplete intervals and impossible NAV',()=>{
  for(const patch of [{hours:[1]}, {closes:[0,34]}, {gross:NaN},{inverse:{...leg,dividend:100}}])
    assert.equal(simulatePair({...s,...patch},true),null)
})

import {livePair,decemberWindow,decemberEnded} from '../lib/dividend-pair.ts'
test('December reset schedule accounts for holiday and early close',()=>{
 const now=Date.parse('2026-12-21T01:00Z')
 assert.deepEqual(decemberWindow('SQQQ',now)?.hours,[20,24,17.5])
 assert.deepEqual(decemberWindow('SOXS',now)?.hours,[20,24,24,21,99,17.5])
 assert.equal(decemberWindow('SQQQ',Date.parse('2026-12-22T21:00Z')),null)
})
test('live bids, compensation, discrete funding and stale protection',()=>{
 const now=Date.now()
 const q={at:now,normal:true,rate:-2,interval:8,next:now+3600000,bid:101,index:100,size:80,
 forecast:{at:now,close:100,date:'2026-12-18',sample:[],median:50,record:null}}
 const m=livePair(q,q,now)
 assert.ok(m.legs)
 const v=simulatePair({...s,inverse:m.legs[0],bull:m.legs[1],intraday:0,closes:[0],hours:[1,7]},false)!
 close(v.entry.qa,5000/101)
 close(v.funding,-2*100/101)
 close(v.distribution,v.compensation)
 assert.ok(livePair(q,q,now+90000).error)
 assert.ok(livePair(q,{...q,normal:false},now).error)
 assert.ok(livePair(q,{...q,forecast:null},now).error)
})

test('a pair is marked ended from the ex-date opening auction',()=>{
 assert.equal(decemberEnded('SQQQ',Date.parse('2026-12-23T14:29Z')),false);
 assert.equal(decemberEnded('SQQQ',Date.parse('2026-12-23T14:30Z')),true);
 assert.equal(decemberEnded('SOXS',Date.parse('2026-12-25T04:00Z')),false);
 assert.equal(decemberEnded('SOXS',Date.parse('2026-12-29T14:30Z')),true);
});
