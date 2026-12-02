import {test} from 'node:test';import assert from 'node:assert/strict';
import {archivedReplayCandidates,historicalPaperCandidates,replayFundingThirtyDays,prospectiveFundingEvidence} from './paper-cohort.mjs';import {DAY} from './core.mjs';
const end=Date.parse('2026-10-31T10:00:00Z');
const row=(days,extra={})=>({asset:'NVDA',long:'Gate',short:'Binance',days,end,monthlyCovered:true,selectionVerified:true,rateDifference:.01,sampleApr:.1,consistent:true,...extra});
const catalog=(a=row(30),b=row(90))=>({assets:{NVDA:{pairsByDays:{'30':[a],'90':[b]}}}});
test('month and quarter top-ten cohorts deduplicate exact directions while preserving both sources',()=>{const p=historicalPaperCandidates(catalog(),end+60000);assert.equal(p.length,1);assert.deepEqual(p[0].sources.map(s=>s.days),[30,90]);assert.equal(p[0].asOf,end);});
test('future/stale/unknown identity or incomplete history cannot become a prospective candidate',()=>{for(const patch of [{end:end+1},{end:end-7*3600000},{asset:'OTHER'},{monthlyCovered:false},{long:'unknown'},{rateDifference:-.01}])assert.equal(historicalPaperCandidates(catalog(row(30,patch),row(90,patch)),end).length,0);});
const series=(venue,rate)=>({asset:'NVDA',venue,unitVerified:true,mapping:'verified',events:Array.from({length:90},(_,i)=>({at:end-(90-i)*DAY,rate,kind:'Regular'})),coverage:[{start:end-90*DAY,end,verified:true}]});
const candidate={asset:'NVDA',long:'Gate',short:'Binance',asOf:end,sources:[{days:90,rank:1,asOf:end}]};
test('prospective evidence retains signed same-direction seven and thirty day coverage for every platform pair',()=>{
 const d=catalog(row(30,{comparisonWindows:[{days:7,verified:true,difference:.01},{days:30,verified:true,difference:.03}]}));
 const e=prospectiveFundingEvidence(d,end+DAY);assert.equal(e.length,2);assert.equal(e[0].days7,.01);assert.equal(e[1].days7,-.01);assert.equal(e[1].days30,-.03);
 assert.equal(prospectiveFundingEvidence(d,end-1).length,0);assert.equal(prospectiveFundingEvidence(d,end+37*3600000).length,0);
 d.assets.NVDA.pairsByDays['30'][0].comparisonWindows[0].verified=false;assert.equal(prospectiveFundingEvidence(d,end)[0].days7,null);
});
test('90-day selected cohort replays exactly 30 days, fixed direction, fixed notional and no invented execution PnL',()=>{const r=replayFundingThirtyDays([series('Gate',.0001),series('Binance',.0002)],candidate);assert.equal(r.end-r.start,30*DAY);assert.ok(Math.abs(r.fundingBenchmarkU-15)<1e-10);assert.equal(r.netPnlU,null);assert.equal(r.feesU,null);assert.equal(r.executionVerified,false);assert.equal(r.selectionBias,true);assert.equal(r.capital,10000);assert.equal(r.legNotional,5000);});
test('negative fixed-direction review remains negative and a missing day makes whole-window totals unknown',()=>{const a=series('Gate',.0002),b=series('Binance',.0001);assert.ok(replayFundingThirtyDays([a,b],candidate).fundingBenchmarkU<0);a.coverage=[{start:end-20*DAY,end,verified:true}];const r=replayFundingThirtyDays([a,b],candidate);assert.equal(r.fundingBenchmarkU,null);assert.equal(r.daily[0].benchmarkU,null);assert.equal(r.daily.at(-1).cumulativeBenchmarkU,null);});
test('pending mapping and missing settlement identity are rejected rather than used as a trade record',()=>{assert.throws(()=>replayFundingThirtyDays([{...series('Gate',0),mapping:'pending'},series('Binance',.001)],candidate));assert.throws(()=>replayFundingThirtyDays([series('Gate',0)],candidate));});

test('archived replay remains available after live candidate expiry',()=>{
 const now=end+10*DAY;
 assert.equal(historicalPaperCandidates(catalog(),now).length,0);
 assert.equal(archivedReplayCandidates(catalog(),now)[0].asOf,end);
});