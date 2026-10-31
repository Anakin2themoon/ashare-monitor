import test from 'node:test';import assert from 'node:assert/strict';
import {registeredGateSpec,compactGate} from '../scripts/expanded-venues.mjs';
test('native price tick and maker fee survive collector compaction rather than disappearing before sizing',()=>{const row=compactGate({name:'NVDA_USDT',order_price_round:'.01',maker_fee_rate:0,unused:'secret-free'});assert.equal(row.order_price_round,'.01');assert.equal(row.maker_fee_rate,0);assert.equal(row.unused,undefined);});
test('a newly listed Gate stock without a reviewed mapping cannot poison the entire uploaded snapshot',()=>{
 assert.equal(registeredGateSpec({name:'NVDA_USDT',contract_type:'stocks'}),true);
 assert.equal(registeredGateSpec({name:'DHR_USDT',contract_type:'stocks'}),false);
 assert.equal(registeredGateSpec({name:'NVDA_USDT',contract_type:'direct'}),false);
});
