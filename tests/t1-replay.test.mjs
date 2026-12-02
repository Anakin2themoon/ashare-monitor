import test from 'node:test';
import assert from 'node:assert/strict';
import {project} from '../public/t1-model.mjs';
import {replay} from '../public/t1-replay.mjs';
test('concentration projection respects both bounds',()=>{
 const w=project([.97,.01,.01,.01]);assert.ok(Math.max(...w)<=.5+1e-10);
 assert.ok(w.reduce((s,v)=>s+v*v,0)<=1/3+1e-10);assert.ok(Math.abs(w.reduce((s,v)=>s+v,0)-1)<1e-8);
});
test('month end decisions execute next close with fee, and exclude the partial final month',()=>{
 const calendar=[],days=[];
 for(let t=Date.UTC(2003,0,1);t<=Date.UTC(2004,1,12);t+=86400000){
  const d=new Date(t);if([0,6].includes(d.getUTCDay()))continue;
  const date=d.toISOString().slice(0,10);if(date==='2004-01-01')continue;
  calendar.push(date);const i=calendar.length;
  const bars={};for(let j=0;j<6;j++)bars['ID'+j]={ticker:'X'+j,issuer:'I'+Math.floor(j/2),ret:.001+j*.0001+Math.sin(i)*.002,close:100,high:101,volume:1000};
  days.push({date,spyClose:100+i,qqqReturn:Math.sin(i)*.001,navLogReturn:0,bars,members:Object.keys(bars)});
 }
 days.pop();const r=replay({days,calendar,asOf:days.at(-1).date,source:'fixture',initialSpyLong:false,schema:'V36-PIT-T1/1'});
 assert.equal(r.executions[0].date,'2004-01-02');assert.equal(r.signal.date,'2004-01-30');assert.equal(r.signal.survivors.length,3);assert.ok(r.cash>=-1e-9);assert.ok(Math.abs(r.executions[0].cost-.001/1.001)<1e-9);
});
