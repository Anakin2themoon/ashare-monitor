import {test} from 'node:test';import assert from 'node:assert/strict';
import {advanceSuite,initialSuite,type SuiteFrame} from '../lib/paper-suite.ts';
import type {Snapshot,Market} from '../lib/market-types.ts';
import {usSession} from '../lib/equity-reference.ts';
import indexSeed from '../data/paper-index-universe.json' with {type:'json'};
import {freshPaperIndex,inPaperUsIndex,validPaperIndex} from '../scripts/paper-index-policy.mjs';
import {venueStorageWrites,readVenueStorage} from '../lib/venue-storage.ts';
const start=Date.parse('2026-10-31T02:00:00Z'),index=(now:number)=>({...indexSeed,retrievedAt:now});
function snapshot(now:number,region:'CN'|'US',gaps:Record<string,number>):Snapshot{
 const assets=Object.keys(gaps).map(id=>({id,name:id,code:region==='US'?id+'.US':'688825.SH',gate:'',sector:'test',region,currency:region==='US'?'USD' as const:'CNY' as const}));
 const markets=assets.map(a=>({id:'Binance:'+a.id,asset:a.id,venue:'Binance',symbol:a.id+'USDT',quote:'USDT',bids:[{price:100*(1+gaps[a.id]),shares:10000}],asks:[{price:100*(1+gaps[a.id])+.1,shares:10000}],sourceTime:now,receivedAt:now,status:'trading',mapping:'verified',fee:.0009,makerFee:.0009,funding:.00001,fundingHours:1,fundingObservedAt:now,fundingNext:now+1800000,fundingKind:'predicted',mark:100,index:100,evidence:'fixture',priceTick:.01,activity:{notional:1e9,quote:'USDT',observedAt:now,window:'rolling24h',source:'fixture'},quantityStep:.001,minShares:.001,minNotional:1,maxShares:1000})) as Market[];
 return {at:now,assets,markets,aquotes:Object.fromEntries(assets.map(a=>[a.id,{price:region==='US'?100:666,bid:null,ask:null,sourceTime:Date.parse(region==='US'?'2026-10-31T00:00:00Z':'2026-10-30T07:00:00Z'),receivedAt:now,source:'fixture',currency:a.currency,...(region==='US'?{session:usSession(now)}:{})}])),health:[],fx:null,usdFx:{bid:.9999,ask:1.0001,observedAt:now,tradeTime:null,source:'Kraken'},mode:'live',pollingSeconds:60};
}
function three(build:(now:number)=>Partial<SuiteFrame>){let s=initialSuite(start);for(let i=0;i<3;i++){const now=start+i*60000;s=advanceSuite(s,{now,prints:[],errors:[],indexUniverse:index(now),...build(now)});}const now=start+125000,f={now,prints:[],errors:[],indexUniverse:index(now),...build(now)} as SuiteFrame;for(const o of s.orders??[])if(o.status==='WORKING'&&o.purpose==='OPEN')for(const l of o.legs){const snap=o.book==='CN'?f.cn:o.book==='US'?f.us:f.funding,m=snap?.markets.find(m=>m.id===l.marketId);if(m){const buy=l.side==='LONG';m.bids=[{price:l.entry+(buy?-.02:.01),shares:10000}];m.asks=[{price:l.entry+(buy?-.01:.02),shares:10000}];}}return advanceSuite(s,f);}
test('math admits profitable sub-2 percent spread, rejects positive raw gap after round-trip costs',()=>{
 const good=three(now=>({cn:snapshot(now,'CN',{CXMT:.005})})),bad=three(now=>({cn:snapshot(now,'CN',{CXMT:.0021})}));assert.equal(good.books.CN.positions.length,1);assert.ok(good.books.CN.positions[0].entryMath!.netU>0);assert.equal(good.books.CN.positions[0].entryMath!.fundingReserveU,0);assert.equal(bad.books.CN.positions.length,0);assert.ok(bad.books.CN.candidates.some(c=>c.reasons.some(r=>r.includes('最低门槛'))));
});
test('adverse funding over maximum hold and stale funding can veto attractive price spread',()=>{
 for(const stale of [false,true]){const s=three(now=>{const cn=snapshot(now,'CN',{CXMT:.03});if(stale)cn.markets[0].fundingObservedAt=now-151000;else cn.markets[0].funding=-.01;return {cn};});assert.equal(s.books.CN.positions.length,0);}
});
test('positive but sub-10U cost headroom is rejected rather than treated as a robust convergence opportunity',()=>{const s=three(now=>({cn:snapshot(now,'CN',{CXMT:.003})}));assert.equal(s.books.CN.positions.length,0);assert.ok(s.books.CN.candidates.some(c=>c.math&&c.math.netU>0&&c.math.netU<10&&c.reasons.some(r=>r.includes('最低门槛'))));});
test('global best-three selection crosses regions and is independent of CN-first registry iteration',()=>{
 let s=three(now=>({cn:snapshot(now,'CN',{CNLOW:.01,CNMID:.015}),us:snapshot(now,'US',{MSFT:.02,NVDA:.03,AAPL:.04})}));
 assert.equal(s.books.CN.positions.length,0);assert.deepEqual(s.books.US.positions.map(p=>p.asset).sort(),['AAPL','MSFT','NVDA']);assert.deepEqual(s.orders!.filter(o=>o.purpose==='OPEN'&&o.book==='US').map(o=>o.asset),['AAPL','NVDA','MSFT']);
 for(let i=3;i<6;i++){const now=start+i*60000;s=advanceSuite(s,{now,prints:[],errors:[],indexUniverse:index(now),cn:snapshot(now,'CN',{CNLOW:.08}),us:snapshot(now,'US',{MSFT:.02,NVDA:.03,AAPL:.04})});}
 assert.equal(s.books.US.positions.filter(p=>p.status==='OPEN').length+s.books.CN.positions.filter(p=>p.status==='OPEN').length,3);assert.equal(s.books.CN.positions.length,0);assert.ok(s.books.CN.candidates.some(c=>c.reasons.some(r=>r.includes('合计最多3仓'))));
});
test('same stock across venues occupies only one price-spread position',()=>{const s=three(now=>{const cn=snapshot(now,'CN',{CXMT:.03});cn.markets.push({...cn.markets[0],id:'Bitget:CXMT',venue:'Bitget'});return {cn};});assert.equal(s.books.CN.positions.length,1);});
test('funding account remains independent when all three spread slots are occupied',async()=>{
 const {fundingFrame,throughFunding}=await import('./fixtures/funding-automation.ts');
 let s=three(now=>({...fundingFrame(now),cn:snapshot(now,'CN',{CNA:.03,CNB:.02,CNC:.01})}));assert.equal(s.books.CN.positions.length,3);
 assert.ok(s.fundingAutomation?.runs.some(r=>r.stage==='MAKER_PENDING'),JSON.stringify(s.fundingAutomation));s=throughFunding(s,start+130000);assert.equal(s.fundingAutomation!.runs.at(-1)!.stage,'HEDGING',JSON.stringify(s.fundingAutomation!.runs));s=throughFunding(s,start+135000);assert.equal(s.books.FUNDING.positions[0].legs.length,2);assert.equal(s.books.CN.positions.length,3);
});
test('HK mathematical reference uses HKD/USD and USD/USDT, not fixed CNY 6.66',()=>{
 const s=three(now=>{const cn=snapshot(now,'CN',{ZHONGJI:.03});cn.assets[0]={...cn.assets[0],code:'3308.HK',region:'HK',currency:'HKD'};cn.aquotes.ZHONGJI={...cn.aquotes.ZHONGJI,price:780,sourceTime:Date.parse('2026-10-30T08:00:00Z'),currency:'HKD'};cn.hkdFx={usdPerHkd:1/7.8,hkdObservedAt:now,usdPerUsdtBid:.999,usdPerUsdtAsk:1.001,usdtObservedAt:now,usdtTradeTime:now-1000};return {cn};});assert.equal(s.books.CN.positions.length,1);assert.ok(Math.abs(s.books.CN.positions[0].entryMath!.referenceU-100)<1e-10);
});
test('US index restriction is enforced in engine and funding, while allowed index stocks still enter',()=>{
 const s=three(now=>({us:snapshot(now,'US',{BABA:.04,TSM:.03,AAPL:.02})}));assert.deepEqual(s.books.US.positions.map(p=>p.asset),['AAPL']);
 const funded=three(now=>{const funding=snapshot(now,'US',{BABA:0});const m=funding.markets[0];m.bids[0].price=99.99;m.asks[0].price=100.01;funding.markets.push({...m,id:'Bitget:BABA',venue:'Bitget',funding:.0002});return {funding};});assert.equal(funded.books.FUNDING.positions.length,0);assert.ok(funded.books.FUNDING.candidates.every(c=>c.reasons.some(r=>r.includes('白名单'))));
});
test('stale whitelist blocks US entries without stopping CN mathematical simulation',()=>{
 const s=three(now=>({indexUniverse:{...index(now),retrievedAt:now-73*3600000},us:snapshot(now,'US',{AAPL:.03}),cn:snapshot(now,'CN',{CXMT:.03})}));assert.equal(s.books.US.positions.length,0);assert.equal(s.books.CN.positions.length,1);assert.equal(s.indexFresh,false);
});
test('30-day observation preserves balances, freezes first result and continues after deadline',()=>{
 let s=initialSuite(start);s.books.CN.balance=9990;s.books.CN.equity=9990;s=advanceSuite(s,{now:start,prints:[],errors:[],indexUniverse:index(start)});
 assert.equal(s.study!.baseline.CN.equity,9990);assert.equal(s.study!.targetEnd,start+30*86400000);
 for(let day=1;day<=40;day++)s=advanceSuite(s,{now:start+day*86400000,prints:[],errors:[],indexUniverse:index(start+day*86400000)});
 assert.equal(s.enabled,true);assert.equal(s.books.CN.balance,9990);assert.equal(s.study!.firstPeriod!.at,start+30*86400000);assert.equal(s.study!.daily.length,35);assert.equal(s.study!.firstPeriod!.daily.length,31);assert.equal(s.study!.firstPeriod!.books.CN.equity,9990);
});
test('issuer whitelist validates cardinality, source, age and survives shared storage',async()=>{
 const d=index(start);assert.equal(validPaperIndex(d,start),true);assert.equal(freshPaperIndex(d,start),true);assert.equal(inPaperUsIndex('AAPL',d,start),true);assert.equal(inPaperUsIndex('BABA',d,start),false);assert.equal(validPaperIndex({...d,constituents:d.constituents.slice(0,30)},start),false);assert.equal(validPaperIndex({...d,sources:{QQQ:'https://evil.invalid',SPY:d.sources.SPY}},start),false);
 const writes=venueStorageWrites({collectedAt:start,indexUniverse:d,bitget:{},lighter:{},gate:{},xyz:{}}),read=await readVenueStorage(writes['venues-meta'],async k=>writes[k]);assert.deepEqual(read.indexUniverse,d);
});
