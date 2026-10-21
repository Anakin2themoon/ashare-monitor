import test from 'node:test';
import assert from 'node:assert/strict';
import {alpacaDeployConfig,redactSecrets,assertAlpacaCoverage} from '../scripts/alpaca-setup-plan.mjs';
test('activation preserves domain, durable objects and other vars without storing secrets',()=>{
 const original={name:'ashare-monitor',routes:[{pattern:'ashare.date',custom_domain:true}],durable_objects:{bindings:[{name:'MARKET_GOVERNOR'}]},migrations:[{tag:'v1'}],vars:{OTHER:'keep'}};
 const next=alpacaDeployConfig(original);assert.deepEqual(next.durable_objects,original.durable_objects);assert.deepEqual(next.migrations,original.migrations);assert.equal(next.vars.OTHER,'keep');assert.equal(next.vars.US_CASH_PROVIDER,'alpaca');assert.ok(!Object.hasOwn(next.vars,'ALPACA_API_SECRET'));assert.ok(!Object.hasOwn(original.vars,'US_CASH_PROVIDER'));
 assert.throws(()=>alpacaDeployConfig({...original,name:'another-worker'}));assert.throws(()=>alpacaDeployConfig({...original,vars:{ALPACA_API_SECRET:'must-not-persist'}}));
});
test('partial and delayed coverage cannot trigger deployment and credentials are redacted',()=>{
 assert.throws(()=>assertAlpacaCoverage({health:[],aquotes:{}},['NVDA']));
 assert.throws(()=>assertAlpacaCoverage({health:[{ok:true},{ok:true}],aquotes:{NVDA:{source:'Alpaca OVERNIGHT',delayed:true}}},['NVDA']));
 assert.equal(redactSecrets('key=abc secret=xyz',['abc','xyz']),'key=[REDACTED] secret=[REDACTED]');
});
