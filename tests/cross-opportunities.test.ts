import test from 'node:test';import assert from 'node:assert/strict';
import {calculateCrossVenuePairs} from '../lib/cross-venue-engine.ts';
import {crossAssessment,rankCrossOpportunities} from '../lib/cross-opportunities.ts';
import {DEFAULT_SETTINGS,type Market,type Snapshot} from '../lib/market-types.ts';
const now=Date.now(),settings={...DEFAULT_SETTINGS,budget:1000,holdHours:8,residualBps:0,exitBps:0,bufferBps:0};
const market=(id:string,extra:Partial<Market>={}):Market=>({id,asset:'UNITREE',venue:id==='a'?'Gate':'Bitget',symbol:'UNITREEUSDT',quote:'USDT',bids:[{price:99.9,shares:10000}],asks:[{price:100,shares:10000}],sourceTime:now,receivedAt:now,status:'trading',mapping:'verified',fee:0,funding:0,fundingHours:8,fundingObservedAt:now,fundingNext:now+3600000,fundingKind:'predicted',mark:100,index:100,evidence:'test',maxShares:10000,activity:{notional:1e9,quote:'USDT',observedAt:now,window:'rolling24h',source:'fixture'},quantityStep:.01,...extra});
const snapshot=(a:Market,b:Market):Snapshot=>({region:'CN',assets:[{id:'UNITREE',name:'宇树科技',code:'688836.SH',gate:'UNITREE',sector:'机器人'}],markets:[a,b],aquotes:{},at:now,health:[],fx:null,mode:'live',pollingSeconds:15});
const pairs=(a:Partial<Market>={},b:Partial<Market>={})=>calculateCrossVenuePairs(snapshot(market('a',a),market('b',b)),settings,now);
test('two directions collapse to one platform pair and the net funding winner may have a negative opening gap',()=>{
 const rows=pairs({}, {funding:.03}),g=rankCrossOpportunities(rows,'carry');assert.equal(g.length,1);assert.equal(g[0].directions.length,2);assert.equal(g[0].best.buy.id,'a');assert.ok(g[0].best.gapPct!<0);assert.equal(crossAssessment(g[0].best,'carry').positive,true);assert.equal(crossAssessment(g[0].reverse!,'carry').positive,false);
});
test('neither direction becomes profitable just by reversing when funding cannot cover roundtrip costs',()=>{
 const g=rankCrossOpportunities(pairs(),'carry');assert.equal(g.length,1);const a=crossAssessment(g[0].best,'carry');assert.equal(a.positive,false);assert.ok(Math.abs(a.value!+2)<1e-9);assert.ok(Math.abs(a.shortfall!-2)<1e-9);assert.equal(a.extraLossAllowance,null);assert.equal(a.netFundingOutflow,true);
});
test('positive opening basis can qualify only for convergence, not for a carry income assumption',()=>{
 const rows=pairs({}, {bids:[{price:103,shares:10000}],asks:[{price:103.1,shares:10000}]});const p=rankCrossOpportunities(rows,'convergence')[0].best;assert.equal(crossAssessment(p,'convergence').positive,true);assert.equal(crossAssessment(p,'carry').positive,false);
});
test('income haircut keeps full payables and loss allowance is one shared net-profit budget',()=>{
 const p=pairs({funding:.01},{funding:.04}).find(p=>p.buy.id==='a')!,a=crossAssessment(p,'carry');assert.ok(Math.abs(a.value!-28)<1e-9);assert.ok(Math.abs(a.extraLossAllowance!-28)<1e-9);assert.ok(Math.abs(a.extraLossPerShare!-2.8)<1e-9);assert.ok(Math.abs(a.requiredFunding!-2)<1e-9);assert.ok(Math.abs(a.stress!-8)<1e-9);assert.equal(a.stressPositive,true);
 const zero=crossAssessment({...p,carryNet:0},'carry');assert.equal(zero.positive,false);assert.equal(zero.extraLossAllowance,null);
});
test('unverified positive-looking reverse never displaces an eligible direction or passes the default screen',()=>{
 const rows=pairs(),bad={...rows[1],carryNet:9999,stressCarryNet:9999,reasons:['盘口过期']};const g=rankCrossOpportunities([rows[0],bad],'carry')[0];assert.equal(g.best.id,rows[0].id);assert.equal(crossAssessment(bad,'carry').positive,false);assert.equal(crossAssessment(bad,'carry').stressPositive,false);
});
test('group identities stay separate across securities and missing values do not create positive opportunities',()=>{
 const rows=pairs({}, {funding:.03});const other=rows.map(p=>({...p,asset:'NVDA',id:'NVDA:'+p.id,buy:{...p.buy,id:'NVDA:'+p.buy.id},sell:{...p.sell,id:'NVDA:'+p.sell.id}}));assert.equal(rankCrossOpportunities([...rows,...other],'carry').length,2);
 assert.equal(crossAssessment({...rows[0],carryNet:null},'carry').valid,false);assert.equal(crossAssessment({...rows[0],carryNet:NaN},'carry').positive,false);
});
