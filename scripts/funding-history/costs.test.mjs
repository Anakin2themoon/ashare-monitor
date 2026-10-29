import test from 'node:test';import assert from 'node:assert/strict';import {historyCosts} from './costs.mjs';
const now=Date.UTC(2026,9,29),settings={ttlSeconds:150,residualBps:10,exitBps:20,bufferBps:10};
const market=(venue,bid,ask,fee)=>({asset:'NVDA',venue,status:'trading',bids:[{price:bid}],asks:[{price:ask}],fee,quote:'USDT',mapping:'verified',sourceTime:now});
test('round-trip cost reconciles four fees and native ask/bid share quantities',()=>{
 const a=market('Gate',100,101,.001),b=market('Binance',200,202,.002),r=historyCosts(a,b,settings,now);
 assert.equal(r.legs[0].quantity,5000/101);assert.equal(r.legs[1].quantity,25);
 const longClose=5000/101*100,shortClose=25*202;
 const fees=5+longClose*.001+10+shortClose*.002,spread=5000-longClose+shortClose-5000;
 assert.equal(r.fees,fees);assert.equal(r.spread,spread);assert.equal(r.reserve,20);assert.equal(r.total,fees+spread+20);assert.equal(r.legs.length,2);
});
test('flat books and zero fees can produce a verified zero cost; missing/invalid inputs never do',()=>{
 const a=market('Gate',100,100,0),b=market('Binance',200,200,0),zero={...settings,residualBps:0,exitBps:0,bufferBps:0};
 assert.equal(historyCosts(a,b,zero,now).total,0);
 for(const change of [{fee:null},{fee:NaN},{sourceTime:now-150001},{sourceTime:now+3001},{sourceTime:now-5001},{status:'restricted'},{mapping:'pending'},{asset:'TSLA'},{bids:[{price:101}]}])assert.equal(historyCosts({...a,...change},b,settings,now),null);
 assert.equal(historyCosts(a,b,{...settings,ttlSeconds:30},now+30001),null);
 assert.equal(historyCosts(a,{...b,quote:'USDC'},settings,now).currencyAssumption,'USDC/USDT=1:1原币等值情景');
});
