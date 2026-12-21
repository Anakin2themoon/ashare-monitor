import {reviewedMembers,reviewedPrices} from './weekly-actions.mjs';
import {readFile,writeFile,rename} from 'node:fs/promises';
import {gunzipSync} from 'node:zlib';
import {rank,factors} from '../public/ndx-research.mjs';
import {files,parseDataset} from '../public/ndx-data.mjs';
import {monthlyWindows} from '../public/monthly-calendar.mjs';
import {portfolioQuotes} from '../lib/portfolio-quotes.mjs';
import {stockCash,allocationLabel} from '../public/stock-cash.mjs';

const native=parseDataset(Object.fromEntries(await Promise.all(Object.entries(files).map(async([k,file])=>
 [k,await readFile('outputs/momentum-data/'+file,'utf8')]))));
const windows=monthlyWindows(), pools={};
const nativeDate=new Map(native.dates.map((d,i)=>[d,i]));
const rule=factors.momentum;
for(const pool of ['sp500','ndx100']){
 const bundle=JSON.parse(gunzipSync(await readFile('outputs/long-horizon/'+pool+'.json.gz')));
 const {dates,issuers}=bundle;
 const last=dates.at(-1), membersAsOf=pool==='ndx100'&&native.dates.at(-1)<last?native.dates.at(-1):last;
 const membership=bundle.membership.map((row,i)=>{
  if(pool==='ndx100'&&dates[i]>=native.dates[0]){
   const j=nativeDate.get(dates[i])??(dates[i]>native.dates.at(-1)?native.dates.length-1:null);
   if(j!=null)return reviewedMembers(dates[i],native.membership[j]);
  }
  return new Set(row);
 });
 const prices=new Map(Object.entries(bundle.prices));
 // Recent Nasdaq members can have native history missing from the longer panel.
 // Extend only eligibility marks after the native cutoff. The skipped month
 // means these marks are never used as score endpoints for this signal.
 if(pool==='ndx100'){
  const short=[];
  for(const ticker of membership.at(-1)){
   const nativePrices=native.prices.get(ticker);
   if(prices.get(ticker)?.at(-1)||!nativePrices?.at(-1))continue;
   const series=dates.map(d=>nativePrices[nativeDate.get(d)]||null);
   prices.set(ticker,series);
   short.push(ticker);
  }
  for(let i=0;i<short.length;i+=10){
   const batch=short.slice(i,i+10);
   const quotes=await portfolioQuotes(batch.join(','));
   await Promise.all(batch.map(async t=>{
    if(!quotes[t]||last<=native.dates.at(-1))return;
    const symbol='us'+quotes[t].symbol;
    const url='https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param='+[symbol,'day',native.dates.at(-1),last,320,'qfq'].join(',');
    const response=await fetch(url,{signal:AbortSignal.timeout(10000)});
    if(!response.ok)throw Error('补充日线失败 '+t);
    const data=(await response.json()).data?.[symbol];
    const bars=data?.qfqday??data?.day??[];
    const anchor=bars.find(row=>row[0]===native.dates.at(-1));
    if(!anchor||!(anchor[2]>0))return;
    for(const [date,,close] of bars){
     if(date<=native.dates.at(-1)||!(close>0))continue;
     const day=dates.indexOf(date);
     if(day>=0)prices.get(t)[day]=native.prices.get(t).at(-1)*close/anchor[2];
    }
   }));
  }
 }
 const data={dates,issuers,membership,prices,qqq:bundle.benchmark,universe:pool.toUpperCase()};
 reviewedPrices(data);
 const months=windows.filter(w=>w.signal<=last).slice(-12).map(w=>{
  const signal=dates.indexOf(w.signal);
  if(signal<0)throw Error(pool+' 缺少月末 '+w.signal);
  const ends=dates.flatMap((d,i)=>i<=signal&&(i===signal||dates[i+1]?.slice(0,7)!==d.slice(0,7))?[i]:[]);
  const {picks,members,coverage}=rank(data,signal,ends.at(-13),ends.at(-2),10,new Set(),rule);
  if(picks.length!==10)throw Error(pool+' 选股数量不足');
  const allocation=stockCash(data,signal,picks,10);
  return {...w,members,coverage,membersAsOf:w.signal<membersAsOf?w.signal:membersAsOf,allocation,
   targets:picks.map(({ticker,score})=>({ticker,score,weight:allocation.weights[ticker]??0}))};
 });
 pools[pool]={months};
}
const output='public/factor-lab/monthly-targets.json';
const temp=output+'.'+process.pid+'.tmp';
await writeFile(temp,JSON.stringify({factor:allocationLabel,pools}));
await rename(temp,output);
