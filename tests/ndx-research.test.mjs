import test from 'node:test';
import assert from 'node:assert/strict';
import {parseDataset} from '../public/ndx-data.mjs';
import {runResearch,rank,factors,percentiles} from '../public/ndx-research.mjs';
import {stockCash} from '../public/stock-cash.mjs';
import {quoteAt} from '../public/price-conventions.mjs';
import {workflowObservation,workflowSizing} from '../scripts/workflow-allocation.mjs';

test('market-adjusted momentum removes a beta estimated before the formation window',()=>{
 const market=[100];
 for(let i=1;i<140;i++)market.push(market.at(-1)*Math.exp(.004+Math.sin(i)*.02));
 const stock=market.map((p,i)=>100*(p/100)**2*Math.exp(i>126?(i-126)*.005:0));
 const data={qqq:market,prices:new Map([['A',stock]]),membership:market.map(()=>new Set(['A']))};
 const result=rank(data,138,126,138,1,new Set(),factors.marketAdjusted);
 assert.ok(Math.abs(result.picks[0].score-.06)<1e-12);
});

test('jump-trimmed momentum removes the five largest positive returns only',()=>{
 const prices=[1,2,4,8,16,32,64,48,96];
 const data={prices:new Map([['A',prices]]),membership:prices.map(()=>new Set(['A']))};
 const result=rank(data,7,0,7,1,new Set(),factors.trimFive);
 assert.ok(Math.abs(result.picks[0].score-Math.log(1.5))<1e-12);
});

test('balanced trim removes the five largest returns on each side',()=>{
 const moves=[.07,-.05,.04,-.07,.06,-.04,.05,-.06,.03,-.03,.02,-.01];
 const prices=[100];
 for(const move of moves)prices.push(prices.at(-1)*Math.exp(move));
 const data={prices:new Map([['A',prices]]),membership:prices.map(()=>new Set(['A']))};
 const last=prices.length-1;
 const result=rank(data,last,0,last,1,new Set(),factors.balancedTrim);
 assert.ok(Math.abs(result.picks[0].score-.01)<1e-12);
});

test('52-week high proximity uses only the last 252 closes and requires complete history',()=>{
 const prices=Array(254).fill(100);
 prices[0]=1000;
 prices[22]=125;
 prices[253]=2000;
 const data={prices:new Map([['A',prices]]),membership:prices.map(()=>new Set(['A']))};
 const score=()=>rank(data,252,0,252,1,new Set(),factors.highProximity).picks;
 assert.equal(score()[0].score,.8);
 prices[21]=null;
 assert.equal(score().length,0);
});

test('52-week high tiebreak uses prior month-end momentum only for equal scores',()=>{
 const line=(old,prior,high,signal)=>[old,...Array(249).fill(100),high,prior,signal,10000];
 const prices=new Map([['A',line(null,125,130,140)],['B',line(100,110,130,140)],
  ['C',line(100,120,130,140)],['D',line(50,130,150,140)]]);
 const membership=Array.from({length:254},()=>new Set(prices.keys()));
 const {picks}=rank({prices,membership},252,0,252,4,new Set(),factors.highMomentumTie,251);
 assert.deepEqual(picks.map(p=>p.ticker),['C','B','A','D']);
 const ranks=percentiles(picks.map(p=>p.score),picks.map(p=>p.tieBreak));
 assert.deepEqual(ranks,[1,2/3,1/3,0]);
});

test('momentum acceleration compares daily slopes of two halves for positive formation returns',()=>{
 const prices=new Map([['A',[100,100,100,110,125,140,500]],['B',[100,110,125,127,130,140,500]],
  ['C',[140,100,80,85,90,100,500]],['D',[100,100,null,110,125,140,500]]]);
 const membership=Array.from({length:7},()=>new Set(prices.keys()));
 const {picks}=rank({prices,membership},6,0,5,4,new Set(),factors.acceleration);
 assert.deepEqual(picks.map(p=>p.ticker),['A','B']);
 assert.ok(Math.abs(picks[0].score-Math.log(1.4)/3)<1e-12);
 assert.ok(picks[1].score<0);
});

test('return continuity includes flat days and uses positive formation return only as a tiebreak',()=>{
 const prices=new Map([['A',[100,105,105,104,110,500]],['B',[100,115,115,105,120,500]],
  ['C',[100,101,102,90,95,500]],['D',[100,101,null,105,120,500]],['E',[100,93,90,85,130,500]]]);
 const membership=Array.from({length:6},()=>new Set(prices.keys()));
 const {picks}=rank({prices,membership},5,0,4,5,new Set(),factors.returnContinuity);
 assert.deepEqual(picks.map(p=>p.ticker),['B','A','E']);
 assert.deepEqual(picks.map(p=>p.score),[.25,.25,-.5]);
});

test('stock and cash weights use signal-day breadth, volatility and position caps',()=>{
 const line=(drift,noise)=>Array.from({length:201},(_,i)=>100*Math.exp(drift*i+Math.sin(i)*noise));
 const prices=new Map([['A',line(.01,.001)],['B',line(.01,.02)],['C',line(-.01,.02)],['D',line(-.01,.02)]]);
 const membership=Array.from({length:201},()=>new Set(prices.keys()));
 const data={prices,membership};
 const picks=[{ticker:'A'},{ticker:'B'}];
 const allocation=stockCash(data,199,picks,4);
 assert.equal(allocation.budget,.5);
 assert.equal(allocation.weights.A,.15);
 assert.ok(allocation.weights.B>0&&allocation.weights.B<.10);
 assert.ok(allocation.weights.CASH>.75);
 prices.get('A')[200]=1e100;
 assert.deepEqual(stockCash(data,199,picks,4),allocation);
 prices.get('C')[0]=null;
 assert.equal(stockCash(data,199,picks,4).weights.CASH,1);
});

function fixture({missFill = false, missHold = false} = {}) {
 const prices = ['date,A,B,C'], benchmark = ['date,QQQ'];
 for (let month = 0; month < 16; month++) {
  for (const day of [2,20]) {
   const date = new Date(Date.UTC(2020,month,day)).toISOString().slice(0,10);
   const missing = (missFill && month===13 && day===2) || (missHold && month===13 && day===20);
   const a = missing ? '' : 100 + month;
   const b = month<12 ? 100 : 200;
   prices.push([date,a,b,120].join(','));
   benchmark.push(date+','+(100+month));
  }
 }
 return {prices:prices.join('\n'),benchmark:benchmark.join('\n'),members:'ticker\nA\nB',
  changes:'date,added_ticker,removed_ticker\n2021-02-02,B,C'};
}

const config = {count:1,costBps:10,from:'2021-01-01',to:'2021-03-31',trend:false};

test('ETF core is traded alongside picks without consuming a stock slot',()=>{
 const data=parseDataset(fixture());
 data.prices.set('QQQ',data.qqq);
 const {momentum}=runResearch(data,{...config,coreTicker:'QQQ',monthlyLedger:true});
 assert.equal(momentum.signals[0].allocation.weights.QQQ,.5);
 assert.equal(momentum.signals[0].allocation.weights.A,.5);
 assert.ok(Math.abs(momentum.history[0].weights.QQQ-.5)<1e-12);
 assert.ok(Math.abs(momentum.history[0].weights.A-.5)<1e-12);
 assert.ok(momentum.history[0].nav<1);
});

test('workflow sizing uses historical breadth and preserves the core ETF when signals disagree',()=>{
 const rising=Array.from({length:51},(_,index)=>100+index);
 const data={membership:Array.from({length:51},()=>new Set(['A','B'])),
  prices:new Map([['A',rising],['B',rising.toReversed()]])};
 const states={'MA45周 ±1%':0,'MA225 ±1%':1};
 const observed=workflowObservation(data,49,states);
 assert.equal(observed.breadth,.5);
 rising[50]=1;
 assert.deepEqual(workflowObservation(data,49,states),observed);
 data.prices.get('B')[25]=null;
 assert.equal(workflowSizing(workflowObservation(data,49,states),false).budget,.25);
 const replay=parseDataset(fixture());
 replay.prices.set('QQQ',replay.qqq);
 const {momentum}=runResearch(replay,{...config,coreTicker:'QQQ',
  satelliteAllocation:signal=>{
   assert.ok(replay.dates[signal].endsWith('-20'));
   return workflowSizing(observed,true);
  }});
 assert.deepEqual(momentum.signals[0].allocation.weights,{A:.25,QQQ:.5,CASH:.25});
});

test('market timing uses the prior close and does not use an execution-day state',()=>{
 const states=new Map([['2021-02-02',true],['2021-02-20',true]]);
 const {momentum}=runResearch(parseDataset(fixture()),{...config,marketStates:states});
 assert.equal(momentum.signals[0].riskOn,false);
 assert.equal(momentum.history[0].nav,1);
 assert.equal(momentum.signals[1].riskOn,true);
 assert.equal(momentum.events[0].date,momentum.signals[1].executionDate);
});

test('membership applies on its effective date, selection waits until the next close',()=>{
 const data = parseDataset(fixture());
 const before = data.dates.indexOf('2021-01-20'), effective = before+1;
 assert.deepEqual([...data.membership[before]].sort(),['A','C']);
 assert.deepEqual([...data.membership[effective]].sort(),['A','B']);
 const {momentum,classic} = runResearch(data,config);
 assert.equal(momentum.signals[0].signalDate,'2021-01-20');
 assert.equal(momentum.signals[0].executionDate,'2021-02-02');
 assert.equal(momentum.events[0].ticker,'A');
 assert.equal(momentum.events[0].type,'买入');
 assert.ok(Math.abs(momentum.history[0].nav-1/1.001)<1e-10);
 assert.equal(momentum.history[0].qqq,1);
 assert.deepEqual(momentum.history.map(day=>day.date),classic.history.map(day=>day.date));
});

test('execution gap leaves cash, a short held gap keeps the last mark and the stress case writes it off',()=>{
 const missingFill = runResearch(parseDataset(fixture({missFill:true})),config).momentum;
 assert.equal(missingFill.events[0].type,'未成交');
 assert.equal(missingFill.history[0].nav,1);
 const held = runResearch(parseDataset(fixture({missHold:true})),config).momentum;
 assert.equal(held.events[1].type,'停牌沿用末价');
 assert.equal(held.history[1].nav,held.history[0].nav);
 const gap = runResearch(parseDataset(fixture({missHold:true})),{...config,missingMark:'zero'}).momentum;
 assert.equal(gap.events[1].type,'缺价减记');
 assert.equal(gap.events[1].ticker,'A');
 assert.equal(gap.history[1].nav,0);
 assert.equal(gap.stats.drawdown,1);
});

test('data import rejects a benchmark gap',()=>{
 const input = fixture();
 input.benchmark = input.benchmark.replace('2020-01-02,100','2020-01-02,');
 assert.throws(()=>parseDataset(input),/基准不得缺价/);
});

test('a signal-day winner removed at execution is recorded without buying a substitute',()=>{
 const data=parseDataset(fixture());
 const execution=data.dates.indexOf('2021-02-02');
 data.membership[execution]=new Set(['B','C']);
 const {momentum}=runResearch(data,config);
 assert.equal(momentum.signals[0].picks[0].ticker,'A');
 assert.equal(momentum.events[0].type,'调出指数未买入');
 assert.equal(momentum.history[0].nav,1);
});

test('walk-forward audit is unchanged when prices after its signal are replaced',()=>{
 const dates=Array.from({length:1650},(_,i)=>new Date(Date.UTC(2016,0,i+1)).toISOString().slice(0,10));
 const trend=(s,f)=>dates.map((_,i)=>100*Math.exp(i*s+Math.sin(i*f)*.05));
 const data={dates,qqq:trend(.0002,.11),prices:new Map([['A',trend(.0003,.07)],['B',trend(.0004,.02)]]),
  membership:dates.map(()=>new Set(['A','B']))};
 const parameters={...config,from:dates[0],to:dates.at(-1),mine:true};
 const baseline=runResearch(data,parameters).mining;
 const audit=baseline.audit[0];
 for(let i=dates.indexOf(audit.date)+1;i<dates.length;i++)data.prices.get('A')[i]*=1.2;
 assert.deepEqual(runResearch(data,parameters).mining.audit[0],audit);
 assert.equal(baseline.account.history[0].date,audit.execution);
});

// Daily panel: A leads, B is flat. Trading starts in 2021 after a year of history.
function daily(change=()=>{}){
 const dates=[];
 for(let d=Date.UTC(2020,0,1);d<Date.UTC(2021,4,1);d+=86400000)
  if(![0,6].includes(new Date(d).getUTCDay()))dates.push(new Date(d).toISOString().slice(0,10));
 const A=dates.map((_,i)=>100+i),B=dates.map((_,i)=>100+i/100),C=dates.map((_,i)=>100+i/200);
 const data={dates,qqq:dates.map(()=>100),prices:new Map([['A',A],['B',B],['C',C]]),membership:dates.map(()=>new Set(['A','B','C']))};
 change(data,date=>dates.findIndex(d=>d>=date));
 return data;
}
const span={count:2,costBps:0,from:'2021-01-01',to:'2021-04-30',monthlyLedger:true};

test('a series that ends is settled once at its last close after ten sessions',()=>{
 let stop;
 const data=daily(({prices},at)=>{stop=at('2021-02-10');prices.get('A').fill(NaN,stop);});
 const {events,history}=runResearch(data,span).momentum;
 const ended=events.filter(e=>e.ticker==='A'&&e.date>=data.dates[stop]);
 assert.deepEqual(ended.map(e=>[e.date,e.type]),[[data.dates[stop],'停牌沿用末价'],[data.dates[stop+10],'退市末价结算']]);
 const nav=date=>history.find(d=>d.date===date).nav;
 assert.ok(nav(data.dates[stop+10])>=nav(data.dates[stop-1]));
 assert.ok(!('A' in history.at(-1).weights));
});

test('a resumed quote replaces the carried mark, including a collapse',()=>{
 let stop;
 const data=daily(({prices},at)=>{stop=at('2021-02-10');prices.get('A').fill(NaN,stop,stop+7);prices.get('A').fill(.4,stop+7);});
 const {history,events}=runResearch(data,span).momentum;
 const day=i=>history.find(d=>d.date===data.dates[i]);
 assert.ok(Math.abs(day(stop+6).nav/day(stop-1).nav-1)<.01);
 assert.ok(day(stop+7).nav<.55*day(stop-1).nav);
 assert.ok(!events.some(e=>e.type==='缺价减记'||e.type==='退市末价结算'));
});

test('a suspended holding is not traded at a rebalance and later picks share the rest',()=>{
 let rebalance;
 const data=daily(({prices},at)=>{rebalance=at('2021-03-01');prices.get('A').fill(NaN,rebalance-3,rebalance+3);});
 const {events,history}=runResearch(data,span).momentum;
 assert.ok(!events.some(e=>e.date===data.dates[rebalance]&&e.ticker==='A'&&['买入','卖出'].includes(e.type)));
 for(const day of history.filter(d=>d.weights)){
  assert.ok(Math.abs(Object.values(day.weights).reduce((a,b)=>a+b,0)-1)<1e-9);
  assert.ok(day.weights.CASH>-1e-12);
 }
});

test('valuation never depends on later closes',()=>{
 const series=[100,101,...Array(12).fill(NaN),300];
 for(let i=0;i<series.length-1;i++)assert.deepEqual(quoteAt(series,i),quoteAt(series.slice(0,i+1),i));
 assert.equal(quoteAt(series,11).state,'suspended');
 assert.equal(quoteAt(series,12).state,'settled');
 assert.equal(quoteAt([100,90,30,...Array(11).fill(NaN)],13).state,'writeoff');
 assert.equal(quoteAt([NaN,NaN],1).state,'none');
});

test('12-7 momentum scores only the earlier half year and needs 95% of closes up to the signal',()=>{
 const {start,skip,researchOnly}=factors.intermediate;
 assert.deepEqual([start,skip,researchOnly],[12,6,true]);
 // Thirteen month ends, ten sessions apart. The signal is the last one.
 const ends=Array.from({length:13},(_,i)=>i*10),signal=ends.at(-1);
 const from=ends.at(-1-start),to=ends.at(-1-skip);
 assert.deepEqual([from,to],[0,60]);
 const path=(middle,last)=>Array.from({length:signal+1},(_,i)=>i<=to?100+(middle-100)*i/to:middle+(last-middle)*(i-to)/(signal-to));
 const score=(prices,members=[...prices.keys()])=>Object.fromEntries(rank({prices,membership:Array(signal+1).fill(new Set(members))},
  signal,from,to,10,new Set(),factors.intermediate).picks.map(p=>[p.ticker,p.score]));
 // A rose early and then halved, B did all its rising in the last six months.
 const prices=new Map([['A',path(150,75)],['B',path(110,400)]]);
 const scores=score(prices);
 assert.deepEqual(Object.keys(scores),['A','B']);
 assert.ok(Math.abs(scores.A-.5)<1e-12&&Math.abs(scores.B-.1)<1e-12);
 // Later closes never change the score.
 prices.set('A',prices.get('A').map((p,i)=>i>to?p*3:p));
 assert.deepEqual(score(prices),scores);
 const without=(...days)=>new Map([['A',path(150,75).map((p,i)=>days.includes(i)?NaN:p)]]);
 for(const day of [from,to,signal])assert.deepEqual(score(without(day)),{},'endpoint '+day);
 const recent=n=>Array.from({length:n},(_,i)=>to+1+i);
 assert.deepEqual(Object.keys(score(without(...recent(6)))),['A']);
 assert.deepEqual(score(without(...recent(7))),{});
});
