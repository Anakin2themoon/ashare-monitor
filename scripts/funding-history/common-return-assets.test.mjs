import {test} from 'node:test';import assert from 'node:assert/strict';
import {fundingDirectory,commonReturnAssets,selectedCommonAsset} from './common-return-assets.mjs';
import {fixedFundingReturns} from './fixed-returns.mjs';import {DAY} from './core.mjs';
const now=Date.parse('2026-10-31T12:00:00Z');
function fixture(){return {binance:{collectedAt:now,metaAt:now,info:{symbols:['CXMT','UNITREE','NVDA','ZHONGJI'].map(asset=>({symbol:asset+'USDT',status:'TRADING',contractType:'TRADIFI_PERPETUAL'}))}},venues:{collectedAt:now,xyz:{observedAt:now,specs:['xyz:CXMT','xyz:UNITREE','xyz:NVDA','xyz:GIGADEV'].map(name=>({name,isDelisted:false}))}},catalog:{assets:{CXMT:{Binance:{},'trade.xyz':{}},NVDA:{Binance:{},'trade.xyz':{}}}}};}
test('buttons match actual reviewed common listings; single-venue names are excluded and missing history stays selectable',()=>{const {binance,venues,catalog}=fixture(),rows=commonReturnAssets(binance,venues,catalog,{NVDA:'Nvidia'},now);assert.deepEqual(rows.map(r=>r.asset),['CXMT','UNITREE','NVDA']);assert.equal(rows[1].historyAvailable,false);assert.equal(rows[2].name,'Nvidia');});
test('delisted or nontrading contracts and stale platform directories cannot be passed off as current common listings',()=>{const {binance,venues,catalog}=fixture();binance.info.symbols[0].status='HALTED';venues.xyz.specs[1].isDelisted=true;assert.deepEqual(commonReturnAssets(binance,venues,catalog,{},now).map(r=>r.asset),['NVDA']);assert.throws(()=>commonReturnAssets({...binance,collectedAt:now-180001},venues,catalog,{},now));});
test('selection stays on a present ticker across refresh and falls back safely if the selected listing disappears',()=>{const rows=[{asset:'CXMT'},{asset:'NVDA'}];assert.equal(selectedCommonAsset(rows,'NVDA'),'NVDA');assert.equal(selectedCommonAsset(rows,'GIGADEV'),'CXMT');assert.equal(selectedCommonAsset([],'NVDA'),'');});
test('generalized return calculation follows selected asset data and per-asset cost rather than hard-coded CN tickers',()=>{const make=(asset,rate)=>['Binance','trade.xyz'].map(venue=>({asset,venue,symbol:venue==='Binance'?asset+'USDT':'xyz:'+asset,quote:venue==='Binance'?'USDT':'USDC',mapping:'verified',unitVerified:true,end:now,updatedAt:now,coverage:[{start:now-90*DAY,end:now,verified:true}],events:[{at:now-DAY,kind:'Regular',rate:venue==='Binance'?0:rate}]}));const nvda=fixedFundingReturns(make('NVDA',.001),'NVDA',2)[0],cxmt=fixedFundingReturns(make('CXMT',-.002),'CXMT')[0];assert.equal(nvda.asset,'NVDA');assert.equal(nvda.fundingU,5);assert.equal(nvda.netScenarioU,3);assert.equal(cxmt.fundingU,-10);assert.equal(cxmt.netScenarioU,null);assert.throws(()=>fixedFundingReturns(make('NVDA',.001),'CXMT'));});

test('offline exchange leaves only registered dual-venue archived identities selectable',()=>{
 const {catalog,venues}=fixture();
 catalog.assets.TEST={Binance:{},'trade.xyz':{}};
 catalog.assets.UNITREE={Binance:{}};
 const directory=fundingDirectory(null,venues,catalog,{},now);
 assert.equal(directory.archived,true);
 assert.deepEqual(directory.rows.map(r=>r.asset),['CXMT','NVDA']);
});