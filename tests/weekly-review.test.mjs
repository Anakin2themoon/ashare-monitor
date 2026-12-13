import test from 'node:test';
import assert from 'node:assert/strict';
import {classify,forwardMonths,checkTargets} from '../scripts/weekly-review.mjs';
import {factors,rank} from '../public/ndx-research.mjs';

test('drawdown penalty measures the formation path and ignores the skipped month',()=>{
 const prices=new Map([['A',[100,125,100,120,150]],['B',[100,100,110,120,10]]]);
 const data={prices,membership:Array(5).fill(new Set(prices.keys()))};
 const {picks}=rank(data,4,0,3,2,new Set(),factors.drawdownPenalty);
 assert.deepEqual(picks.map(x=>x.ticker),['B','A']);
 assert.ok(Math.abs(picks[1].score)<1e-10);
 assert.equal(factors.drawdownPenalty.researchOnly,true);
});

test('historical gates require stress excess, coverage, drawdown and two period wins',()=>{
 const periods=values=>values.map(annualReturn=>({annualReturn}));
 const row={cases:{baseline:{f:{annualReturn:.13,drawdown:.2,monthEndDrawdown:.13,periods:periods([.2,.2,0])},
  momentum:{drawdown:.25,periods:periods([.1,.1,.1])},benchmark:{annualReturn:.1,drawdown:.15}},
  cost30:{f:{annualReturn:.11}},lastMarkProxy:{f:{annualReturn:.14}}},
  after2010:[{factor:'f',coverage:.92}]};
 const state=()=>classify(row,'f').state;
 assert.equal(state(),'观察');
 row.cases.cost30.f.annualReturn=.1;
 assert.equal(state(),'保留候选');
 row.after2010[0].coverage=.89;
 assert.match(state(),/覆盖/);
 row.cases.baseline.f.annualReturn=.08;
 assert.match(state(),/缺价/);
 row.cases.lastMarkProxy.f.annualReturn=.09;
 row.cases.cost30.f.annualReturn=.07;
 assert.match(state(),/归档/);
 row.cases.baseline.f.drawdown=null;
 assert.throws(state);
});

test('same snapshot, registration month and pending exit cannot add forward evidence',()=>{
 const rows=['2026-12','2027-01','2027-02'].map(month=>({month,execution:month+'-04',end:month+'-28',ret:.01,benchmark:.02}));
 const labels=[{entry:rows[0].execution,exit:rows[1].execution},{entry:rows[1].execution,exit:rows[2].execution,coverage:{f:.98}}];
 const run=()=>forwardMonths(rows,labels,'2026-12-14','f',[.01,.009,.01]);
 assert.deepEqual(run(),[{month:'2027-01',net:.01,benchmark:.02,cost30:.009,coverage:.98}]);
 assert.deepEqual(run(),run());
});

test('monthly signal requires current membership, ten unique picks and reconciled cash',()=>{
 const target={signal:'2026-11-30',execution:'2026-12-01',membersAsOf:'2026-11-30',coverage:95,members:100,
  targets:Array.from({length:10},(_,i)=>({ticker:String(i),weight:.07})),allocation:{weights:{CASH:.3}}};
 const run=()=>checkTargets([target],'2026-11-30');
 assert.equal(run(),target);
 target.membersAsOf='2026-11-27';
 assert.throws(run);
 target.membersAsOf=target.signal;
 target.allocation.weights.CASH=.4;
 assert.throws(run);
});
