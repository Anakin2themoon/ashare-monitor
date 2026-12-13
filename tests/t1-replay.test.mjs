import test from 'node:test';
import assert from 'node:assert/strict';
import {basket,project} from '../public/t1-model.mjs';
import {replay,summarize} from '../public/t1-replay.mjs';
test('concentration projection respects both bounds',()=>{
 const w=project([.97,.01,.01,.01]);assert.ok(Math.max(...w)<=.5+1e-10);
 assert.ok(w.reduce((s,v)=>s+v*v,0)<=1/3+1e-10);assert.ok(Math.abs(w.reduce((s,v)=>s+v,0)-1)<1e-8);
});
function fixture(){
 const calendar=[],days=[];
 for(let t=Date.UTC(2003,0,1);t<=Date.UTC(2004,1,12);t+=86400000){
  const d=new Date(t);if([0,6].includes(d.getUTCDay()))continue;
  const date=d.toISOString().slice(0,10);if(date==='2004-01-01')continue;
  calendar.push(date);const i=calendar.length;
  const bars={};for(let j=0;j<6;j++)bars['ID'+j]={ticker:'X'+j,issuer:'I'+Math.floor(j/2),ret:.001+j*.0001+Math.sin(i)*.002,close:100,high:101,volume:1000};
  days.push({date,spyClose:100+i,qqqReturn:Math.sin(i)*.001,navLogReturn:0,bars,members:Object.keys(bars)});
 }
 days.pop();return {days,calendar,asOf:days.at(-1).date,source:'fixture',initialSpyLong:false,schema:'V36-PIT-T1/1'};
}
test('month end decisions execute next close with fee, and exclude the partial final month',()=>{
 const input=fixture(),r=replay(input);
 assert.equal(r.executions[0].date,'2004-01-02');assert.equal(r.signal.date,'2004-01-30');assert.equal(r.signal.survivors.length,3);assert.ok(r.cash>=-1e-9);assert.ok(Math.abs(r.executions[0].cost-.001/1.001)<1e-9);
 const candidate=replay(input,{skipRecentMonth:true});
 assert.deepEqual(candidate.executions.map(x=>x.date),r.executions.map(x=>x.date));
 assert.equal(candidate.history[0].benchmark,1+input.days.find(d=>d.date===r.history[0].date).qqqReturn);
 assert.deepEqual(candidate.history.map(d=>d.benchmark),r.history.map(d=>d.benchmark));
 assert.ok(Math.abs(r.executions[0].cost-.001*r.executions[0].turnover)<1e-12);
});

test('skip-month momentum removes recent stock and benchmark returns while keeping current risk data',()=>{
 const days=fixture().days.filter(d=>d.date.startsWith('2003'));
 const recent=days.filter(d=>d.date.startsWith('2003-12'));
 for(const day of recent){day.qqqReturn=.004;day.bars.ID0.ret=.10;}
 const original=basket(days),candidate=basket(days,{skipRecentMonth:true});
 assert.equal(original.top[0].id,'ID0');
 assert.notEqual(candidate.top[0].id,'ID0');
 const id=candidate.top[0].id;
 const current=original.top.find(row=>row.id===id);
 for(const key of ['vol6','vol12','dd','adv','beta'])assert.equal(candidate.top[0][key],current[key]);
 const compound=values=>values.reduce((v,r)=>v*(1+r),1);
 for(const [key,start] of [['a6','2003-07'],['a12','2003-01']]){
  const window=days.filter(d=>d.date>=start&&d.date<'2003-12');
  const expected=compound(window.map(d=>d.bars[id].ret))-compound(window.map(d=>d.qqqReturn));
  assert.equal(candidate.top[0][key],expected);
 }
});

test('comparison includes starting equity in drawdown and withholds short-sample annual metrics',()=>{
 const result=summarize([.9,1.2,1]);
 assert.equal(result.totalReturn,0);
 assert.ok(Math.abs(result.drawdown-1/6)<1e-12);
 assert.equal(result.annualReturn,null);
 assert.equal(result.sharpe,null);
 assert.ok(Math.abs(summarize(Array.from({length:252},(_,i)=>1.001**(i+1))).annualReturn-(1.001**252-1))<1e-12);
});
