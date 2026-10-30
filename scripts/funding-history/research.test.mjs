import test from 'node:test';import assert from 'node:assert/strict';
import {DAY,compareFunding,historyRateWindows} from './core.mjs';import {historyPairSummaries} from './summary.mjs';
const start=Date.UTC(2026,8,29),end=start+30*DAY;
const series=(venue,rate)=>({asset:'NVDA',venue,start,end,coverage:[{start,end,verified:true}],events:Array.from({length:30},(_,i)=>({at:start+i*DAY,rate:typeof rate==='function'?rate(i):rate,kind:'Regular'}))});
test('one large positive settlement cannot masquerade as stable monthly income',()=>{
 const a=series('Gate',0),b=series('Binance',i=>i===10?.05:.0001),r=compareFunding(a,b,{start,end,costU:0});
 assert.equal(r.positiveDayRatio,1);assert.ok(r.maxPositiveDayShare>.9);assert.equal(r.eligible,false);assert.ok(r.reasons.some(x=>x.includes('单日')));
 assert.equal(compareFunding(a,b,{start,end,costU:0,criteria:{maxDayShare:1}}).eligible,true);
 assert.throws(()=>compareFunding(a,b,{start,end,criteria:{positiveRatio:2}}));
});
test('7/14/30-day comparisons keep a single direction and exclude corporate adjustments',()=>{
 const a=series('Gate',0),b=series('Binance',.0001);b.events.push({at:start+20*DAY,rate:1,kind:'Special'});
 const windows=historyRateWindows(a,b,end);for(const w of windows.filter(x=>x.days<=30)){assert.equal(w.verified,true);assert.ok(Math.abs(w.difference-w.days*.0001)<1e-12);}
 a.coverage=[{start:end-14*DAY,end,verified:true}];assert.equal(historyRateWindows(a,b,end)[2].difference,null);
});
test('all-market summaries use UTC buckets and the same fixed holdout direction as detailed calculations',()=>{
 const a=series('Gate',0),b=series('Binance',.0001);const summary=historyPairSummaries([a,b])[0],detail=compareFunding(a,b,{start,end,costU:null,offsetMinutes:0});
 assert.equal(summary.consistent,true);assert.equal(summary.completeDays,detail.completeDays);assert.equal(summary.rateDifference,detail.rateDifference);assert.equal(summary.maxPositiveDayShare,detail.maxPositiveDayShare);
});
test('consecutive negative days and end-of-day funding drawdown can be screened independently',()=>{
 const a=series('Gate',0),b=series('Binance',i=>i===10||i===11?-.0002:.0001);
 const unfiltered=compareFunding(a,b,{start,end,costU:0});assert.equal(unfiltered.longestNegativeDays,2);assert.ok(unfiltered.maxDrawdownRate>.00039);
 const filtered=compareFunding(a,b,{start,end,costU:0,criteria:{maxNegativeDays:1,maxDrawdownRate:.0003}});assert.ok(filtered.reasons.some(x=>x.includes('连续负')));assert.ok(filtered.reasons.some(x=>x.includes('回撤')));
 assert.throws(()=>compareFunding(a,b,{start,end,criteria:{maxNegativeDays:-1}}));
});
