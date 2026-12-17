import {test} from 'node:test';
import assert from 'node:assert/strict';
import {overlay,evaluatePair,strategyReport} from '../scripts/weekly-strategies.mjs';
import {factors,rank} from '../public/ndx-research.mjs';

test('downside RMS uses all formation days, excludes zero denominators and ignores the skipped return',()=>{
 const prices=new Map([['A',[100,90,120,130,20]],['B',[100,60,120,130,30]],['C',[100,101,120,130,140]]]);
 const data={prices,membership:Array(5).fill(new Set(prices.keys()))};
 const run=()=>rank(data,4,0,3,3,new Set(),factors.downsideScaled);
 const before=run();
 assert.deepEqual(before.picks.map(p=>p.ticker),['A','B']);
 assert.ok(Math.abs(before.picks[0].score-.3*Math.sqrt(3)/-Math.log(.9))<1e-10);
 prices.get('A')[4]=500;
 assert.deepEqual(run(),before);
 assert.equal(factors.downsideScaled.researchOnly,true);
});

test('fixed overlays use each base window, intersect coverage and never use the execution price',()=>{
 const prices=new Map([
  ['A',[100,90,...Array(10).fill(130),50,123]],
  ['B',[100,80,...Array(10).fill(140),55,124]],
  ['C',[100,70,...Array(10).fill(110),300,125]],
  ['D',Array(14).fill(100)],
 ]);
 const data={prices,membership:Array(14).fill(new Set(prices.keys()))};
 const run=base=>overlay('downsideScaled')(data,12,Array.from({length:13},(_,i)=>i),10,new Set(),base);
 const before=run(factors.momentum);
 assert.equal(before.coverage,3);
 assert.notDeepEqual(run(factors.classic),before);
 prices.get('A')[13]=999;
 assert.deepEqual(run(factors.momentum),before);
 assert.throws(()=>overlay('classic'));
});

function sample(){
 const months=[['2026-12','2026-11-30'],['2027-01','2026-12-31'],['2027-02','2027-01-29']].map(([month,signal])=>({
  month,signal,execution:month+'-04',end:month+'-26',net:.02,base:.01,etf:.015,selected:true,
 }));
 const labels=months.slice(0,2).map((m,i)=>({entry:m.execution,exit:months[i+1].execution,coverage:{downsideScaled:.96}}));
 const stats={from:'2010-01-04',through:'2027-02-26',net:.2,base:.1,etf:.11,dd:.1,baseDD:.15,
  periods:[{net:2,base:1},{net:2,base:1},{net:1,base:2}]};
 const pair={normal:{stats,months},stress:{stats:{...stats},months},proxy:{stats:{...stats},months}};
 return {labels,pair};
}
test('only confirmed post-registration labels enter the frozen trial ledger once',()=>{
 const {pair,labels}=sample();
 const run=(old=[],date='2026-12-17')=>evaluatePair(pair,labels,date,'downsideScaled','2027-02-26',old);
 const first=run();
 assert.equal(first.state,'观察');
 assert.deepEqual(first.forward.map(m=>m.month),['2027-01']);
 assert.equal(run([],'2026-12-31').forward.length,0);
 pair.normal.months[1].net=.8;
 assert.equal(run(first.forward).forward[0].net,.02);
 pair.proxy.stats.net=.09;
 assert.match(run().state,/缺价/);
 pair.stress.stats.through='2027-03-01';
 assert.throws(()=>run());
});
test('reports require all six matched comparisons',()=>{
 const {pair,labels}=sample();
 const group={momentum:pair,classic:pair,walkForward:pair};
 const trials={sp500:{downsideScaled:group},ndx100:{downsideScaled:{...group}}};
 const run=()=>strategyReport(trials,{sp500:labels,ndx100:labels},{downsideScaled:'2026-12-17'},null,'2027-02-26');
 assert.equal(run().markdown.match(/^\| (sp500|ndx100) /gm).length,6);
 delete trials.ndx100.downsideScaled.walkForward;
 assert.throws(run);
});
