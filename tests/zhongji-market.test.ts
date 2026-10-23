import test from 'node:test';import assert from 'node:assert/strict';
import {zhongjiMarket} from '../lib/zhongji-market.ts';
import {SECURITIES} from '../lib/registry.ts';
test('ZHONGJI maps only the USDT-priced H-share contract to Hong Kong cash identity',()=>{
 const now=Date.now(),source=now-1000,data={info:{symbols:[{symbol:'ZHONGJIUSDT',baseAsset:'ZHONGJI',quoteAsset:'USDT',contractType:'TRADIFI_PERPETUAL',status:'TRADING',underlyingType:'HK_EQUITY',filters:[{filterType:'LOT_SIZE',stepSize:'.01',minQty:'.01'}]}]},book:[{symbol:'CXMTUSDT',time:now,bidPrice:1,askPrice:2,bidQty:1,askQty:1},{symbol:'ZHONGJIUSDT',time:source,bidPrice:140,askPrice:141,bidQty:100,askQty:100}],premium:[{symbol:'ZHONGJIUSDT',time:source,markPrice:140.5,indexPrice:140,lastFundingRate:'0',nextFundingTime:now+3600000}],funding:[{symbol:'ZHONGJIUSDT',fundingIntervalHours:8}]};
 const m=zhongjiMarket(data,now);assert.equal(m.bids[0].price,140);assert.equal(m.sourceTime,source);assert.equal(m.funding,0);assert.equal(m.fundingHours,8);assert.equal(m.mapping,'verified');
 const a=SECURITIES.find(a=>a.id==='ZHONGJI')!;assert.equal(a.code,'3308.HK');assert.equal(a.currency,'HKD');assert.equal(a.region,'HK');
 data.info.symbols[0].underlyingType='CN_EQUITY';assert.equal(zhongjiMarket(data,now).mapping,'pending');assert.equal(zhongjiMarket(data,now).status,'restricted');
 data.info.symbols[0].underlyingType='HK_EQUITY';data.info.symbols[0].contractType='QUANTO';assert.equal(zhongjiMarket(data,now).mapping,'pending');
 const missing=zhongjiMarket({info:{symbols:[]}},now);assert.equal(missing.status,'unlisted');assert.equal(missing.funding,null);
});
