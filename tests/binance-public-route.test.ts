import test from 'node:test';
import assert from 'node:assert/strict';
import { binancePublicUrl } from '../scripts/binance-public-route.mjs';
test('Binance local transport accepts only supported public market-data reads',()=>{
 for(const p of ['exchangeInfo','ticker/bookTicker','ticker/24hr','premiumIndex','fundingInfo'])assert.equal(binancePublicUrl('/fapi/v1/'+p),'https://fapi.binance.com/fapi/v1/'+p);
 assert.equal(binancePublicUrl('/fapi/v1/depth?symbol=CXMTUSDT&limit=100'),'https://fapi.binance.com/fapi/v1/depth?symbol=CXMTUSDT&limit=100');
 assert.equal(binancePublicUrl('/fapi/v1/premiumIndex?symbol=NVDAUSDT'),'https://fapi.binance.com/fapi/v1/premiumIndex?symbol=NVDAUSDT');
 assert.equal(binancePublicUrl('/fapi/v1/premiumIndex?symbol=ZHONGJIUSDT'),'https://fapi.binance.com/fapi/v1/premiumIndex?symbol=ZHONGJIUSDT');
 assert.equal(binancePublicUrl('/fapi/v1/tradingSchedule'),'https://fapi.binance.com/fapi/v1/tradingSchedule');
 assert.equal(binancePublicUrl('/fapi/v1/assetIndex?symbol=USDTUSD'),'https://fapi.binance.com/fapi/v1/assetIndex?symbol=USDTUSD');
 assert.equal(binancePublicUrl('/fapi/v1/fundingRate?limit=1000'),'https://fapi.binance.com/fapi/v1/fundingRate?limit=1000');
});
test('paper-specific data routes cannot accept other assets, unbounded history, signatures or schedule parameters',()=>{
 for(const target of ['/fapi/v1/assetIndex','/fapi/v1/assetIndex?symbol=BTCUSD','/fapi/v1/assetIndex?symbol=USDTUSD&signature=x','/fapi/v1/fundingRate','/fapi/v1/fundingRate?limit=2000','/fapi/v1/fundingRate?limit=1000&symbol=BTCUSDT','/fapi/v1/tradingSchedule?symbol=NVDAUSDT'])assert.equal(binancePublicUrl(target),null);
});
test('Binance local transport rejects arbitrary targets, trading endpoints and extra parameters',()=>{
 for(const p of ['https://example.com/','//example.com/fapi/v1/exchangeInfo','/fapi/v1/order?symbol=NVDAUSDT','/fapi/v1/exchangeInfo?signature=x','/fapi/v1/premiumIndex?symbol=BTCUSDT','/fapi/v1/premiumIndex?symbol=NVDAUSDT&symbol=AAPLUSDT','/fapi/v1/depth?symbol=NVDAUSDT&limit=5000','/fapi/v1/depth?symbol=NVDAUSDT','/fapi/v1/depth?symbol=NVDAUSDT&limit=20&url=https://example.com'])assert.equal(binancePublicUrl(p),null,p);
});
