import test from 'node:test';import assert from 'node:assert/strict';
import {fetchUsdtUsd,usdtUsdQuote} from '../lib/usdt-usd-reference.ts';
test('USDT/USD parser preserves depegged prices, requires correct Kraken pair and never invents a source trade time',()=>{
 const q=usdtUsdQuote({error:[],result:{USDTZUSD:{a:['.981'],b:['.979']}}},'Kraken',1234)!;assert.equal(q.bid,.979);assert.equal(q.ask,.981);assert.equal(q.tradeTime,null);assert.equal(q.observedAt,1234);
 assert.equal(usdtUsdQuote({error:[],result:{XXBTZUSD:{a:['1'],b:['1']}}},'Kraken'),null);
 assert.equal(usdtUsdQuote({bid:'1.01',ask:'1',time:new Date().toISOString()},'Coinbase'),null);
});
test('a primary network failure falls back to a real secondary quote; total outage is explicit',async()=>{
 const now=new Date().toISOString(),urls:string[]=[];const q=await fetchUsdtUsd(async u=>{urls.push(String(u));if(String(u).includes('kraken'))throw Error('ECONNRESET');return Response.json({bid:'.998',ask:'1.0',time:now});});assert.equal(q.source,'Coinbase');assert.equal(q.bid,.998);assert.equal(urls.length,2);
 await assert.rejects(fetchUsdtUsd(async()=>Response.json({error:'unavailable'},{status:503})),/unavailable/);
});
