import test from 'node:test';
import assert from 'node:assert/strict';
import {waitForSourceTime} from '../scripts/source-time.mjs';
import {validateCrypto} from '../lib/crypto-funding.mjs';

test('short clock lead waits until the two-source observation is in the past without changing source timestamps',async()=>{
 let now=1_000_000;
 const times=[now+412,now+58], tradeAt=now;
 const book={at:times[0],bids:[[10,100]],asks:[[11,100]]};
 const other={...book,at:times[1]};
 const row={coin:'BTC',bVol:1e7,hVol:1e7,bAt:tradeAt,hAt:tradeAt,bVolAt:tradeAt,bMark:10,hOracle:10,
  hours:8,next:tradeAt+3600000,bRate:.001,hRate:.001,step:.01,min:.01,max:100,notional:10,b:book,h:other,history:[]};
 assert.equal(validateCrypto({at:now,shared:1,rows:[row]},now),false);
 await waitForSourceTime(times,{clock:()=>now,sleep:async ms=>{now+=ms;}});
 assert.equal(now,tradeAt+413);
 assert.equal(row.b.at,tradeAt+412);
 assert.equal(row.h.at,tradeAt+58);
 assert.equal(validateCrypto({at:now,shared:1,rows:[row]},now),true);
});

test('invalid and distant timestamps are rejected without sleeping',async()=>{
 const now=1_000_000;
 const options={clock:()=>now,sleep:async()=>assert.fail('too far ahead')};
 await waitForSourceTime([now-1,now],options);
 await assert.rejects(waitForSourceTime([now+1001,now],options),/超前/);
 for(const at of [0,undefined,NaN,Infinity,now+.5])await assert.rejects(waitForSourceTime([at,now],options),/有效/);
});

test('a clock still behind after waiting does not accept the observation',async()=>{
 const now=1_000_000;
 await assert.rejects(waitForSourceTime([now+412],{clock:()=>now,sleep:async()=>{}}),/仍晚于/);
});
