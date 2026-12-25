// Run from monitor. Supply an experiment JSON containing date, candidate, hypothesis,
// status and notes (per pool), next, and optionally a pre-registered protocol path.
import {mkdir,readFile,writeFile,rename,open,unlink,access} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {factors} from '../public/ndx-research.mjs';
const experiment = JSON.parse(await readFile(process.argv[2],'utf8'));
const {date,candidate,status,notes,hypothesis,next} = experiment;
if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!factors[candidate]||!hypothesis||!next) throw Error('实验配置不完整');
const root = 'public/factor-lab', indexPath = path.join(root,'index.json');
await mkdir(root,{recursive:true});
const lock = await open(path.join(root,'.publish.lock'),'wx');
const pct = value => (100*value).toFixed(2)+'%';
try {
 let index;
 try { index = JSON.parse(await readFile(indexPath,'utf8')); }
 catch(error) { if(error.code!=='ENOENT') throw error; index=[]; }
 if(index.some(row=>row.date===date)) console.log('当天版本已发布');
 else {
  const version='V'+String(1+Math.max(0,...index.map(row=>Number(row.version.slice(1))))).padStart(4,'0');
  const dir=path.join(root,version), temp=dir+'.stage';
  const results=JSON.parse(await readFile('outputs/long-horizon/results.json','utf8'));
  const pools={}, labels=Object.fromEntries(Object.entries(factors).map(([k,v])=>[k,v.label]));
  labels.adaptive='年度滚动筛选';
  const lines=['# '+version+(experiment.week?' 每周':' 每日')+'因子研究 · '+date,'',hypothesis,'','月末信号，次月首个交易日收盘调仓。基础组合十股，单边成本 10 bp。前向观察自登记后首个完整月开始。',''];
  for(const pool of ['sp500','ndx100']) {
   const {research,after2010,trainingFrom,trainingThrough,cases,optimization}=results[pool];
   pools[pool]={research,after2010,trainingFrom,trainingThrough,cases,...(experiment.includeOptimization?{optimization}:{})};
   const m=cases.baseline[candidate];
   if(!Number.isFinite(m.annualReturn)||!status[pool]||!notes[pool]) throw Error('缺少分池证据 '+pool);
   lines.push('## '+pool.toUpperCase()+' · '+status[pool],'',notes[pool],'',
    m.first+' 至 '+m.last+'。同期 ETF 年化 '+pct(cases.baseline.benchmark.annualReturn)+'。','',
    '| 情景 | 候选净年化 | 日频最大回撤 | 月末最大回撤 | 年换手 | 缺价事件 |','|---|---:|---:|---:|---:|---:|');
   for(const [scenario,label] of Object.entries({baseline:'基础',cost30:'30 bp',breadth20:'二十股',buffer:'排名缓冲',lastMarkProxy:'缺价末价代理'})) {
    const a=cases[scenario][candidate];
    lines.push('| '+[label,pct(a.annualReturn),pct(a.drawdown),pct(a.monthEndDrawdown),a.annualTurnover.toFixed(2),a.missingEvents].join(' | ')+' |');
   }
   for(const [period,group] of [[trainingFrom+' 至 '+trainingThrough,research],['2010 年起',after2010]]) {
    const r=group.find(row=>row.factor===candidate);
    lines.push('','标签区间 '+period+'，有效 '+r.months+' 个月，Rank IC '+r.ic.toFixed(4)+'，标签覆盖 '+pct(r.coverage)+'。');
   }
   lines.push('');
   if(experiment.includeOptimization){
    lines.push('| 配置 | 10 bp 年化 | 30 bp 年化 | 日频最大回撤 | 月末最大回撤 | 末价代理年化 | 年换手 | 缺价次数 |',
     '|---|---:|---:|---:|---:|---:|---:|---:|');
    for(const v of [{label:'12−1 固定动量',baseline:cases.baseline.momentum,cost30:cases.cost30.momentum,proxy:cases.lastMarkProxy.momentum},
     {label:'ETF',baseline:cases.baseline.benchmark,cost30:cases.cost30.benchmark,proxy:cases.lastMarkProxy.benchmark},...Object.values(optimization)]){
     const a=v.baseline;
     lines.push('| '+[v.label,pct(a.annualReturn),pct(v.cost30.annualReturn),pct(a.drawdown),pct(a.monthEndDrawdown),pct(v.proxy.annualReturn),a.annualTurnover?.toFixed(2)??'—',a.missingEvents??'—'].join(' | ')+' |');
    }
    lines.push('','| 配置 | 2010–2015 年化 | 2016–2020 年化 | 2021–最新 年化 |',
     '|---|---:|---:|---:|');
    for(const [label,metrics] of [['12−1 固定动量',cases.baseline.momentum],[labels[candidate],m],...Object.values(optimization).map(v=>[v.label,v.baseline])]){
     lines.push('| '+[label,...Object.values(metrics.periods).map(v=>pct(v.annualReturn))].join(' | ')+' |');
    }
    lines.push('');
   }
  }
  lines.push('## 下一轮','',next,'','## 复现记录','');
  const inputs=['outputs/long-horizon/sp500.json.gz','outputs/long-horizon/ndx100.json.gz','public/ndx-research.mjs','scripts/run-long-horizon.mjs','scripts/run-core-comparison.mjs','scripts/workflow-allocation.mjs','outputs/long-horizon/stone-states.json','outputs/long-horizon/results.json'];
  if(experiment.week)inputs.push('public/research-corrections.mjs','public/index-changes.mjs','public/price-conventions.mjs','public/market-calendars.mjs','scripts/research-panel.mjs','docs/factor-experiments/ndx-identities.json','docs/factor-experiments/sndk-2026-11-split.json','scripts/weekly-factors.py','scripts/weekly-review.mjs','scripts/weekly-strategies.mjs','outputs/strategy-plan.json','scripts/prepare-long-horizon.py','public/t1-replay.mjs','public/stock-cash.mjs','scripts/publish-monthly-targets.mjs','scripts/monthly-ledger.mjs','public/momentum-ledger.mjs','public/monthly-stocks.mjs');
  const {files}=await import('../public/ndx-data.mjs');
  inputs.push(...Object.values(files).map(name=>'outputs/momentum-data/'+name));
  if(experiment.attachments?.['stone-results.md']) inputs.push('outputs/long-horizon/stone-industries.zip',
   'outputs/long-horizon/stone-btc-usd.csv','scripts/stone-market-signals.py','scripts/run-stone-review.mjs');
  for(const file of inputs) lines.push('- '+file+' SHA-256 '+createHash('sha256').update(await readFile(file)).digest('hex'));
  await mkdir(temp,{recursive:true});
  await writeFile(path.join(temp,'report.md'),lines.join('\n')+'\n');
  const snapshot={version,...experiment,labels,pools};
  await writeFile(path.join(temp,'snapshot.json'),JSON.stringify(snapshot));
  const attachments=Object.entries(experiment.attachments??{});
  for(const [name,source] of attachments){
   if(!/^[a-z][a-z0-9-]+\.(md|json)$/.test(name)||['report.md','snapshot.json'].includes(name))throw Error('无效归档名称 '+name);
   await writeFile(path.join(temp,name),await readFile(source));
  }
  try { await access(dir); }
  catch(error) { if(error.code!=='ENOENT')throw error; await rename(temp,dir); }
  const existing=JSON.parse(await readFile(path.join(dir,'snapshot.json'),'utf8'));
  if(JSON.stringify(existing)!==JSON.stringify(snapshot)||await readFile(path.join(dir,'report.md'),'utf8')!==lines.join('\n')+'\n') throw Error('同版归档存在差异，请核查后恢复');
  for(const [name,source] of attachments){
   if(!(await readFile(path.join(dir,name))).equals(await readFile(source)))throw Error('同版附件存在差异 '+name);
  }
  await writeFile(indexPath+'.tmp',JSON.stringify([{version,date},...index],null,2));
  await rename(indexPath+'.tmp',indexPath);
  console.log(version);
 }
} finally { await lock.close(); await unlink(path.join(root,'.publish.lock')); }
