import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeUsSnapshots } from '../lib/snapshot-parts.ts';
import type { Snapshot } from '../lib/market-types.ts';
const assets=Array.from({length:20},(_,i)=>({id:String(i)}));
const part=(id:string,at:number)=>({region:'US',assets,at,aquotes:{},markets:[{id,sourceTime:at-1000}],health:[],fx:null}) as unknown as Snapshot;
test('US segmented snapshots merge without changing quote timestamps',()=>{
 const a=part('a',1000),b=part('b',2000),c=part('c',3000);a.aquotes={NVDA:{price:221,sourceTime:99}} as any;
 const s=mergeUsSnapshots([a,b,c]);assert.equal(s.at,3000);assert.equal(s.markets.length,3);assert.equal(s.markets[0].sourceTime,0);assert.equal(s.aquotes.NVDA.sourceTime,99);
});
test('incomplete, mismatched and duplicate US segments are rejected',()=>{
 assert.throws(()=>mergeUsSnapshots([part('a',1)]));
 assert.throws(()=>mergeUsSnapshots([part('a',1),part('a',1),part('c',1)]));
 const bad=part('b',1);bad.assets=[...bad.assets].reverse();assert.throws(()=>mergeUsSnapshots([part('a',1),bad,part('c',1)]));
});
