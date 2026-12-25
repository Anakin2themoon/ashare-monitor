import test from 'node:test';
import assert from 'node:assert/strict';
import {xyzOrderLimits} from '../scripts/xyz-limits.mjs';

test('published leverage tiers become share limits on the contract size grid',()=>{
 const at=(maxLeverage,price=100)=>xyzOrderLimits({szDecimals:3,maxLeverage},price).maxShares;
 assert.deepEqual([25,20,19,10,5].map(l=>at(l)),[300_000,50_000,20_000,20_000,5_000]);
 assert.deepEqual(xyzOrderLimits({szDecimals:1},300),{maxShares:1666.6,limitMaxShares:16666.6});
});
test('unknown price or size grid leaves the limit unknown',()=>{
 for(const [spec,price] of [[{szDecimals:2},NaN],[{szDecimals:2},0],[{},100],[undefined,100]])
  assert.deepEqual(xyzOrderLimits(spec,price),{maxShares:null,limitMaxShares:null});
});
