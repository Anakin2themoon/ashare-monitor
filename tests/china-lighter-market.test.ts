import test from 'node:test';import assert from 'node:assert/strict';
import {chinaLighterMarket} from '../lib/china-lighter-market.ts';
test('Chinese Lighter quotes use ticker source time and percent funding units without promoting unverified CXMT',()=>{
 const now=Date.now(),spec={symbol:'UNITREE',market_id:220,market_type:'perp',status:'active',multiplier:1,supported_size_decimals:3,is_taker_fee_enabled:false},q={ticker:{b:{price:80,size:20},a:{price:81,size:21}},bookTime:now-1000,statsTime:now,stats:{current_funding_rate:'-0.25',funding_rate:'0',funding_timestamp:now,index_price:80.5}},data={catalogAt:now,details:[spec,{...spec,symbol:'CXMT',market_id:217}],quotes:{220:q,217:q}};
 const m=chinaLighterMarket(data,'UNITREE',now);assert.equal(m.mapping,'verified');assert.equal(m.sourceTime,now-1000);assert.equal(m.funding,-0.0025);assert.equal(m.fundingLast,0);assert.equal(m.fundingBase,'index');assert.equal(m.fee,0);assert.equal(m.quantityStep,0.001);assert.equal(m.bids[0].shares,20);
 assert.equal(chinaLighterMarket(data,'CXMT',now).mapping,'pending');
 assert.equal(chinaLighterMarket({...data,catalogAt:now-180001},'UNITREE',now).bids.length,0);assert.equal(chinaLighterMarket({...data,error:'WS offline'},'UNITREE',now).status,'restricted');
 spec.multiplier=100;assert.equal(chinaLighterMarket(data,'UNITREE',now).mapping,'pending');
});
