import {test} from 'node:test';import assert from 'node:assert/strict';
import {xyzTradingFee,tradingFee,positionFeeAudit} from './trading-fees.mjs';
test('growth vs standard HIP-3 is contract-specific and respects deployer scale',()=>{
 assert.ok(Math.abs(xyzTradingFee({growthMode:'enabled',deployerFeeScale:'1.0'}).taker-.00009)<1e-12);
 assert.ok(Math.abs(xyzTradingFee({deployerFeeScale:'1.0'}).taker-.0009)<1e-12);
 assert.equal(xyzTradingFee({growthMode:'enabled',deployerFeeScale:'0'}).taker,.000045);
 assert.equal(xyzTradingFee({deployerFeeScale:'2'}).taker,.0018);
});
test('missing or malformed metadata cannot fabricate discounted fees',()=>{for(const s of [{},{growthMode:'enabled'},{deployerFeeScale:''},{deployerFeeScale:'NaN'},{growthMode:'unknown',deployerFeeScale:'1'},{growthMode:'enabled',deployerFeeScale:'2'}])assert.equal(xyzTradingFee(s),null);});
test('Binance absent fee uses explicit 5bps standard reference, never expired promotion; nondefault user estimate persists',()=>{const fee=tradingFee({venue:'Binance',fee:null});assert.equal(fee.rate,.0005);assert.equal(fee.estimated,true);assert.ok(fee.note.includes('TradFi'));assert.equal(tradingFee({venue:'Binance',fee:.0002}).rate,.0002);assert.equal(tradingFee({venue:'Binance',fee:null},0).rate,0);});
test('catalog zero fee remains zero and Gate public rate is not silently replaced by VIP schedule',()=>{assert.equal(tradingFee({venue:'Lighter',fee:0}).rate,0);assert.equal(tradingFee({venue:'Gate',fee:.00075}).rate,.00075);assert.ok(tradingFee({venue:'Gate',fee:.00075}).note.includes('VIP'));assert.equal(tradingFee({venue:'trade.xyz',fee:NaN}).estimated,true);});
const leg=(venue,rate)=>({venue,side:'LONG',notional:5000,feeRate:rate,qty:50,lastPrice:100,lastFX:1});
test('two 5000 U legs have four commission executions, not four times the total capital',()=>{const p={status:'OPEN',fees:9,legs:[leg('A',.0009),leg('B',.0009)]},a=positionFeeAudit(p);assert.equal(a.openFees,9);assert.equal(a.debitedFees,9);assert.equal(a.estimatedCloseFees,9);assert.equal(a.roundTripScenario,18);assert.equal(p.fees,9);});
test('MSTR standard HIP-3 vs ordinary growth round trip differs without blanket discounts',()=>{const standard=positionFeeAudit({status:'OPEN',fees:8.25,legs:[leg('Gate',.00075),leg('trade.xyz',.0009)]}),growth=positionFeeAudit({status:'OPEN',fees:4.2,legs:[leg('Gate',.00075),leg('trade.xyz',.00009)]});assert.equal(standard.roundTripScenario,16.5);assert.equal(growth.roundTripScenario,8.4);});
test('closed ledger preserves entry rate and cash charges; no retroactive repricing or pending close fee',()=>{const p={status:'CLOSED',fees:16.6,legs:[leg('Gate',.00075),leg('trade.xyz',.0009)]},before=JSON.stringify(p),a=positionFeeAudit(p);assert.equal(a.estimatedCloseFees,0);assert.equal(a.roundTripScenario,16.6);assert.ok(Math.abs(a.closeFees-8.35)<1e-12);assert.equal(JSON.stringify(p),before);});
