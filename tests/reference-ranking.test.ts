import test from 'node:test';
import assert from 'node:assert/strict';
import {compareDeviation,confirmQuotes} from '../lib/reference-ranking';

test('one stock can have different best venues for premium and discount',()=>{
 const quotes=[-12,4,9];
 assert.equal([...quotes].sort((a,b)=>compareDeviation(a,b,'premium'))[0],9);
 assert.equal([...quotes].sort((a,b)=>compareDeviation(a,b,'discount'))[0],-12);
 assert.equal([...quotes].sort((a,b)=>compareDeviation(a,b,'absolute'))[0],-12);
});
test('confirmation requires both source clocks to advance, rollback restarts',()=>{
 let c=confirmQuotes(undefined,1,1);
 c=confirmQuotes(c,2,1);assert.equal(c.count,1);
 c=confirmQuotes(c,2,3);assert.equal(c.count,2);
 c=confirmQuotes(c,2,3);assert.equal(c.count,2);
 c=confirmQuotes(c,4,4);assert.equal(c.count,3);
 assert.equal(confirmQuotes(c,1,5).count,1);
});
