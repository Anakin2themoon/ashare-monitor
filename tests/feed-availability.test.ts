import test from 'node:test';
import assert from 'node:assert/strict';
import {feedAvailability} from '../lib/feed-availability.ts';
import type {Snapshot} from '../lib/market-types.ts';
const snapshot=(health:{source:string;ok:boolean}[])=>({health}) as Snapshot;
test('successful MEXC or FX requests cannot hide a complete live collector outage',()=>{
 const s=snapshot([{source:'Gate',ok:false},{source:'Binance',ok:false},{source:'Bitget',ok:false},{source:'trade.xyz',ok:false},{source:'Lighter',ok:false},{source:'MEXC',ok:true},{source:'USDC/USDT',ok:true}]);
 assert.equal(feedAvailability(s)?.all,true);assert.equal(feedAvailability(s)?.names.length,5);assert.match(feedAvailability(s)!.detail,/旧盘口已停用/);
});
test('partial funding feed loss stays visible without discarding healthy sources',()=>{
 const r=feedAvailability(snapshot([{source:'美股CEX · Binance',ok:true},{source:'A股/港股 · Gate',ok:false},{source:'美股CEX · Gate',ok:false}]));
 assert.equal(r?.all,false);assert.deepEqual(r?.names,['Gate']);
});
test('a fresh upload with closed-market last trades does not declare a collector outage',()=>{
 assert.equal(feedAvailability(snapshot([{source:'Binance',ok:true},{source:'长桥全时段正股',ok:true}])),null);
 assert.equal(feedAvailability(snapshot([{source:'长桥全时段正股',ok:false}])),null);
 assert.equal(feedAvailability(null),null);
});
