import test from 'node:test';import assert from 'node:assert/strict';
import {zhongjiMarket} from '../lib/zhongji-market.ts';
import {SECURITIES} from '../lib/registry.ts';
import {calculatePairs} from '../lib/spread-engine.ts';
import {DEFAULT_SETTINGS} from '../lib/market-types.ts';
test('ZHONGJI retains its own book, funding and source time, and A/H comparison cannot become same-stock arbitrage',()=>{
 const now=Date.now(),source=now-1000;
 const m=zhongjiMarket({info:{symbols:[{symbol:'ZHONGJIUSDT',status:'TRADING',underlyingType:'HK_EQUITY',filters:[{filterType:'LOT_SIZE',stepSize:'.01',minQty:'.01'}]}]},
 book:[{symbol:'CXMTUSDT',time:now,bidPrice:1,askPrice:2,bidQty:1,askQty:1},{symbol:'ZHONGJIUSDT',time:source,bidPrice:140,askPrice:141,bidQty:100,askQty:100}],
 premium:[{symbol:'ZHONGJIUSDT',time:source,markPrice:140.5,indexPrice:140,lastFundingRate:'0',nextFundingTime:now+3600000}],funding:[{symbol:'ZHONGJIUSDT',fundingIntervalHours:8}]},now);
 assert.equal(m.bids[0].price,140);assert.equal(m.sourceTime,source);assert.equal(m.funding,0);assert.equal(m.fundingHours,8);assert.equal(m.status,'trading');assert.equal(m.mapping,'pending');
 const a=SECURITIES.find(a=>a.id==='ZHONGJI')!;assert.equal(a.code,'300308.SZ');assert.ok(a.notes?.includes('3308.HK'));
 const pairs=calculatePairs({region:'CN',assets:[a],aquotes:{},markets:[m,{...m,id:'Gate:other',venue:'Gate',mapping:'verified'}],at:now,health:[],fx:null,mode:'live',pollingSeconds:15},DEFAULT_SETTINGS,now);
 assert.ok(pairs.every(p=>p.reasons.some(r=>r.includes('证券/迁移规则待核'))));
 const missing=zhongjiMarket({info:{symbols:[]}},now);assert.equal(missing.status,'unlisted');assert.equal(missing.bids.length,0);assert.equal(missing.funding,null);
});
