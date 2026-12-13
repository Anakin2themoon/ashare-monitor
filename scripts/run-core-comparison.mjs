import {writeFile,rename} from 'node:fs/promises';
import {runResearch} from '../public/ndx-research.mjs';
import {summarize} from '../public/t1-replay.mjs';
import assert from 'node:assert/strict';
import {monthlyLedger} from './monthly-ledger.mjs';
import {workflowObservation,workflowSizing} from './workflow-allocation.mjs';

function recent(account,from){
 const index=account.history.findIndex(day=>day.date>=from);
 const history=account.history.slice(index);
 const prior=account.history[index-1];
 const nav=history.map(day=>day.nav/prior.nav);
 const benchmark=history.map(day=>day.qqq/prior.qqq);
 return {from:history[0].date,to:history.at(-1).date,...summarize(nav),benchmark:summarize(benchmark)};
}

export async function runCoreComparison(pool,data,baselines,marketStates){
 const coreTicker=pool==='sp500'?'SPY':'QQQ';
 const observations=new Map();
 const satelliteAllocation=useTrend=>signal=>{
  if(!observations.has(signal))observations.set(signal,workflowObservation(data,signal,marketStates[data.dates[signal]]));
  return workflowSizing(observations.get(signal),useTrend);
 };
 const variants=[
  {key:'coreMomentum',label:coreTicker+' 50%／12−1 动量十股 50%',factor:'momentum',count:10},
  {key:'coreTrim',label:coreTicker+' 50%／剔除跳涨二十股 50%',factor:'trimFive',count:20},
  {key:'coreCash25',label:coreTicker+' 50%／动量十股 25%／现金 25%',factor:'momentum',count:10,satelliteAllocation:()=>({budget:.25})},
  {key:'workflowBreadth',label:coreTicker+' 50%／动量十股 · 宽度仓位',factor:'momentum',count:10,satelliteAllocation:satelliteAllocation(false)},
  {key:'workflowTrend',label:coreTicker+' 50%／动量十股 · 趋势与宽度仓位',factor:'momentum',count:10,satelliteAllocation:satelliteAllocation(true)},
 ];
 const coreData={...data,prices:new Map(data.prices).set(coreTicker,data.qqq)};
 const summaries={};
 const ledgers=[];
 const periods=['2010-01-01','2020-01-01','2023-01-01'];
 const compare=(account,year)=>year===periods[0]?account.stats:recent(account,year);
 const metrics=account=>Object.fromEntries(periods.map(year=>[year,compare(account,year)]));
 summaries.momentum={label:'12−1 动量十股',baseline:metrics(baselines.momentum)};
 const grossMomentum=monthlyLedger(runResearch(data,{from:periods[0],to:data.dates.at(-1),
  count:10,costBps:0,monthlyLedger:true}).momentum,10);
 for(const {key,label,factor,count,satelliteAllocation} of variants){
  const replay=(costBps,extra={})=>runResearch(coreData,{from:'2010-01-01',to:data.dates.at(-1),
   count,costBps,coreTicker,satelliteAllocation,fixedFactors:[factor],...extra}).research[factor];
  const account=replay(10,{monthlyLedger:true});
  let attribution;
  if(key==='workflowBreadth'||key==='workflowTrend'){
   const gross=monthlyLedger(replay(0,{monthlyLedger:true}),count);
   attribution=gross.map((row,i)=>{
    const full=grossMomentum[i];
    assert.equal(row.month,full.month);
    assert.deepEqual(row.picks.filter(ticker=>ticker!==coreTicker),full.picks,
     'Allocation comparison must hold the stock selection fixed in '+row.month);
    assert.deepEqual(account.signals[i].picks.map(pick=>pick.ticker),row.picks);
    return {month:row.month,fullReturn:full.ret,grossReturn:row.ret};
   });
  }
  ledgers.push({key,label,count,account,attribution});
  summaries[key]={label,baseline:metrics(account),cost30:metrics(replay(30)),proxy:metrics(replay(10,{missingMark:'cash-at-last'}))};
 }
 const target=new URL('../public/factor-lab/monthly/'+pool+'-comparison.json',import.meta.url);
 const temp=new URL(target.href+'.tmp');
 await writeFile(temp,JSON.stringify(summaries));await rename(temp,target);
 return ledgers;
}
