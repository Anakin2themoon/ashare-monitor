import test from 'node:test';
import assert from 'node:assert/strict';
import {publicMarketUrl,localPublicTarget} from '../scripts/public-market-route.mjs';
test('public market transport accepts existing Gate, Bitget and MEXC reads',()=>{
 const cases=[['gate','/api/v4/futures/usdt/contracts'],['gate','/api/v4/futures/usdt/order_book?contract=NVDA_USDT&limit=20&with_id=true'],['gate','/api/v4/futures/usdt/order_book?contract=MOUTAI_USDT&limit=20&with_id=true'],['gate','/api/v4/spot/order_book?currency_pair=USDC_USDT&limit=5'],['bitget','/api/v2/mix/market/contracts?productType=USDT-FUTURES'],['bitget','/api/v2/mix/market/contracts?productType=USDT-FUTURES&symbol=CXMTUSDT'],['bitget','/api/v2/mix/market/merge-depth?symbol=CXMTUSDT&productType=USDT-FUTURES&limit=20'],['bitget','/api/v2/mix/market/tickers?productType=USDT-FUTURES'],['bitget','/api/v2/mix/market/ticker?symbol=CXMTUSDT&productType=USDT-FUTURES'],['mexc','/api/v1/contract/detail'],['mexc','/api/v1/contract/depth/CXMTSTOCK_USDT']];
 for(const [p,path] of cases)assert.ok(publicMarketUrl(p,path),p+path);
});
test('transport rejects unknown hosts, account endpoints and unbounded or duplicate params',()=>{
 for(const [p,path] of [['gate','/api/v4/futures/usdt/accounts'],['gate','/api/v4/futures/usdt/order_book?contract=BTC_USDT&limit=20'],['gate','/api/v4/spot/order_book?currency_pair=USDC_USDT&limit=5000'],['gate','/api/v4/futures/usdt/contracts?signature=secret'],['gate','//example.com/api/v4/futures/usdt/contracts'],['bitget','/api/v2/mix/market/contracts?productType=COIN-FUTURES'],['bitget','/api/v2/mix/market/tickers?productType=USDT-FUTURES&productType=USDT-FUTURES'],['mexc','/api/v1/private/account/assets'],['mexc','/api/v1/contract/detail?url=https://example.com'],['unknown','/']])assert.equal(publicMarketUrl(p,path),null,p+path);
});
test('all four public providers share local development transport; other traffic stays untouched',()=>{
 for(const [host,provider] of [['fapi.binance.com','binance'],['api.gateio.ws','gate'],['api.bitget.com','bitget'],['contract.mexc.com','mexc']]){
  const url='https://'+host+'/path?q=1';assert.equal(localPublicTarget(url,true),'http://127.0.0.1:5173/__local/'+provider+'/path?q=1');assert.equal(localPublicTarget(url,false),url);
 }
 const url='https://api.hyperliquid.xyz/info';assert.equal(localPublicTarget(url,true),url);
 assert.equal(localPublicTarget('https://fapi.binance.com.example.com/path',true),'https://fapi.binance.com.example.com/path');
});
