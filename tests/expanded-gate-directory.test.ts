import test from 'node:test';import assert from 'node:assert/strict';
import {registeredGateSpec} from '../scripts/expanded-venues.mjs';
test('a newly listed Gate stock without a reviewed mapping cannot poison the entire uploaded snapshot',()=>{
 assert.equal(registeredGateSpec({name:'NVDA_USDT',contract_type:'stocks'}),true);
 assert.equal(registeredGateSpec({name:'DHR_USDT',contract_type:'stocks'}),false);
 assert.equal(registeredGateSpec({name:'NVDA_USDT',contract_type:'direct'}),false);
});
