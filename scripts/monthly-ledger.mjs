import assert from 'node:assert/strict';
import {mkdir,rename,writeFile} from 'node:fs/promises';
import {factors} from '../public/ndx-research.mjs';
import {allocationLabel} from '../public/stock-cash.mjs';

import {monthlyLedger} from '../public/momentum-ledger.mjs';
import {stockTape,stockBreakdown} from '../public/monthly-stocks.mjs';
export {monthlyLedger};
export async function publishMonthlyLedger(pool,result,count,stockCash,equal,experiments=[],data){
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
 const accounts={...result.research,adaptive:result.adaptive,stockCash,stockCashEqual:equal};
 for(const {key,account} of experiments)accounts[key]=account;
 const core=pool==='sp500'?'SPY':'QQQ';
 const tape=stockTape({...data,prices:new Map(data.prices).set(core,data.qqq)},accounts);
 for(const [key,{months}] of Object.entries(strategies)){
  months.forEach((row,i)=>stockBreakdown(row,months[i-1],tape,key));
 }
 const prices=new URL(pool+'-stocks.json',dir),scratch=new URL(prices.href+'.tmp');
 await writeFile(scratch,JSON.stringify(tape));await rename(scratch,prices);
 const target=new URL(pool+'.json',dir),tmp=new URL(pool+'.'+process.pid+'.tmp',dir);
 await writeFile(tmp,JSON.stringify(strategies));await rename(tmp,target);
}
