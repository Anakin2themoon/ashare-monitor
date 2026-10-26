import test from 'node:test';import assert from 'node:assert/strict';
import {hkCashReference,hkdConversion,validHkdFx} from '../lib/hk-reference.ts';
import {referenceInUsdt} from '../lib/equity-reference.ts';
import {longbridgeQuotes} from '../lib/longbridge-reference.ts';
import {SECURITIES,US_SECURITIES} from '../lib/registry.ts';
import {DEFAULT_SETTINGS,type Snapshot} from '../lib/market-types.ts';
const fixture=()=>{const now=Date.now();return {collectedAt:now,rows:[{symbol:'3308.HK',last_done:'780',timestamp:new Date(now-5000).toISOString()}],hkdFx:{usdPerHkd:1/7.8,hkdObservedAt:now,usdPerUsdtBid:.999,usdPerUsdtAsk:1.001,usdtObservedAt:now,usdtTradeTime:now-1000}};};
test('HKD cash reference uses two independent rates, never A-share FX or the US valuation setting',()=>{
 const p=fixture(),hk=hkCashReference(p),a=SECURITIES.find(a=>a.id==='ZHONGJI')!,s={at:p.collectedAt,aquotes:{ZHONGJI:hk.quote},hkdFx:hk.fx} as unknown as Snapshot;
 assert.ok(Math.abs(referenceInUsdt(s,a,DEFAULT_SETTINGS)!-100)<1e-10);
 assert.ok(Math.abs(referenceInUsdt(s,a,{...DEFAULT_SETTINGS,fx:9,usdPerUsdt:2})!-100)<1e-10);
 const c=hkdConversion(p.hkdFx)!;assert.ok(c.usdtPerHkdLow<c.usdtPerHkd&&c.usdtPerHkd<c.usdtPerHkdHigh);assert.ok(Math.abs(c.hkdPerUsdt-7.8)<1e-10);
 const depeg={...s,hkdFx:{...p.hkdFx,usdPerUsdtBid:.5,usdPerUsdtAsk:.5}};assert.ok(Math.abs(referenceInUsdt(depeg,a,DEFAULT_SETTINGS)!-200)<1e-10);
 assert.equal(referenceInUsdt({...s,hkdFx:null},a,DEFAULT_SETTINGS),null);
 assert.equal(referenceInUsdt({...s,aquotes:{ZHONGJI:{...hk.quote!,currency:'CNY'}}},a,DEFAULT_SETTINGS),null);
});
test('HK quotes preserve close timestamp, block old FX and collector offline, and reject incorrect symbols',()=>{
 const p=fixture(),now=p.collectedAt;assert.equal(hkCashReference(p,now).quote?.sourceTime,now-5000);
 assert.equal(hkCashReference({...p,collectedAt:now-90001},now).fx,null);
 assert.equal(hkdConversion({...p.hkdFx,hkdObservedAt:now-150001},now),null);assert.equal(hkdConversion({...p.hkdFx,usdtObservedAt:now-150001},now),null);
 assert.equal(validHkdFx({...p.hkdFx,usdPerUsdtBid:2},now),false);
 assert.equal(hkCashReference({...p,rows:[{...p.rows[0],symbol:'300308.SZ'}]},now).quote,null);
 assert.equal(hkCashReference({...p,rows:[{...p.rows[0],timestamp:new Date(now+61000).toISOString()}]},now).quote,null);
});
test('adding the HK row does not discard the existing full US quote payload',()=>{
 const timestamp='2026-10-23T14:00:00Z',now=Date.parse(timestamp),rows=US_SECURITIES.map(a=>({symbol:a.code,last_done:'100',timestamp}));
 rows.push({symbol:'3308.HK',last_done:'780',timestamp});
 assert.equal(Object.keys(longbridgeQuotes(rows,US_SECURITIES.map(a=>a.id),now)).length,228);
});
