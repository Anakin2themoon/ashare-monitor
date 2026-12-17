import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {factors} from '../public/ndx-research.mjs';
import {strategyReport} from './weekly-strategies.mjs';
import {monthlyWindows} from '../public/monthly-calendar.mjs';

const read=async path=>JSON.parse(await readFile(path,'utf8'));
const save=(path,obj)=>writeFile(path,JSON.stringify(obj,null,2)+'\n');
const pct=x=>(x*100).toFixed(2)+'%';
const lab='public/factor-lab';
const long='outputs/long-horizon';

export function classify({cases,after2010},key){
 const main=cases.baseline[key],base=cases.baseline.momentum,etf=cases.baseline.benchmark;
 const proxy=cases.lastMarkProxy[key],stress=cases.cost30[key];
 const coverage=after2010.find(r=>r.factor===key)?.coverage;
 const periods=Object.keys(main.periods);
 assert.equal(periods.length,3);
 const wins=periods.filter(k=>{
  assert([main.periods[k].annualReturn,base.periods[k].annualReturn].every(Number.isFinite));
  return main.periods[k].annualReturn>base.periods[k].annualReturn;
 }).length;
 assert([coverage,main.annualReturn,main.drawdown,main.monthEndDrawdown,base.drawdown,
  proxy.annualReturn,stress.annualReturn,etf.annualReturn,etf.drawdown].every(Number.isFinite));
 const margin=stress.annualReturn-etf.annualReturn;
 const sensitive=(proxy.annualReturn>etf.annualReturn)!==(main.annualReturn>etf.annualReturn);
 let state='保留候选';
 if(sensitive)state='暂缓 · 缺价假设改变超额方向';
 else if(main.annualReturn<etf.annualReturn&&margin<0&&main.drawdown>etf.drawdown)state='归档该配置';
 else if(coverage<.9)state='暂缓 · 标签覆盖不足';
 else if(wins>=2&&margin>0&&main.drawdown<=base.drawdown)state='观察';
 return {state,wins,coverage,margin,sensitive};
}

export function forwardMonths(months,labels,registration,key,stress){
 // Count a calendar month only once, after its next execution close supplies a complete label.
 const completed=new Map(labels.filter(l=>l.exit>l.entry).map(l=>[l.entry,l]));
 return months.flatMap((row,i)=>{
  const label=completed.get(row.execution);
  if(row.month<=registration.slice(0,7)||!label||label.exit<=row.end)return [];
  assert([row.ret,row.benchmark,stress[i]].every(Number.isFinite));
  return [{month:row.month,net:row.ret,cost30:stress[i],benchmark:row.benchmark,coverage:label.coverage[key]??0}];
 });
}

export function checkTargets(months,cutoff){
 const windows=monthlyWindows();
 const expected=windows.filter(w=>w.signal<=cutoff).at(-1);
 assert(expected&&cutoff<=windows.at(-1).execution,'月末日历需续订');
 const last=months.at(-1);
 assert.equal(last.signal,expected.signal);
 assert.equal(last.execution,expected.execution);
 assert.equal(last.membersAsOf,last.signal,'月末成分未核实');
 assert.equal(new Set(last.targets.map(t=>t.ticker)).size,10);
 const cash=last.allocation.weights.CASH;
 assert(cash>=0&&cash<=1&&last.coverage/last.members>=.8);
 assert(last.targets.every(t=>Number.isFinite(t.weight)&&t.weight>=0&&t.weight<=.15000001));
 assert(Math.abs(last.targets.reduce((n,t)=>n+t.weight,cash)-1)<1e-8);
 return last;
}

async function main([mode,root,week,date]){
 const index=await read(lab+'/index.json');
 const previous=await read(join(root,lab,index[0].version,'snapshot.json'));
 const registry=previous.registry??{};
 const past=previous.attachments?.['strategies.json']?await read(join(root,lab,index[0].version,'strategies.json')):null;
 const planFile='outputs/strategy-plan.json';
 const file='outputs/registration.json';
 if(mode==='register'){
  const queue=await read('docs/factor-experiments/weekly.json');
  const experiment=queue.find(x=>!registry[x.candidate])??queue.at(-1);
  const {candidate,family,hypothesis}=experiment;
  assert(factors[candidate]?.researchOnly&&family&&hypothesis);
  const prior=registry[candidate];
  const registration={candidate,family,hypothesis,rule:factors[candidate],registered:prior?.registered??date};
  if(prior)assert.deepEqual(registration,prior,'已登记公式不可改写，请另取因子名');
  await save(file,registration);
  const plan={...past?.registered};
  plan[candidate]??=date;
  await save(planFile,plan);
  await writeFile('outputs/hypothesis.md','# '+date+' · '+(prior?'复核':'预登记')+' · '+factors[candidate].label+
   '\n\n'+hypothesis+'\n\n首次登记于 '+registration.registered+'。两池独立检验，持有十股，月末信号，下一交易日收盘执行。三个分期至少两期跑赢固定 12−1、30 bp 年化超过 ETF、日频回撤不高于固定动量，才可观察。检查缺价敏感性与 90% 标签覆盖。历史数据仅供回溯验证。三策略实验分别以固定 12−1、固定 12 月、滚动五因子为对照。固定组按原信号和新因子百分位各半，滚动组加入候选并保持 756 日训练窗。\n');
  return;
 }
 assert.equal(mode,'evaluate');
 const registration=await read(file),key=registration.candidate;
 const repeat=!!registry[key];
 registry[key]=registration;
 const results=await read(long+'/results.json'),sources=await read('outputs/sources.json');
 const targets=await read(lab+'/monthly-targets.json');
 const status={},notes={},tracking={};
 const plan=await read(planFile),trials={},trialLabels={};
 assert(plan[key]&&Object.keys(plan).every(k=>registry[k]&&plan[k]<=date));
 const lines=['# 每周分池复核 · '+week,'','| 股票池 | 因子 | 历史筛选 | 分期胜出 | 30 bp 年化减 ETF | 标签覆盖 | 完整前向月 |','|---|---|---|---:|---:|---:|---:|'];
 for(const pool of ['sp500','ndx100']){
  const current=results[pool],end=current.cases.baseline.momentum.last;
  const old=previous.pools[pool].cases.baseline.momentum.last;
  assert(end===sources.cutoff&&end>=old,'回测日期不一致或倒退');
  const {months}=targets.pools[pool],target=checkTargets(months,end);
  const ledgers=await read(lab+'/monthly/'+pool+'.json');
  const labels=await read(long+'/'+pool+'-labels.json'),stress=await read(long+'/'+pool+'-cost30.json');
  trials[pool]=await read(long+'/'+pool+'-trials.json');
  trialLabels[pool]=labels;
  const added=labels.filter(l=>l.exit>old&&l.exit<=end).length;
  tracking[pool]={};
  for(const [factor,protocol] of Object.entries(registry)){
   assert.deepEqual(factors[factor],protocol.rule);
   const rows=ledgers[factor].months;
   assert.equal(rows.at(-1).end,end);
   assert.equal(rows.length,stress[factor].length);
   assert.equal(new Set(rows.map(r=>r.month)).size,rows.length);
   const gate=classify(current,factor);
   const forward=forwardMonths(rows,labels,protocol.registered,factor,stress[factor]);
   tracking[pool][factor]={...gate,forward};
   lines.push('| '+[pool,protocol.rule.label,gate.state,gate.wins+'/3',pct(gate.margin),pct(gate.coverage),forward.length].join(' | ')+' |');
  }
  const g=tracking[pool][key],m=current.cases.baseline[key];
  status[pool]=g.state;
  notes[pool]='相对固定动量胜出 '+g.wins+'/3 期。10 bp 净年化 '+pct(m.annualReturn)+'，30 bp 年化比 ETF '+(100*g.margin).toFixed(2)+' 个百分点，日频最大回撤 '+pct(m.drawdown)+'，月末最大回撤 '+pct(m.monthEndDrawdown)+'。2010 年后标签覆盖 '+pct(g.coverage)+'。较上版新增完整标签 '+added+' 个月，登记后累计 '+g.forward.length+' 个月。固定动量股现方案信号日 '+target.signal+'，目标现金 '+pct(target.allocation.weights.CASH)+'。';
 }
 lines.push('','每个登记因子按月份去重。达到 12 个月后须核验前向超额、回撤、覆盖、三月块重采样与 Holm 校正。历史筛选不自动替换月度组合。');
 await writeFile('outputs/review.md',lines.join('\n')+'\n');
 const {out,markdown}=strategyReport(trials,trialLabels,plan,past,sources.cutoff);
 await save('outputs/strategies.json',out);
 await writeFile('outputs/strategies.md',markdown);
 const attachments={'strategies.md':'outputs/strategies.md','strategies.json':'outputs/strategies.json','hypothesis.md':'outputs/hypothesis.md','sources.json':'outputs/sources.json','review.md':'outputs/review.md',
  'stone-results.md':lab+'/stone-results.md','monthly-targets.json':lab+'/monthly-targets.json'};
 await save('outputs/experiment.json',{date,week,candidate:key,status,notes,registry,tracking,includeOptimization:true,attachments,
  hypothesis:(repeat?'复核已有假设。':'本周新假设。')+registration.hypothesis+' 共同截止日 '+sources.cutoff+'，标普 '+sources.release+'，纳指源截至 '+sources.ndxThrough+'。'+
  '[三策略周评](strategies.md) · [分组明细](strategies.json) · [实验登记](hypothesis.md) · [数据版本和校验值](sources.json) · [历次候选](review.md) · [专题复算](stone-results.md) · [月度目标](monthly-targets.json)',
  next:'每周仅登记一个新假设，按月积累独立证据。保留固定动量对照，历史筛选结果不触发换仓。'});
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await main(process.argv.slice(2));
