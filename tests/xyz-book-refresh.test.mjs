import test from 'node:test';
import assert from 'node:assert/strict';
import {createHyperliquidReader} from '../scripts/hyperliquid-requests.mjs';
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
test('missing books are restored during WS disconnect without overwriting a newer frame',async()=>{
 const xyz={error:'websocket disconnected',specs:[{name:coin},{name:'xyz:CAMBRICON'},{name:'xyz:UNITREE'},{name:'xyz:NVDA',isDelisted:true}],quotes:{'xyz:UNITREE':book('xyz:UNITREE',60000)}};
 let calls=0;
 const run=createXyzBookRefresh({clock:()=>61000,read:async body=>{
  calls++;
  assert.equal(body.type,'l2Book');
  if(body.coin===coin)xyz.quotes[coin]=book(coin,60900);
  return book(body.coin,60500);
 }});
 await run(xyz);await run(xyz);assert.equal(calls,2);assert.equal(xyz.quotes[coin].time,60900);
 assert.equal(xyz.quotes['xyz:CAMBRICON'].time,60500);
});
test('a rate limit prevents repeat calls and no synthetic time is assigned',async()=>{
 let t=60500,calls=0;
 const xyz={specs:[{name:coin}],quotes:{}};
 const clock=()=>t;
 const {read}=createHyperliquidReader('books',{clock,directory:null,fetcher:async()=>{
  calls++;return new Response(null,{status:429,headers:{'Retry-After':'120'}});
 }});
 const run=createXyzBookRefresh({clock,read});
 await run(xyz);t+=60000;await run(xyz);assert.equal(calls,1);assert.deepEqual(xyz.quotes,{});
 t+=60000;await run(xyz);assert.equal(calls,2);
});
