import test from 'node:test';import assert from 'node:assert/strict';
import {readyHistoryBatches} from './ready-batches.mjs';
test('a partial hourly refresh cannot replace an asset with mixed-window histories',()=>{
 const instruments=[{asset:'NVDA',venue:'Gate'},{asset:'NVDA',venue:'Binance'},{asset:'TSLA',venue:'Gate'}];
 const old={start:100,end:200},next={start:101,end:201};
 const byKey={'NVDA--Gate':{...next,asset:'NVDA',venue:'Gate'},'NVDA--Binance':{...old,asset:'NVDA',venue:'Binance'},'TSLA--Gate':{...old,asset:'TSLA',venue:'Gate'}};
 const waiting=readyHistoryBatches(instruments,byKey);assert.deepEqual(waiting.pending,['NVDA']);assert.equal(waiting.ready[0].asset,'TSLA');
 byKey['NVDA--Binance']={...next,asset:'NVDA',venue:'Binance'};const ready=readyHistoryBatches(instruments,byKey);assert.equal(ready.ready.length,2);assert.equal(ready.pending.length,0);assert.deepEqual(ready.ready[0].expectedVenues,['Gate','Binance']);
 delete byKey['NVDA--Gate'];assert.ok(readyHistoryBatches(instruments,byKey).pending.includes('NVDA'));
});
