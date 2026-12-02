import test from 'node:test';
import assert from 'node:assert/strict';
import {collectorFailureReason,validateBinanceSnapshot} from '../lib/binance-snapshot.ts';
const now=Date.now();
function fixture(){return {collectedAt:now,metaAt:now,info:{symbols:[{symbol:'CXMTUSDT',baseAsset:'CXMT',quoteAsset:'USDT',underlyingType:'CN_EQUITY',contractType:'TRADIFI_PERPETUAL'}]},book:[{symbol:'CXMTUSDT',time:now,bidPrice:'1',askPrice:'2',bidQty:'5',askQty:'5'}],premium:[{symbol:'CXMTUSDT',time:now}],funding:[],depth:{E:now,bids:[['1','5']],asks:[['2','5']]}};}
test('Binance collector validates symbol identity and rejects duplicate, future and incomplete data',()=>{
 const good=fixture();assert.equal(validateBinanceSnapshot(good,now),true);
 assert.equal(validateBinanceSnapshot({...good,collectedAt:now+120000},now),false);
 assert.equal(validateBinanceSnapshot({...good,info:{symbols:[{...good.info.symbols[0],underlyingType:'COIN'}]}},now),false);
 assert.equal(validateBinanceSnapshot({...good,book:[...good.book,...good.book]},now),false);
 assert.equal(validateBinanceSnapshot({...good,depth:null},now),false);
 assert.equal(validateBinanceSnapshot({...good,metaAt:now-181000},now),false);
});
test('old source book times remain old instead of being replaced by ingestion time',()=>{
 const data=fixture();data.book[0].time=now-600000;assert.equal(validateBinanceSnapshot(data,now),true);assert.equal(data.book[0].time,now-600000);
 data.book[0].time=now+120000;assert.equal(validateBinanceSnapshot(data,now),false);
});
test('ZHONGJI is explicitly allowed as HK_EQUITY and cannot be mislabeled as A-share equity',()=>{
 const data=fixture();data.info.symbols.push({symbol:'ZHONGJIUSDT',baseAsset:'ZHONGJI',quoteAsset:'USDT',underlyingType:'HK_EQUITY',contractType:'TRADIFI_PERPETUAL'});
 data.book.push({symbol:'ZHONGJIUSDT',time:now,bidPrice:'140',askPrice:'141',bidQty:'50',askQty:'50'});
 assert.equal(validateBinanceSnapshot(data,now),true);
 data.info.symbols[1].underlyingType='CN_EQUITY';assert.equal(validateBinanceSnapshot(data,now),false);
});

test('current restriction and expired failure heartbeat are distinguished',()=>{
 const failure={observedAt:now,status:451,retryAt:now+86400000};
 assert.match(collectorFailureReason(failure,now),/在线.*451.*重试/);
 assert.match(collectorFailureReason(failure,now+86400000),/缺少近期/);
});