import test from 'node:test';import assert from 'node:assert/strict';
import {unitreeBinanceMarket} from '../lib/unitree-market.ts';
import {SECURITIES,US_SECURITIES} from '../lib/registry.ts';
import {BINANCE_SYMBOLS,binanceUnderlyingType} from '../scripts/binance-symbols.mjs';
test('UNITREE uses its own A-share contract identity and quote, with live native funding cadence',()=>{
 const now=Date.now(),symbol='UNITREEUSDT',data={info:{symbols:[{symbol,baseAsset:'UNITREE',quoteAsset:'USDT',contractType:'TRADIFI_PERPETUAL',underlyingType:'CN_EQUITY',status:'TRADING',filters:[]}]},book:[{symbol:'ZHONGJIUSDT',time:now,bidPrice:500,askPrice:501,bidQty:20,askQty:20},{symbol,time:now-1000,bidPrice:40,askPrice:41,bidQty:30,askQty:30}],premium:[{symbol,time:now,lastFundingRate:'0',markPrice:40.5,indexPrice:40,nextFundingTime:now+3600000}],funding:[{symbol,fundingIntervalHours:4}]};
 const m=unitreeBinanceMarket(data,now);assert.equal(m.mapping,'verified');assert.equal(m.bids[0].price,40);assert.equal(m.sourceTime,now-1000);assert.equal(m.funding,0);assert.equal(m.fundingHours,4);assert.equal(m.status,'trading');
 data.info.symbols[0].underlyingType='HK_EQUITY';assert.equal(unitreeBinanceMarket(data,now).mapping,'pending');assert.equal(unitreeBinanceMarket(data,now).status,'restricted');
 assert.equal(unitreeBinanceMarket({info:{symbols:[]}},now).status,'unlisted');
 assert.equal(SECURITIES.find(s=>s.id==='UNITREE')?.code,'688836.SH');assert.ok(!US_SECURITIES.some(s=>['ZHONGJI','UNITREE'].includes(s.id)));
 assert.ok(BINANCE_SYMBOLS.includes(symbol));assert.equal(binanceUnderlyingType(symbol),'CN_EQUITY');assert.equal(binanceUnderlyingType('ZHONGJIUSDT'),'HK_EQUITY');
});
