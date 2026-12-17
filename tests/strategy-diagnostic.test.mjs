import test from 'node:test';
import assert from 'node:assert/strict';
import {cscv,rolling} from '../scripts/strategy-diagnostic.mjs';
const a=[.01,.04,.02,.03],b=a.map(v=>-v);
test('CSCV ranks outside the selected half, including complementary assignments',()=>{
 const x=cscv({a:[...a,...b],b:[...b,...a]},2);
 assert.equal(x.splits,2);assert.equal(x.pbo,1);
 assert.equal(cscv({a:[...a,...a],b:[...b,...b]},2).pbo,0);
 assert.equal(cscv({a:[...a,...a],b:[...a,...a]},4).splits,6);
});
test('missing returns, zero volatility and misaligned blocks fail closed',()=>{
 for(const x of [{a,b:b.slice(1)},{a,b:[null,...b.slice(1)]},{a,b:a.map(()=>0)}])assert.throws(()=>cscv(x,2));
 assert.throws(()=>cscv({a,b},3));
});
test('changing test data cannot change the walk-forward winner',()=>{
 const v=Array.from({length:84},(_,i)=>a[i%4]),m=v.map((_,i)=>i);
 const x={momentum:v,weak:v.map(n=>-n)};
 const before=rolling(x,m);x.weak.fill(.1,60,72);
 const after=rolling(x,m);
 assert.equal(before.folds[0].winner,'momentum');
 assert.equal(after.folds[0].winner,before.folds[0].winner);
 assert.equal(after.folds[0].trainEnd,59);assert.equal(after.folds[1].from,72);
});
