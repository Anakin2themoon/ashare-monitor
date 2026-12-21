import {reviewedPrices} from './weekly-actions.mjs';
import {readFile,writeFile,rename} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {gunzipSync} from 'node:zlib';
import {runResearch} from '../public/ndx-research.mjs';

const bundle=JSON.parse(gunzipSync(await readFile('outputs/long-horizon/sp500.json.gz')));
const data={dates:bundle.dates,qqq:bundle.benchmark,membership:bundle.membership.map(row=>new Set(row)),
 prices:new Map(Object.entries(bundle.prices)),issuers:bundle.issuers,universe:'SP500'};
 reviewedPrices(data);
const split=JSON.parse(await readFile('docs/factor-experiments/sndk-2026-11-split.json'));
const sndk=data.prices.get(split.ticker).slice();
const anchor=sndk[data.dates.indexOf(split.anchor.date)];
assert.ok(Math.abs(anchor/(split.anchor.close/split.ratio)-1)<.001,'Split price basis does not match');
for(const [date,close] of Object.entries(split.postSplit)){
 const i=data.dates.indexOf(date);
 if(i>=0&&sndk[i]==null)sndk[i]=close;
}
const splitData={...data,prices:new Map(data.prices).set(split.ticker,sndk)};
const strategies={
 momentum:{label:'12−1 动量 · 十股',factor:'momentum',count:10},
 stockCash:{label:'12−1 动量 · 动态股现',factor:'momentum',count:10,stockCash:true},
 stockCashEqual:{label:'12−1 动量 · 动态股现／股票等权',factor:'momentum',count:10,stockCash:'equal'},
 trimBreadth:{label:'剔除跳涨 · 二十股',factor:'trimFive',count:20},
 momentum20:{label:'12−1 动量 · 二十股',factor:'momentum',count:20},
};

function analyze(history){
 const months=[];
 let nav=1,benchmark=1;
 for(let i=0;i<history.length;){
  const month=history[i].date.slice(0,7),first=i;
  while(i<history.length&&history[i].date.startsWith(month))i++;
  const end=history[i-1];
  const row={month,ret:end.nav/nav-1,benchmark:end.qqq/benchmark-1,cash:0,fees:0,missing:0,stocks:0,tickers:[],events:[]};
  const tickers=new Map();
  for(const day of history.slice(first,i)){
   // Difference of two compounded returns, expressed as weighted daily differences.
   const scale=end.qqq/day.qqq/nav;
   const a=day.attribution;
   row.cash+=a.cash*scale;
   row.fees+=a.fees*scale;
   for(const [ticker,pnl] of Object.entries(a.stocks))tickers.set(ticker,(tickers.get(ticker)??0)+pnl*scale);
   for(const {ticker,loss} of a.missing){
    row.missing+=loss*scale;
    row.events.push({ticker,date:day.date,impact:loss*scale});
   }
  }
  row.tickers=[...tickers].sort((a,b)=>a[1]-b[1]);
  row.stocks=row.tickers.reduce((total,[,pnl])=>total+pnl,0);
  assert.ok(Math.abs(row.ret-row.benchmark-row.cash-row.fees-row.missing-row.stocks)<1e-10,'Attribution mismatch '+month);
  months.push(row);
  nav=end.nav;benchmark=end.qqq;
 }
 return months;
}

const results={};
const publishedLedger=JSON.parse(await readFile('public/factor-lab/monthly/sp500.json'));
for(const [key,{label,factor,...variant}] of Object.entries(strategies)){
 const config={...variant,from:'2010-01-01',to:data.dates.at(-1),costBps:10,attribution:true,fixedFactors:[factor]};
 const main=runResearch(data,config).research[factor];
 const proxy=runResearch(data,{...config,missingMark:'cash-at-last'}).research[factor];
 const repaired=runResearch(splitData,config).research[factor];
 const months=analyze(main.history),proxyMonths=analyze(proxy.history),repairedMonths=analyze(repaired.history);
 const published=publishedLedger[key]?.months;
 for(const [i,row] of months.entries()){
  if(published){
   assert.equal(row.month,published[i].month);
   assert.ok(Math.abs(row.ret-published[i].ret)<1e-10);
  }
  row.proxyRet=proxyMonths[i].ret;
  row.splitRet=repairedMonths[i].ret;
 }
 results[key]={label,months,main:main.stats,proxy:proxy.stats,split:repaired.stats};
}
const target='public/factor-lab/spy-attribution.json';
await writeFile(target+'.tmp',JSON.stringify(results));
await rename(target+'.tmp',target);
