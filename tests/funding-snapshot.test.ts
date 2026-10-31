import test from 'node:test';import assert from 'node:assert/strict';
import {fundingAssets,inFundingScope,mergeFundingSnapshots,loadFundingSnapshot} from '../lib/funding-snapshot.ts';
import {calculateAnnualFundingPairs} from '../lib/funding-engine.ts';
import {DEFAULT_SETTINGS,type Snapshot,type Market} from '../lib/market-types.ts';
const now=Date.now();
const market=(asset:string,venue:Market['venue'],rate=.001):Market=>({id:venue+':'+asset,asset,venue,symbol:asset+'USDT',quote:'USDT',bids:[{price:99.9,shares:1000}],asks:[{price:100,shares:1000}],sourceTime:now,receivedAt:now,status:'trading',mapping:'verified',fee:0,funding:rate,fundingHours:8,fundingObservedAt:now,fundingNext:now+3600000,fundingKind:'predicted',mark:100,index:100,evidence:'test',maxShares:10000,activity:{notional:1e9,quote:'USDT',observedAt:now,window:'rolling24h',source:'fixture'},quantityStep:.01});
const snapshot=(region:'CN'|'US',ids:string[],markets:Market[]):Snapshot=>({region,assets:fundingAssets.filter(a=>ids.includes(a.id)),markets,aquotes:{},at:now,health:[],fx:null,mode:'live',pollingSeconds:15});
test('combined funding universe retains A-share and H-share identities and filters Hong Kong with China scope',()=>{
 const merged=mergeFundingSnapshots([{label:'CN',snapshot:snapshot('CN',['UNITREE','CXMT','ZHONGJI'],[market('UNITREE','Gate'),market('UNITREE','Bitget',.002),market('ZHONGJI','Binance')])},{label:'US',snapshot:snapshot('US',['NVDA'],[market('NVDA','Gate'),market('NVDA','Bitget',.002)])}],now);
 assert.equal(merged.region,'ALL');assert.equal(merged.assets.length,252);assert.equal(merged.assets.filter(a=>inFundingScope(a,'US')).length,228);assert.equal(merged.assets.filter(a=>inFundingScope(a,'CN')).length,24);
 const hk=merged.assets.find(a=>a.id==='ZHONGJI')!;assert.equal(hk.code,'3308.HK');assert.equal(hk.currency,'HKD');assert.equal(inFundingScope(hk,'US'),false);
 const pairs=calculateAnnualFundingPairs(merged,DEFAULT_SETTINGS,now);assert.equal(pairs.length,4);assert.ok(pairs.some(p=>p.asset==='UNITREE'));assert.ok(pairs.every(p=>p.long.asset===p.short.asset));assert.ok(!pairs.some(p=>p.asset==='ZHONGJI'));
 assert.ok(merged.markets.some(m=>m.asset==='ZHONGJI'&&m.funding!==null));
});
test('CN annual funding preserves 5000U per leg, a 10000U denominator and no dependence on stock reference FX',()=>{
 const merged=mergeFundingSnapshots([{label:'CN',snapshot:snapshot('CN',['CXMT'],[market('CXMT','Gate',0),market('CXMT','Binance',.002)])}],now);
 const p=calculateAnnualFundingPairs(merged,DEFAULT_SETTINGS,now).find(p=>p.long.venue==='Gate')!;
 assert.ok(p.netApr!>0);assert.ok(p.longLeg.amount!<=5000);assert.ok(p.shortLeg.amount!<=5000);assert.equal(p.capital,10000);assert.ok(Math.abs(p.apr!-p.hourly!*8760/10000)<1e-12);
 const adjusted=calculateAnnualFundingPairs(merged,{...DEFAULT_SETTINGS,fx:9,usdPerUsdt:2,budget:1,holdHours:1},now).find(row=>row.id===p.id)!;assert.equal(adjusted.annualIncome,p.annualIncome);assert.equal(adjusted.netApr,p.netApr);
});
test('failed US group does not remove the CN feed and missing groups stay visible',async()=>{
 const s=await loadFundingSnapshot(async u=>String(u).includes('region=CN')?Response.json(snapshot('CN',['UNITREE'],[market('UNITREE','Gate')])):Response.json({error:'upstream unavailable'},{status:503}));
 assert.ok(s.assets.some(a=>a.id==='CXMT'));assert.ok(s.markets.some(m=>m.asset==='UNITREE'));assert.equal(s.health.filter(h=>!h.ok).length,2);assert.equal(s.fx,null);
});
test('duplicate market or a relabeled H-share identity cannot be merged into funding',()=>{
 const s=snapshot('CN',['ZHONGJI'],[market('ZHONGJI','Binance')]);assert.throws(()=>mergeFundingSnapshots([{label:'a',snapshot:s},{label:'b',snapshot:s}],now),/重复/);
 assert.throws(()=>mergeFundingSnapshots([{label:'a',snapshot:{...s,assets:s.assets.map(a=>({...a,code:'300308.SZ'}))}}],now),/身份/);
});
