import test from 'node:test';import assert from 'node:assert/strict';
import {historyAssessment} from './assessment.mjs';
import {historyMakerCosts,historyCostIssue} from './costs.mjs';
const passed={reasons:['开平成本尚未核实'],selection:{verified:true,validationPositive:true}};
test('unknown cost or negative cost scenario never changes historical persistence',()=>{
 assert.equal(historyAssessment(passed,30).passed,true);
 assert.equal(historyAssessment({...passed,reasons:['扣成本后基准收益非正']},90).passed,true);
 assert.equal(historyAssessment({...passed,reasons:['历史覆盖未核实或存在缺口','开平成本尚未核实']},30).passed,false);
 assert.equal(historyAssessment({...passed,selection:{verified:false,validationPositive:true}},30).passed,false);
 assert.equal(historyAssessment({...passed,selection:{verified:true,validationPositive:false}},30).passed,false);
});
test('7 and 14 days are short observation, never long-term qualification',()=>{
 for(const days of [7,14]){const r=historyAssessment({...passed,reasons:['完整共同观察日不足21天','正费差7日块不足3个','历史覆盖未核实或存在缺口']},days);assert.equal(r.passed,false);assert.deepEqual(r.reasons,['历史覆盖未核实或存在缺口']);assert.match(r.label,/短期观察/);}
});
const now=Date.now(),settings={ttlSeconds:150,residualBps:10,exitBps:20,bufferBps:10};
const market=(venue)=>({asset:'NVDA',venue,quote:'USDT',mapping:'verified',status:'trading',sourceTime:now,bids:[{price:100}],asks:[{price:101}],makerFee:.0001});
test('four maker fills use 5000 notional each and retain reserve without spread profit',()=>{
 const r=historyMakerCosts(market('Binance'),market('trade.xyz'),settings,now);
 assert.equal(r.fees,2);assert.equal(r.reserve,20);assert.equal(r.total,22);
 assert.equal(historyCostIssue(market('Binance'),market('trade.xyz'),settings,now),null);
});
test('missing, stale or unsynchronized books remain unknown in maker scenario',()=>{
 const a=market('Binance'),b=market('trade.xyz');
 assert.match(historyCostIssue(a,null,settings,now),/缺少一腿/);
 assert.match(historyCostIssue(a,{...b,sourceTime:now-6000},settings,now),/超过5秒/);
 assert.equal(historyMakerCosts(a,{...b,sourceTime:now-6000},settings,now),null);
 assert.match(historyCostIssue(a,{...b,sourceTime:now-150001},settings,now),/过期/);
 assert.equal(historyMakerCosts(a,{...b,mapping:'pending'},settings,now),null);
});
