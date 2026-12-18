import test from 'node:test';
import assert from 'node:assert/strict';
import {createXyzBookRefresh,acceptXyzBook} from '../scripts/xyz-book-refresh.mjs';

const book=(coin,time)=>({coin,time,levels:[[{px:'99',sz:'10'}],[{px:'101',sz:'11'}]]});
const coin='xyz:CXMT';
test('book selection preserves source timestamps despite late packets, future data and crossed books',()=>{
 const quotes={};
 assert.equal(acceptXyzBook(quotes,coin,book(coin,100),101),true);
 for(const bad of [book(coin,99),book(coin,103),book('xyz:OTHER',101),{...book(coin,101),levels:book(coin,101).levels.reverse()}]){
  assert.equal(acceptXyzBook(quotes,coin,bad,102),false);
 }
 assert.equal(quotes[coin].time,100);
});
test('only stale dual listings are refreshed once per minute and REST cannot overwrite a new stream frame',async()=>{
 const xyz={specs:[{name:coin},{name:'xyz:CAMBRICON'},{name:'xyz:UNITREE'},{name:'xyz:NVDA',isDelisted:true}],quotes:{'xyz:UNITREE':book('xyz:UNITREE',60000)}};
 let calls=0;
 const run=createXyzBookRefresh({clock:()=>61000,fetcher:async (url,options)=>{
  calls++;assert.deepEqual(JSON.parse(options.body),{type:'l2Book',coin});
  xyz.quotes[coin]=book(coin,60900);
  return Response.json(book(coin,60500));
 }});
 await run(xyz);await run(xyz);assert.equal(calls,1);assert.equal(xyz.quotes[coin].time,60900);
});
test('a rate limit prevents repeat calls and no synthetic time is assigned',async()=>{
 let t=60500,calls=0;
 const xyz={specs:[{name:coin}],quotes:{}};
 const run=createXyzBookRefresh({clock:()=>t,fetcher:async()=>{calls++;return new Response(null,{status:429,headers:{'Retry-After':'120'}});}});
 await run(xyz);t+=60000;await run(xyz);assert.equal(calls,1);assert.deepEqual(xyz.quotes,{});
 t+=60000;await run(xyz);assert.equal(calls,2);
});
