import assert from 'node:assert/strict';
import {mkdir,rename,writeFile} from 'node:fs/promises';
import {factors} from '../public/ndx-research.mjs';
import {allocationLabel} from '../public/stock-cash.mjs';

export function monthlyLedger(account,count){
 const months=[],signals=new Map(account.signals.map(s=>[s.executionDate,s]));
 let previous=1,previousBenchmark=1,peak=1,monthPeak=1,dd=0,product=1,current;
 for(const day of account.history){
  const month=day.date.slice(0,7);
  if(current?.month!==month){
   const signal=signals.get(day.date);
   assert.ok(signal&&day.weights,'Missing monthly execution record '+day.date);
   current={month,signal:signal.signalDate,execution:day.date,startNav:previous,factor:signal.factor,
    picks:signal.picks.map(p=>p.ticker),targetWeight:1/count,allocation:signal.allocation,opening:day.weights};
   months.push(current);monthPeak=previous;dd=0;
   current.startBenchmark=previousBenchmark;
  }
  monthPeak=Math.max(monthPeak,day.nav);peak=Math.max(peak,day.nav);
  dd=Math.max(dd,1-day.nav/monthPeak);
  Object.assign(current,{end:day.date,nav:day.nav,ret:day.nav/current.startNav-1,
   benchmark:day.qqq/current.startBenchmark-1,drawdown:dd,underwater:1-day.nav/peak});
  if(day.weights)current.closing=day.weights;
  previous=day.nav;previousBenchmark=day.qqq;
 }
 for(const row of months){
  product*=1+row.ret;
  assert.ok(Math.abs(product-row.nav)<1e-9*Math.max(1,row.nav),'Monthly return reconciliation');
  for(const weights of [row.opening,row.closing]){
   assert.ok(Math.abs(Object.values(weights).reduce((a,b)=>a+b,0)-1)<1e-8,'Weight reconciliation');
  }
 }
 return months;
}
export async function publishMonthlyLedger(pool,result,count,stockCash,equal,experiments=[]){
 const strategies={};
 for(const [key,account] of Object.entries({...result.research,adaptive:result.adaptive})){
  strategies[key]={label:factors[key]?.label??'年度滚动筛选',months:monthlyLedger(account,count)};
 }
 strategies.stockCash={label:allocationLabel,months:monthlyLedger(stockCash,count)};
 strategies.stockCashEqual={label:'12−1 动量 · 动态股现／股票等权',months:monthlyLedger(equal,count)};
 for(const {key,label,account,count,attribution} of experiments){
  const months=monthlyLedger(account,count);
  if(attribution)months.forEach((row,index)=>{
   const {month,fullReturn,grossReturn}=attribution[index];
   assert.equal(row.month,month);
   row.attribution={fullReturn,grossReturn,selection:fullReturn-row.benchmark,
    allocation:grossReturn-fullReturn,fees:row.ret-grossReturn};
  });
  strategies[key]={label,months};
 }
 const dir=new URL('../public/factor-lab/monthly/',import.meta.url);
 await mkdir(dir,{recursive:true});
 const target=new URL(pool+'.json',dir),tmp=new URL(pool+'.'+process.pid+'.tmp',dir);
 await writeFile(tmp,JSON.stringify(strategies));await rename(tmp,target);
}
