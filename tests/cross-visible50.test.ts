import test from 'node:test';import assert from 'node:assert/strict';
import {calculateCrossVenuePairs} from '../lib/cross-venue-engine.ts';import {alertEligible,rankCrossOpportunities} from '../lib/cross-opportunities.ts';import {DEFAULT_SETTINGS,type Market,type Snapshot} from '../lib/market-types.ts';
const now=Date.now(),settings={...DEFAULT_SETTINGS,budget:1000,holdHours:8,residualBps:0,exitBps:0,bufferBps:0};
const m=(id:string,extra:Partial<Market>={}):Market=>({id,asset:'NVDA',venue:id==='a'?'Gate':'Bitget',symbol:'NVDAUSDT',quote:'USDT',bids:[{price:99.9,shares:12}],asks:[{price:100,shares:12}],sourceTime:now,receivedAt:now,status:'trading',mapping:'verified',fee:0,funding:0,fundingHours:8,fundingObservedAt:now,fundingNext:now+3600000,fundingKind:'predicted',mark:100,index:100,evidence:'test',quantityStep:.01,maxShares:10000,activity:{notional:1e9,quote:'USDT',observedAt:now,window:'rolling24h',source:'test'},...extra});
const snap=(a:Market,b:Market):Snapshot=>({at:now,assets:[{id:'NVDA',name:'Nvidia',code:'NVDA.US',gate:'NVDA',sector:'tech'}],markets:[a,b],aquotes:{},health:[],fx:null,mode:'live',pollingSeconds:60});
test('online cross comparison uses full visible 0.5% depth rather than hidden 25% and uses a common exposure',()=>{const s=snap(m('a'),m('b',{bids:[{price:100.9,shares:12}],asks:[{price:101,shares:12}]}));const rows=calculateCrossVenuePairs(s,settings,now,'visible50');assert.equal(rows.length,2);assert.equal(rows[0].shares,rows[1].shares);assert.ok(rows.every(p=>p.shares<10&&p.shares>9));assert.ok(rows.every(p=>!p.reasons.length));assert.ok(rows.some(p=>p.net!>0));assert.ok(rows.every(p=>p.longLeg.openFee===0));});
test('price best and funding scenario best can differ, and both directions remain present',()=>{const s=snap(m('a'),m('b',{bids:[{price:100.9,shares:12}],asks:[{price:101,shares:12}],funding:-.1}));const rows=calculateCrossVenuePairs(s,settings,now,'visible50'),g=rankCrossOpportunities(rows,'carry')[0];assert.equal(g.priceBest!.buy.id,'a');assert.equal(g.best.buy.id,'b');assert.equal(g.directions.length,2);});
test('a reference-only research timestamp cannot qualify even with apparently profitable prices',()=>{const a=m('a');a.researchBook={bids:a.bids,asks:a.asks,sourceAt:now,timeVerified:false,source:'received only'};const rows=calculateCrossVenuePairs(snap(a,m('b',{funding:.1})),settings,now,'visible50');assert.ok(rows.every(p=>p.reasons.some(r=>r.includes('源时间'))));});
test('deep book sources and fee fallback are consistent without overriding ordinary strategy books',()=>{const a=m('a',{venue:'Binance',fee:null});a.researchBook={bids:[{price:99.9,shares:100}],asks:[{price:100,shares:100}],sourceAt:now,source:'deep'};a.bids=[];a.asks=[];const p=calculateCrossVenuePairs(snap(a,m('b')),settings,now,'visible50').find(p=>p.buy.id==='a')!;assert.ok(p.shares>0);assert.equal(p.longLeg.feeRate,.0005);assert.equal(p.longLeg.feeEstimated,true);assert.equal(a.bids.length,0);});
test('unmapped or asynchronous prices never become the price-best signal despite an apparent wide premium',()=>{for(const patch of [{mapping:'pending' as const},{sourceTime:now-6000}]){const rows=calculateCrossVenuePairs(snap(m('a'),m('b',{...patch,bids:[{price:110,shares:100}],asks:[{price:110.1,shares:100}]})),settings,now,'visible50');assert.equal(rankCrossOpportunities(rows,'convergence')[0].priceBest,null);}});

test('a persistent premium cancels on exit and an assumed convergence never triggers the monitor',()=>{
 const rows=calculateCrossVenuePairs(snap(m('a'),m('b',{bids:[{price:105,shares:12}],asks:[{price:105.1,shares:12}]})),settings,now,'visible50');
 const p=rows.find(p=>p.buy.id==='a')!;
 assert.ok(p.net!>0&&p.carryNet!<0);
 assert.ok(Math.abs(p.roundTrip!+.2*p.shares)<1e-8);
 assert.equal(alertEligible(p,0),false);
 assert.equal(alertEligible({...p,carryNet:4,stressCarryNet:-1},0),false);
 assert.equal(alertEligible({...p,carryNet:4,stressCarryNet:1},6),false);
 assert.equal(alertEligible({...p,carryNet:4,stressCarryNet:1},1),true);
});
test('one newer snapshot drives both depth and fill prices, without borrowing old levels',()=>{
 const a=m('a');a.researchBook={bids:[{price:79.9,shares:100}],asks:[{price:80,shares:100}],sourceAt:now-12000,source:'old'};
 const s=snap(a,m('b'));
 const row=()=>calculateCrossVenuePairs(s,settings,now,'visible50').find(p=>p.buy.id==='a')!;
 assert.equal(row().buyPrice,100);assert.equal(row().skewMs,0);assert.equal(row().reasons.length,0);
 a.asks[0].shares=1;assert.equal(row().buyPrice,null);assert.ok(row().reasons.some(r=>r.includes('深度不足')));
 assert.equal(a.researchBook.asks[0].price,80);
});
test('future quotes or reference-only FX cannot be ranked for a spread',()=>{
 const s=snap(m('a',{quote:'USDC'}),m('b'));
 s.fx={source:'fixture',bid:1,ask:1,sourceTime:now,receivedAt:now,referenceOnly:true};
 const check=()=>assert.equal(rankCrossOpportunities(calculateCrossVenuePairs(s,settings,now,'visible50'),'carry')[0].priceBest,null);
 check();s.fx.referenceOnly=false;s.markets[0].sourceTime=now+1;check();
});
