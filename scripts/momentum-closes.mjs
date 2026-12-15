import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {setTimeout as wait} from 'node:timers/promises';
import symbols from '../data/momentum-symbols.json' with {type:'json'};
import {anchor,closedDay,validateCloses} from '../public/momentum-prices.mjs';

// Last three traded closes (Nov 27, Nov 30, Dec 1). TECH's last bar is absent
// from kline, verified against Longbridge's final quote and
// https://stockanalysis.com/stocks/tech/history/ . Never synthesize later bars.
const retired=new Map([['AES',[15.03,15.03,15.04]],['TECH',[72.82,72.88,72.99]]]);

export function closeColumn(rows,dates,ticker){
 const closes=new Map();
 for(const row of rows){
  if(!/^\d{4}-\d\d-\d\dT0[45]:00:00Z$/.test(row.time))throw Error(ticker+' 非日线时间戳');
  const day=row.time.slice(0,10);
  if(closes.has(day))throw Error(ticker+' 重复交易日 '+day);
  closes.set(day,Number(row.close));
 }
 return dates.map(day=>{
  const value=closes.get(day);
  if(!Number.isFinite(value)||value<=0)throw Error(ticker+' 缺少收盘价 '+day);
  return value;
 });
}

export async function publishCloses(config,readBars){
 const endpoint='https://ashare.date/api/longbridge/momentum';
 const end=closedDay(Date.now()-15*60000);
 const current=await fetch(endpoint,{signal:AbortSignal.timeout(12000)});
 if(current.ok&&(await current.json()).daily?.dates?.at(-1)>=end)return end;
 if(!current.ok&&current.status!==503)throw Error('读取日线 HTTP '+current.status);
 const cli=async args=>{
  const {stdout}=await promisify(execFile)(config.cli,[...args,'--format','json'],{
   windowsHide:true,timeout:18000,maxBuffer:2000000,
  });
  return JSON.parse(stdout);
 };
 const calendar=await cli(['trading','days','US','--start',anchor,'--end',end]);
 const dates=[...calendar.trading_days,...calendar.half_trading_days].sort();
 if(dates.at(-1)!==end)throw Error('长桥日历尚未确认 '+end);
 const prices={};
 const load=readBars??(ticker=>cli(['kline',ticker.replace('-','.')+'.US','--period','day',
   '--adjust','forward','--count',String(dates.length+3)]));
 // This runs independently of the minute collector. Publish only complete panels.
 const missing=[];
 for(const ticker of symbols){
  if(retired.has(ticker)){
   prices[ticker]=dates.map((_,i)=>retired.get(ticker)[i]??null);
   continue;
  }
  try {prices[ticker]=closeColumn(await load(ticker),dates,ticker);}
  catch(error){missing.push(ticker);console.warn(error.message);}
  if(!readBars)await wait(150);
 }
 for(const ticker of missing){
  prices[ticker]=closeColumn(await load(ticker),dates,ticker);
  if(!readBars)await wait(300);
 }
 const daily={dates,prices,observedAt:Date.now()};
 validateCloses(daily,Date.now(),symbols);
 const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json',
  Authorization:'Bearer '+config.ingestKey},body:JSON.stringify(daily),signal:AbortSignal.timeout(25000)});
 if(!response.ok)throw Error('日线上传 HTTP '+response.status);
 console.log('Momentum closes '+end+' · '+symbols.length+' symbols');
 return end;
}

export function dailyCollector(config){
 let running=false,attempt=0,published='';
 return ()=>{
  const now=Date.now();
  if(running||now-attempt<20*60000||published===closedDay(now-15*60000))return;
  running=true;attempt=now;
  publishCloses(config).then(date=>{published=date;attempt=0;})
   .catch(e=>console.error('Momentum closes: '+e.message)).finally(()=>{running=false;});
 };
}
