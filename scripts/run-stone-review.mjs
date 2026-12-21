import {reviewedMembers,reviewedPrices} from './weekly-actions.mjs';
import {readFile,writeFile,rename} from 'node:fs/promises';
import {gunzipSync} from 'node:zlib';
import {runResearch} from '../public/ndx-research.mjs';
import {summarize} from '../public/t1-replay.mjs';
import {files,parseDataset} from '../public/ndx-data.mjs';

const dir='outputs/long-horizon/';
const {records,standalone,peaks}=JSON.parse(await readFile(dir+'stone-states.json'));
const studies=JSON.parse(await readFile(dir+'results.json'));
const native=parseDataset(Object.fromEntries(await Promise.all(Object.entries(files).map(async([k,v])=>[k,await readFile('outputs/momentum-data/'+v,'utf8')]))));
const members=new Map(native.dates.map((d,i)=>[d,native.membership[i]]));
const pct=n=>(n*100).toFixed(2)+'%';
const text=['# STONED TRADER 动量实验明细','','每池持有 12−1 动量前十名。逐日计算环境状态，月末读取，下一交易日收盘调仓，关闭状态持有现金。价格采用复权 ETF 代理。所有横向比较共用同池股票、费用及月度执行器。',''];
for(const [pool,bench] of [['sp500','SPY'],['ndx100','QQQ']]){
 const b=JSON.parse(gunzipSync(await readFile(dir+pool+'.json.gz')));
 const data={dates:b.dates,qqq:b.benchmark,universe:pool.toUpperCase(),issuers:b.issuers,
  membership:b.membership.map((row,i)=>pool==='ndx100'&&members.has(b.dates[i])?reviewedMembers(b.dates[i],members.get(b.dates[i])):new Set(row)),
  prices:new Map(Object.entries(b.prices))};
 reviewedPrices(data);
 const states=records[bench];
 const names=Object.keys(Object.values(states).at(-1));
 const breadthNames=['宽度 MA50 ≥50%','宽度 MA200 ≥50%'];
 let latestBreadth;
 const lowBreadth=new Map();
 for(let i=200;i<data.dates.length;i++){
  const date=data.dates[i], row=states[date];
  if(!row)continue;
  latestBreadth=[];
  for(const [k,n] of [50,200].entries()){
   let valid=0,above=0;
   for(const ticker of data.membership[i]){
    const a=data.prices.get(ticker)?.slice(i-n+1,i+1);
    if(!a||a.some(x=>!(x>0)))continue;
    valid++;
    if(a.at(-1)>a.reduce((x,y)=>x+y,0)/n)above++;
   }
   row[breadthNames[k]]=valid?Number(above/valid>=.5):null;
   if(n===50&&valid)lowBreadth.set(date,above/valid<.30);
   latestBreadth.push(n+' 日 '+above+'/'+valid+'（'+pct(above/valid)+'）');
  }
 }
 const lastSignal=Object.values(states).at(-1);
 const currentState=names.slice(0,3).map(n=>n+' '+(lastSignal[n]===1?'持有':lastSignal[n]===0?'现金':'缺失')).join('，');
 text.push('## '+pool.toUpperCase()+' / '+bench,'','回放 2010-01-04 至 '+b.dates.at(-1)+'。最近收盘状态：'+currentState+'。最后一期可计算宽度为 '+latestBreadth.join('，')+'。','',
 '| 月末持仓条件 | 10 bp 净年化 | 30 bp 净年化 | 日频最大回撤 | 月末最大回撤 | 持股信号月 / 总月 |','|---|---:|---:|---:|---:|---:|');
 for(const name of ['固定动量',...names,...breadthNames]){
  const gate=name==='固定动量'?undefined:new Map(Object.entries(states).filter(([,s])=>s[name]!=null).map(([d,s])=>[d,s[name]===1]));
  const metrics=[];
  let account;
  for(const costBps of [10,30]){
   const result=runResearch(data,{count:10,from:'2010-01-01',to:b.dates.at(-1),costBps,marketStates:gate});
   metrics.push(result.momentum.stats.annualReturn);
   if(costBps===10)account=result.momentum;
  }
  if(gate&&account.signals.some(s=>!gate.has(s.signalDate)))throw Error('信号未覆盖 '+pool+' '+name);
  const ends=account.history.filter((d,i)=>d.date.slice(0,7)!==account.history[i+1]?.date.slice(0,7));
  text.push('| '+[name,...metrics.map(pct),pct(account.stats.drawdown),pct(summarize(ends.map(d=>d.nav)).drawdown),account.signals.filter(s=>s.riskOn).length+' / '+account.signals.length].join(' | ')+' |');
 }
 const r=studies[pool];
 text.push('','50 日宽度低于 30% 的条件检验。用当期历史成分计算，按当时的 45 周牛熊状态分组，统计下一次执行收盘至再下次执行收盘的 ETF 收益。','',
  '| 周线环境 | 月份数 | 后一持有月平均 ETF 收益 | 同环境全部月份均值 |','|---|---:|---:|---:|');
 const entries=data.dates.flatMap((date,i)=>i&&date.slice(0,7)!==data.dates[i-1].slice(0,7)&&date>='2010-01-01'?[i]:[]);
 for(const bull of [0,1]){
  const all=[],low=[];
  for(let j=0;j<entries.length-1;j++){
   const i=entries[j], date=data.dates[i-1];
   if(states[date]?.['MA45周 ±1%']!==bull||!lowBreadth.has(date))continue;
   const ret=data.qqq[entries[j+1]]/data.qqq[i]-1;
   all.push(ret);if(lowBreadth.get(date))low.push(ret);
  }
  const avg=a=>a.length?pct(a.reduce((x,y)=>x+y,0)/a.length):'—';
  text.push('| '+[bull?'牛':'熊',low.length,avg(low),avg(all)].join(' | ')+' |');
 }
 text.push('','ETF 同期年化 '+pct(r.cases.baseline.benchmark.annualReturn)+'。','',
 '| 横截面推广 | 早期月份 / Rank IC | 2010 后 Rank IC | 10 bp 年化 | 30 bp 年化 | 日频最大回撤 | 缺价次数 |','|---|---:|---:|---:|---:|---:|---:|');
 for(const [key,label] of [['ma225gap','价格 / MA225 − 1'],['ma5to30','MA5 / MA30 − 1']]){
  const a=r.cases.baseline[key],early=r.research.find(x=>x.factor===key),later=r.after2010.find(x=>x.factor===key);
  text.push('| '+[label,early.months+' / '+early.ic,later.ic,pct(a.annualReturn),pct(r.cases.cost30[key].annualReturn),pct(a.drawdown),a.missingEvents].join(' | ')+' |');
 }
 text.push('');
}
text.push('## 标的原用途的日频对照','','最近 252 个交易日复权收盘高点日期为 SPY '+peaks.SPY+'、RSP '+peaks.RSP+'。','',
 '收盘得到状态，下一交易日收盘调整仓位。全仓或现金，单边 10 bp，现金收益设为零。ETF 代替指数。MA5/30 使用交叉，ADX 采用 14 日 Wilder 平滑，价格在长均线上且 ADX 向上穿越阈值才开仓，向下穿越平仓。BTC 日线收盘后才向美股提供状态。','',
 '| 规则 | 有效回放 | 净年化 | 日频最大回撤 | 开平变动次数 |','|---|---|---:|---:|---:|');
for(const [key,row] of Object.entries(standalone))text.push('| '+[key,row.first+' 至 '+row.last,pct(row.cagr),pct(row.dd),row.changes].join(' | ')+' |');
const target='public/factor-lab/stone-results.md';
await writeFile(target+'.tmp',text.join('\n')+'\n');
await rename(target+'.tmp',target);
