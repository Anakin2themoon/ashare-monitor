import {reviewedMembers,reviewedPrices} from './weekly-actions.mjs';
import {readFile,writeFile} from 'node:fs/promises';
import {gunzipSync} from 'node:zlib';
import {factors,percentiles,rank,runResearch} from '../public/ndx-research.mjs';
import {summarize} from '../public/t1-replay.mjs';
import {files,parseDataset} from '../public/ndx-data.mjs';
import {publishMonthlyLedger} from './monthly-ledger.mjs';
import {replayStrategies} from './weekly-strategies.mjs';
import {runCoreComparison} from './run-core-comparison.mjs';

const directory=new URL('../outputs/long-horizon/',import.meta.url);
const native=new URL('../outputs/momentum-data/',import.meta.url);
const load=async name=>readFile(new URL(name,directory));
const keys=Object.keys(factors);
const mean=values=>values.reduce((a,b)=>a+b,0)/values.length;
const round=value=>Number.isFinite(value)?Number(value.toFixed(6)):null;

function correlation(x,y){
 const a=mean(x),b=mean(y);
 let ab=0,aa=0,bb=0;
 for(let i=0;i<x.length;i++){const dx=x[i]-a,dy=y[i]-b;ab+=dx*dy;aa+=dx*dx;bb+=dy*dy;}
 return aa&&bb?ab/Math.sqrt(aa*bb):null;
}

function study(data){
 const monthEnds=[], monthly=[];
 const {dates,prices,membership}=data;
 for(let i=0;i<dates.length-1;i++){
  if(dates[i].slice(0,7)!==dates[i+1].slice(0,7))monthEnds.push(i);
 }
 for(let m=12;m<monthEnds.length-1;m++){
  const signal=monthEnds[m],entry=signal+1,exit=monthEnds[m+1]+1;
  const rows={};
  for(const key of keys){
   const rule=factors[key];
   const {picks}=rank(data,signal,monthEnds[m-rule.start],monthEnds[m-rule.skip],Infinity,new Set(),rule,monthEnds[m-1]);
   const observed=picks.flatMap(({ticker,score,tieBreak})=>{
    const series=prices.get(ticker);
    return membership[entry].has(ticker)&&series[entry]&&series[exit]
     ? [{score,tieBreak,ret:series[exit]/series[entry]-1}]:[];
   });
   if(observed.length<20)continue;
   const quintile=Math.floor(observed.length/5);
   rows[key]={ic:correlation(percentiles(observed.map(x=>x.score),observed.map(x=>x.tieBreak)),percentiles(observed.map(x=>x.ret))),
    spread:mean(observed.slice(0,quintile).map(x=>x.ret))-mean(observed.slice(-quintile).map(x=>x.ret)),
    labelCoverage:observed.length/membership[signal].size};
  }
  monthly.push({signal:dates[signal],entry:dates[entry],exit:dates[exit],rows});
 }
 return monthly;
}

function score(rows) {
 return keys.map(key=>{
  const data=rows.flatMap(row=>row.rows[key]?.ic!=null?[row.rows[key]]:[]);
  return {factor:key,months:data.length,ic:round(mean(data.map(x=>x.ic))),
   spread:round(mean(data.map(x=>x.spread))),coverage:round(mean(data.map(x=>x.labelCoverage)))};
 }).sort((a,b)=>(b.ic??-Infinity)-(a.ic??-Infinity));
}

function accountMetrics(account){
 const ends=account.history.filter((day,i)=>day.date.slice(0,7)!==account.history[i+1]?.date.slice(0,7));
 return {first:account.history[0].date,last:account.history.at(-1).date,...account.stats,
  monthEndDrawdown:summarize(ends.map(day=>day.nav)).drawdown,
  minRankCoverage:Math.min(...account.signals.map(s=>s.coverage/s.members)),
  meanRankCoverage:mean(account.signals.map(s=>s.coverage/s.members)),
  annualTurnover:account.turnover*252/account.history.length,
  missingEvents:account.events.filter(event=>['缺价减记','末价现金代理'].includes(event.type)).length,
  periods:Object.fromEntries([['2010','2015'],['2016','2020'],['2021',account.history.at(-1).date.slice(0,4)]].map(([from,to])=>{
   const first=account.history.findIndex(day=>day.date>=from);
   const initial=account.history[first-1]?.nav??1;
   return [from+'–'+to,summarize(account.history.filter(day=>day.date>=from&&day.date<=(to+'-12-31'))
    .map(day=>day.nav/initial))];
  }))};
}

const nativeNdx=parseDataset(Object.fromEntries(await Promise.all(Object.entries(files).map(async ([key,name])=>
 [key,await readFile(new URL(name,native),'utf8')]))));
const latestNdx=new Map(nativeNdx.dates.map((date,index)=>[date,nativeNdx.membership[index]]));
const {records:workflowStates}=JSON.parse(await load('stone-states.json'));
const trials=await readFile(new URL('../outputs/strategy-plan.json',import.meta.url),'utf8')
 .then(JSON.parse).catch(e=>{if(e.code!=='ENOENT')throw e;return null});
const results={};
for(const name of ['sp500','ndx100']){
 const bundle=JSON.parse(gunzipSync(await load(name+'.json.gz')));
 const dates=bundle.dates;
 const data={dates,universe:name.toUpperCase(),issuers:bundle.issuers,qqq:bundle.benchmark,
  membership:bundle.membership.map((row,index)=>name==='ndx100'&&latestNdx.has(dates[index])
   ? reviewedMembers(dates[index],latestNdx.get(dates[index])):new Set(row)),
  prices:new Map(Object.entries(bundle.prices).map(([key,series])=>[key,Float64Array.from(series,x=>x??NaN)]))};
 reviewedPrices(data);
 if(trials){
  const replay=replayStrategies(data,Object.keys(trials));
  await writeFile(new URL(name+'-trials.json',directory),JSON.stringify(replay));
 }
 const monthly=study(data);
 await writeFile(new URL(name+'-labels.json',directory),JSON.stringify(monthly.map(({entry,exit,rows})=>({
  entry,exit,coverage:Object.fromEntries(Object.entries(rows).map(([k,v])=>[k,v.labelCoverage]))
 }))));
 const training=monthly.filter(row=>row.entry>='1990-01-01'&&row.exit<'2010-01-01');
 const schedule=new Map(), selections=[];
 let year, selected='momentum';
 for(let i=1;i<dates.length;i++){
  if(dates[i]<'2010-01-01'||dates[i-1].slice(0,7)===dates[i].slice(0,7))continue;
  if(year!==dates[i].slice(0,4)){
   year=dates[i].slice(0,4);
   const candidates=score(monthly.filter(row=>row.exit<=dates[i-1]).slice(-120))
    .filter(row=>row.months>=24&&!factors[row.factor].researchOnly);
   selected=candidates[0]?.factor??'momentum';
   selections.push({execution:dates[i],asOf:dates[i-1],selected,candidates});
  }
  schedule.set(dates[i],selected);
 }
 const config={from:'2010-01-01',to:dates.at(-1),count:10,costBps:10,fixedFactors:keys,factorSchedule:schedule};
 const cases={};
 let stockCash,optimization;
 for(const [label,overrides] of Object.entries({baseline:{},cost30:{costBps:30},breadth20:{count:20},
  buffer:{rankBuffer:2},lastMarkProxy:{missingMark:'cash-at-last'}})){
  const result=runResearch(data,{...config,...overrides,monthlyLedger:label==='baseline'});
  if(label==='cost30'){
   const history=result.momentum.history;
   const ends=history.flatMap((day,i)=>day.date.slice(0,7)!==history[i+1]?.date.slice(0,7)?[i]:[]);
   const returns=Object.fromEntries(keys.map(key=>{
    const daily=result.research[key].history;
    return [key,ends.map((end,i)=>daily[end].nav/(daily[ends[i-1]]?.nav??1)-1)];
   }));
   await writeFile(new URL(name+'-cost30.json',directory),JSON.stringify(returns));
  }
  const benchmark=result.classic.history.map(day=>day.qqq);
  const monthEnds=result.classic.history.filter((day,i)=>day.date.slice(0,7)!==result.classic.history[i+1]?.date.slice(0,7));
  cases[label]={benchmark:{...result.benchmark,monthEndDrawdown:summarize(monthEnds.map(day=>day.qqq)).drawdown},
   ...Object.fromEntries(Object.entries({...result.research,adaptive:result.adaptive}).map(([key,account])=>[key,accountMetrics(account)]))};
  if(label==='baseline'){
   const allocationConfig={from:config.from,to:config.to,count:config.count,stockCash:true,monthlyLedger:true};
   const dynamic=runResearch(data,{...allocationConfig,costBps:10}).momentum;
   const stressed=runResearch(data,{...allocationConfig,costBps:30}).momentum;
   const proxy=runResearch(data,{...allocationConfig,costBps:10,missingMark:'cash-at-last'}).momentum;
   const equal=runResearch(data,{...allocationConfig,costBps:10,stockCash:'equal'}).momentum;
   stockCash={baseline:accountMetrics(dynamic),cost30:accountMetrics(stressed),lastMarkProxy:accountMetrics(proxy),equal:accountMetrics(equal)};
   // Freeze these comparisons before reading the replay results.
   const variants=[
    {key:'trimBreadth',label:'剔除跳涨 · 20股',factor:'trimFive',count:20},
    {key:'trimBuffer',label:'剔除跳涨 · 20股／前30留仓',factor:'trimFive',count:20,rankBuffer:1.5},
    {key:'trimCash',label:'剔除跳涨 · 20股／前30留仓／80%股票',factor:'trimFive',count:20,rankBuffer:1.5,equityFraction:.8},
    {key:'maCash',label:'MA225偏离 · 20股／前30留仓／80%股票',factor:'ma225gap',count:20,rankBuffer:1.5,equityFraction:.8},
   ];
   const ledgers=[];
   optimization={};
   for(const {key,label,factor,count,...controls} of variants){
    const variant={from:config.from,to:config.to,count,fixedFactors:[factor],...controls};
    const run=options=>runResearch(data,{...variant,...options}).research[factor];
    const account=run({costBps:10,monthlyLedger:true});
    optimization[key]={label,baseline:accountMetrics(account),cost30:accountMetrics(run({costBps:30})),
     proxy:accountMetrics(run({costBps:10,missingMark:'cash-at-last'}))};
    ledgers.push({key,label,count,account});
   }
   ledgers.push(...await runCoreComparison(name,data,result,workflowStates[name==='sp500'?'SPY':'QQQ']));
   await publishMonthlyLedger(name,result,config.count,dynamic,equal,ledgers,data);
   const rows=result.classic.history.map((day,i)=>[day.date,benchmark[i],...keys.map(key=>result.research[key].history[i].nav),result.adaptive.history[i].nav].join(','));
   await writeFile(new URL(name+'-nav.csv',directory),['date,benchmark,'+keys.join(',')+',adaptive',...rows].join('\n'));
  }
 }
 results[name]={trainingFrom:training[0]?.entry,trainingThrough:training.at(-1)?.exit,
  research:score(training),after2010:score(monthly.filter(row=>row.entry>='2010-01-01')),selections,cases,stockCash,optimization};
}

const french=(await load('10_Portfolios_Prior_12_2.csv')).toString().split(/\r?\n/);
const valueWeighted=french.findIndex(line=>/Value Weight(?:ed)? Returns -- Monthly/i.test(line));
if(valueWeighted<0)throw Error('French file lacks monthly value-weighted portfolios');
const rows=french.slice(valueWeighted+2).map(line=>line.split(',').map(x=>x.trim()));
const returns=[];
for(const cells of rows){
 if(!/^\d{6}$/.test(cells[0])){if(returns.length)break;continue;}
 if(cells[0]>='199001'&&Number(cells[1])>-99&&Number(cells[10])>-99) returns.push({date:cells[0],low:Number(cells[1])/100,high:Number(cells[10])/100});
}
if(!returns.length)throw Error('French monthly sample is empty');
results.french=Object.fromEntries([['before2010',returns.filter(r=>r.date<'201001')],['since2010',returns.filter(r=>r.date>='201001')]].map(([key,rows])=>
 [key,{from:rows[0].date,to:rows.at(-1).date,months:rows.length,monthlySpread:mean(rows.map(x=>x.high-x.low))}]));
await writeFile(new URL('results.json',directory),JSON.stringify(results,null,2));

