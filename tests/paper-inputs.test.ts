import test from 'node:test';import assert from 'node:assert/strict';
import {paperFrame} from '../lib/paper-inputs.ts';
const now=Date.parse('2026-10-22T12:00:00Z');
function fixture(){return {collectedAt:now,metaAt:now,info:{symbols:['CXMT','NVDA'].map(a=>({symbol:a+'USDT',baseAsset:a,quoteAsset:'USDT',underlyingType:a==='CXMT'?'CN_EQUITY':'EQUITY',contractType:'TRADIFI_PERPETUAL',status:'TRADING',filters:[{filterType:'PRICE_FILTER',tickSize:'.01'},{filterType:'LOT_SIZE',stepSize:'.01',minQty:'.01'},{filterType:'MARKET_LOT_SIZE',maxQty:'1000'},{filterType:'MIN_NOTIONAL',notional:'5'}]}))},book:['CXMT','NVDA'].map(a=>({symbol:a+'USDT',time:now,bidPrice:'102',askPrice:'102.1',bidQty:'100',askQty:'100'})),premium:[{symbol:'NVDAUSDT',time:now,markPrice:'102',nextFundingTime:now+3600000}],funding:[],depth:{E:now,bids:[['1','1']],asks:[['2','1']]},usdIndex:{symbol:'USDTUSD',time:now,index:'.99'},scheduleAt:now,schedule:{marketSchedules:{EQUITY:{sessions:[{startTime:now-3600000,endTime:now+3600000,type:'PRE_MARKET'}]}}},historyAt:now,fundingHistory:[{symbol:'NVDAUSDT',fundingTime:now-1000,fundingRate:'0',markPrice:'100'},{symbol:'NVDAUSDT',fundingTime:now-2000,fundingRate:null,markPrice:'100'},{symbol:'NVDAUSDT',fundingTime:now-3000,fundingRate:'',markPrice:'100'}]};}
test('paper input adapter preserves cash session/time, USD conversion, native rules and zero funding without inventing missing rates',()=>{
 const cash={collectedAt:now,rows:[{symbol:'NVDA.US',pre_market_quote:{last_done:'100',timestamp:new Date(now).toISOString()}}]};
 const f=paperFrame(fixture(),cash,now),q=f.quotes.find(q=>q.asset==='NVDA')!;
 assert.equal(q.us,true);assert.equal(q.cash,100);assert.equal(q.cashAt,now);assert.equal(q.cashSession,'美股盘前');assert.equal(q.tick,.01);assert.equal(q.maxQty,1000);assert.equal(f.fx?.usdPerU,.99);
 assert.equal(f.funding.length,1);assert.equal(f.funding[0].fundingRate,0);assert.equal(f.quotes.length,20);assert.equal(f.quotes.some(q=>q.asset==='ZHONGJI'),false);
});
test('identity mismatch rejects entire paper feed and missing cash is never substituted by Binance index',()=>{
 const bad=fixture();bad.info.symbols[1].underlyingType='HK_EQUITY';const f=paperFrame(bad,{rows:[],collectedAt:now},now);assert.ok(f.error);assert.equal(f.binanceAt,0);assert.equal(f.quotes.find(q=>q.asset==='NVDA')!.cash,0);assert.ok(f.quotes.every(q=>!q.us));
});
