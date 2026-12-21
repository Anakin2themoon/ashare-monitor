import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewedMembers,reviewedPrices} from '../scripts/weekly-actions.mjs';

test('research membership corrections start on the effective session without mutating earlier snapshots',()=>{
 const shared=new Set(['EA','WBD','MSFT']);
 const members=d=>[...reviewedMembers('2026-'+d,shared)].sort();
 assert.deepEqual(members('07-06'),['EA','MSFT','WBD']);
 assert.deepEqual(members('07-07'),['EA','MSFT','SPCX','WBD']);
 assert.deepEqual(members('08-04'),members('07-07'));
 assert.deepEqual(members('08-05'),['MSFT','SPCX','WBD']);
 assert.deepEqual(members('10-08'),members('08-05'));
 assert.deepEqual(members('10-09'),['MRNA','MSFT','SPCX']);
 assert.deepEqual(members('11-30'),members('10-09'));
 assert.deepEqual([...shared],['EA','WBD','MSFT']);
});

test('cash mergers are recognized once with no future prices or synthetic quotes',()=>{
 const dates=['2026-08-04','2026-08-05','2026-10-05','2026-10-06','2026-10-07'];
 const prices=new Map([['EA',[209.7,null,null,null,null]],['WBD',[28,29,30.95,null,null]]]);
 const {cashExits}=reviewedPrices({dates,prices});
 assert.equal(cashExits.size,2);
 assert.equal(cashExits.get(1).get('EA'),210);
 assert.equal(cashExits.get(3).get('WBD'),31.01666668);
 assert.equal(prices.get('EA')[1],null);
 assert.equal(reviewedPrices({dates:dates.slice(0,1),prices}).cashExits.size,0);
 prices.get('EA')[0]=195;
 assert.throws(()=>reviewedPrices({dates,prices}),/merger price basis/);
});

test('verified split closes fill gaps only on known dates and on the same price basis',()=>{
 const dates=['2026-11-19','2026-11-20','2026-11-23','2026-12-01'];
 for(const row of [[755.16/8,null,87.711,null],Float64Array.from([755.16/8,NaN,87.711,NaN])]){
  const prices=new Map([['SNDK',row]]);
  reviewedPrices({dates,prices});
  assert.equal(row[1],79.24);assert.equal(row[2],87.711);assert.ok(!row[3]);
  row[0]=755.16;row[1]=0;
  assert.throws(()=>reviewedPrices({dates,prices}),/price basis/);
 }
});
