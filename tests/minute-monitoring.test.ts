import test from 'node:test';import assert from 'node:assert/strict';
import {DATA_POLICY,nextSampleDelay,sampleDue} from '../scripts/data-policy.mjs';
import {requestPolicy} from '../scripts/market-request-governor.mjs';
import {DEFAULT_SETTINGS,normalizeSettings,type Snapshot,type Market} from '../lib/market-types.ts';
import {validUsdFx,collectedUsdFx} from '../lib/usdt-usd-reference.ts';
import {collectorHealth} from '../lib/data-health.ts';
import {calculatePairs,marketMid} from '../lib/spread-engine.ts';
import {PAPER_CONFIG} from '../lib/paper-strategy.ts';
const now=1000000;
test('minute cadence has transport margins and migrates only the old default observation TTL',()=>{
 assert.equal(DATA_POLICY.collectorMs,60000);assert.equal(DATA_POLICY.browserMs,60000);assert.equal(DATA_POLICY.fxMs,60000);
 assert.equal(nextSampleDelay(60000,121000),59000);
 assert.equal(sampleDue(60050,60000,120001),true);
 assert.equal(sampleDue(120001,60000,120050),false);
 assert.equal(DEFAULT_SETTINGS.ttlSeconds,150);
 assert.equal(normalizeSettings({ttlSeconds:30}).ttlSeconds,150);
 assert.equal(normalizeSettings({ttlSeconds:45}).ttlSeconds,45);
 assert.equal(normalizeSettings({ttlSeconds:30,dataPolicyVersion:3}).ttlSeconds,30);
 assert.equal(PAPER_CONFIG.quoteTtl,30000);assert.equal(PAPER_CONFIG.pollMs,10000);
});
test('a 65-second upload is online; 90 seconds plus one millisecond is offline',()=>{
 const cash={collectedAt:now-65000};assert.equal(collectorHealth(null,null,cash,now).collectors.find(c=>c.source==='长桥')?.online,true);
 assert.equal(collectorHealth(null,null,{collectedAt:now-90001},now).collectors.find(c=>c.source==='长桥')?.online,false);
});
test('minute FX estimates retain source time, accept 100-second samples and stop at 150 seconds',()=>{
 const fx={bid:.998,ask:1,source:'Kraken' as const,observedAt:now-100000,tradeTime:null};assert.equal(validUsdFx(fx,now),true);
 assert.equal(validUsdFx({...fx,observedAt:now-150001},now),false);
 const payload={collectedAt:now-65000,hkdFx:{usdPerUsdtBid:fx.bid,usdPerUsdtAsk:fx.ask,usdtObservedAt:fx.observedAt,usdtTradeTime:null,usdtSource:'Kraken'}};
 assert.equal(collectedUsdFx(payload,now)?.observedAt,fx.observedAt);
 assert.equal(collectedUsdFx({...payload,collectedAt:now-90001},now),null);
});
test('minute monitoring does not waive the five-second cross-venue synchronization check',()=>{
 const m=(id:string,time:number):Market=>({id,asset:'X',venue:id==='a'?'Gate':'Binance',symbol:id,quote:'USDT',bids:[{price:99,shares:100}],asks:[{price:100,shares:100}],sourceTime:time,receivedAt:now,status:'trading',mapping:'verified',fee:0,funding:0,fundingHours:8,mark:100,index:100,evidence:'test',quantityStep:1});
 const s={assets:[{id:'X'}],markets:[m('a',now-65000),m('b',now-59000)],fx:null} as unknown as Snapshot;
 const rows=calculatePairs(s,DEFAULT_SETTINGS,now);assert.ok(rows.every(p=>p.reasons.includes('两所报价相差超过5秒')));
 assert.ok(rows.every(p=>!p.reasons.includes('盘口过期或缺少源时间')));
 const usdc={...m('c',now),quote:'USDC' as const};s.fx={bid:1,ask:1.001,sourceTime:now-100000,receivedAt:now,source:'test'};
 assert.ok(marketMid(usdc,s,now)!>99);s.fx.sourceTime=now-150001;assert.equal(marketMid(usdc,s,now),null);
});
test('visitor refreshes reuse one-minute Gate FX and MEXC prices without changing static catalog retention',()=>{
 assert.equal(requestPolicy('gate','https://api.gateio.ws/api/v4/spot/order_book?currency_pair=USDC_USDT',now).ttl,60000);
 assert.equal(requestPolicy('mexc','https://contract.mexc.com/api/v1/contract/depth/CXMTSTOCK_USDT',now).ttl,60000);
 assert.equal(requestPolicy('mexc','https://contract.mexc.com/api/v1/contract/detail',now).ttl,300000);
});
