import assert from 'node:assert/strict';
import {factors,percentiles,rank,runResearch} from '../public/ndx-research.mjs';
import {summarize} from '../public/t1-replay.mjs';

const names={momentum:'12−1 动量',classic:'12 月动量',walkForward:'滚动选因子'};
const mean=xs=>xs.reduce((s,x)=>s+x,0)/xs.length;
const pct=x=>(x*100).toFixed(2)+'%';
const stages=[['2010','2015'],['2016','2020'],['2021','9999']];

export function overlay(key){
 const candidate=factors[key];
 assert(candidate?.researchOnly);
 return (data,signal,ends,count,excluded,base)=>{
  const scores=rule=>{
   const {picks}=rank(data,signal,ends.at(-1-rule.start),ends.at(-1-rule.skip),Infinity,excluded,rule,ends.at(-2));
   const p=percentiles(picks.map(x=>x.score),picks.map(x=>x.tieBreak));
   return new Map(picks.map(({ticker},i)=>[ticker,p[i]]));
  };
  const a=scores(base),b=scores(candidate);
  const both=[...a].filter(([symbol])=>b.has(symbol)).map(([ticker,p])=>({ticker,score:(p+b.get(ticker))/2}));
  both.sort((x,y)=>y.score-x.score||x.ticker.localeCompare(y.ticker));
  return {coverage:both.length,members:data.membership[signal].size,picks:both.slice(0,count)};
 };
}

function compare(control,trial,key){
 const a=control.history,b=trial.history;
 assert(a.length>0&&a.length===b.length&&a.every((d,i)=>d.date===b[i].date),'对照组日期不一致');
 const periods=stages.map(([start,end])=>{
  const first=a.findIndex(d=>d.date.slice(0,4)>=start),last=a.findLastIndex(d=>d.date.slice(0,4)<=end);
  assert(first>=0&&last>=first);
  const ret=days=>days[last].nav/(days[first-1]?.nav??1)-1;
  return {from:a[first].date,through:a[last].date,net:ret(b),base:ret(a)};
 });
 const signals=new Map(trial.signals.map(s=>[s.executionDate,s]));
 const months=[];
 let prev=-1;
 for(let i=0;i<a.length;i++){
  if(a[i].date.slice(0,7)===a[i+1]?.date.slice(0,7))continue;
  const s=signals.get(a[prev+1].date);
  assert(s&&s.signalDate<s.executionDate);
  months.push({month:a[i].date.slice(0,7),signal:s.signalDate,execution:s.executionDate,end:a[i].date,
   net:b[i].nav/(b[prev]?.nav??1)-1,base:a[i].nav/(a[prev]?.nav??1)-1,
   etf:a[i].qqq/(a[prev]?.qqq??1)-1,selected:s.factor===key});
  prev=i;
 }
 const stats={from:a[0].date,through:a.at(-1).date,net:trial.stats.annualReturn,base:control.stats.annualReturn,
  etf:summarize(a.map(d=>d.qqq)).annualReturn,dd:trial.stats.drawdown,baseDD:control.stats.drawdown,
  turnover:trial.turnover*252/a.length,baseTurnover:control.turnover*252/a.length,periods};
 assert([stats.net,stats.base,stats.etf,stats.dd,stats.baseDD,stats.turnover,stats.baseTurnover].every(Number.isFinite));
 return {stats,months};
}

// Separate backtests preserve the two original fixed rules and the original five-way selector.
export function replayStrategies(data,keys){
 const result=Object.fromEntries(keys.map(k=>[k,{}]));
 for(const [mode,costBps,extra] of [['normal',10,{}],['stress',30,{}],['proxy',10,{missingMark:'cash-at-last'}]]){
  const config={from:'2010-01-01',to:data.dates.at(-1),count:10,costBps,...extra};
  const control=runResearch(data,{...config,mine:true});
  assert(control.mining,'样本不足 756 日');
  for(const key of keys){
   const fixed=runResearch(data,{...config,researchRank:overlay(key)});
   const rolling=runResearch(data,{...config,mine:true,researchCandidate:key}).mining;
   assert(rolling.audit.every(x=>x.date<x.execution&&x.trainingFrom<x.date));
   for(const id of Object.keys(names)){
    const pair=id==='walkForward'?[control.mining.account,rolling.account]:[control[id],fixed[id]];
    (result[key][id]??={})[mode]=compare(...pair,key);
   }
  }
 }
 return result;
}

export function evaluatePair(pair,labels,registered,key,cutoff,prior=[]){
 const {normal,stress,proxy}=pair;
 const a=normal.stats,b=stress.stats,c=proxy.stats;
 assert([a,b,c].every(r=>r.through===cutoff&&r.from===a.from));
 const completed=new Map(labels.filter(l=>l.entry<l.exit&&l.exit<=cutoff).map(l=>[l.entry,l]));
 const forward=new Map(prior.map(row=>[row.month,row]));
 assert.equal(forward.size,prior.length);
 const coverage=[];
 for(const [i,row] of normal.months.entries()){
  const tag=completed.get(row.execution);
  if(!tag||tag.exit<=row.end)continue;
  const rate=tag.coverage[key]??0;
  assert(rate>=0&&rate<=1);
  coverage.push(rate);
  if(row.signal<=registered||row.month<=registered.slice(0,7)||forward.has(row.month))continue;
  const high=stress.months[i];
  assert(high.month===row.month&&[row.net,row.base,row.etf,high.net,high.base].every(Number.isFinite));
  forward.set(row.month,{...row,confirmed:tag.exit,coverage:rate,cost30:high.net,base30:high.base});
 }
 assert(coverage.length>0);
 const wins=a.periods.filter(p=>p.net>p.base).length;
 const avg=mean(coverage);
 const sensitive=(a.net>a.base)!==(c.net>c.base)||(a.net>a.etf)!==(c.net>c.etf);
 const state=sensitive?'暂缓 · 缺价敏感':avg<.9?'暂缓 · 覆盖不足':
  a.net<a.base&&b.net<b.base&&a.dd>a.baseDD?'归档':
  wins>=2&&a.net>a.base&&b.net>Math.max(b.base,b.etf)&&a.dd<=a.baseDD?'观察':'保留候选';
 return {normal:a,stress:b,proxy:c,wins,coverage:avg,state,selected:normal.months.filter(r=>r.selected).length,
  forward:[...forward.values()].sort((x,y)=>x.month.localeCompare(y.month))};
}

export function strategyReport(trials,labels,plan,previous,cutoff){
 const out={registered:plan,pools:{}};
 const lines=['# 三策略因子周评 · '+cutoff,'',
  '固定策略按原信号与候选因子的截面百分位各 50% 排序。滚动策略在原五项中增加候选，沿用 756 日训练窗。各行只与相同日期的原策略比较。','',
  '| 股票池 | 对照策略 | 候选 | 首日 | 原年化 | 候选年化 | 30 bp 年化差 | 原回撤 | 候选回撤 | 分期胜出 | 覆盖 | 滚动入选月 | 前向月 | 研究状态 |',
  '|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|'];
 for(const pool of ['sp500','ndx100']){
  out.pools[pool]={};
  for(const [key,date] of Object.entries(plan)){
   const group=out.pools[pool][key]={};
   for(const [id,label] of Object.entries(names)){
    const prior=previous?.pools[pool][key]?.[id]?.forward??[];
    const r=group[id]=evaluatePair(trials[pool][key][id],labels[pool],date,key,cutoff,prior);
    const a=r.normal,b=r.stress;
    lines.push('| '+[pool,label,factors[key].label,a.from,pct(a.base),pct(a.net),
     ((b.net-b.base)*100).toFixed(2)+' pp',pct(a.baseDD),pct(a.dd),r.wins+'/3',pct(r.coverage),
     id==='walkForward'?r.selected:'—',r.forward.length,r.state].join(' | ')+' |');
   }
  }
 }
 lines.push('','年化和日频回撤按 10 bp 计算，压力差为双方各扣 30 bp 后的年化差。覆盖率为独立候选的完整标签覆盖。历史筛选只决定研究状态。登记之后的信号须等下次执行收盘才确认，前向月按首次记录冻结。晋级另查前向证据与多重检验，原策略保持不变。');
 return {out,markdown:lines.join('\n')+'\n'};
}
