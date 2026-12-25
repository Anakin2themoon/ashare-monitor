import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Market} from '../lib/market-types.ts';
import {lastSettlement,liveRate,archiveEnd,archivePair,comparisonSeries,type Series,comparable} from '../lib/funding-comparison.ts';
import {DAY} from '../scripts/funding-history/core.mjs';

const end=100*DAY,start=end-30*DAY;
function leg(venue:string,rate:number):Series{
  return {venue,asset:'TEST',unitVerified:true,mapping:'verified',coverage:[{start,end,verified:true}],
    events:Array.from({length:30},(_,i)=>({at:start+i*DAY,rate}))};
}
test('archive ranks never combine dates, future windows, or unverified selections',()=>{
  const row=(asset:string,at:number,verified=true)=>({rankingAsOf:at,pairsByDays:{30:[{
    asset,long:'Binance',short:'trade.xyz',days:30,start:at-30*DAY,end:at,
    monthlyCovered:true,selectionVerified:verified,sampleApr:-.01,validationDifference:-.004
  }]}});
  const catalog={A:row('A',end),B:row('B',end-DAY),C:row('C',end+DAY,false),D:row('D',end+3*DAY)};
  assert.equal(archiveEnd(end+2*DAY+1),end+2*DAY);
  assert.equal(archivePair(catalog,'A',30,end+2*DAY),undefined);
  assert.equal(archivePair(catalog,'A',30,end,true)?.sampleApr,.01);
  assert.equal(archivePair(catalog,'A',30,end)?.sampleApr,-.01);
  assert.equal(archivePair(catalog,'B',30,end),undefined);
  assert.equal(archivePair(catalog,'C',30,end+DAY),undefined);
});
test('venue curves preserve their own signs when user selects the reverse pair',()=>{
  const a=leg('Binance',.001),b=leg('trade.xyz',0);
  for(const e of a.events.slice(-7)) e.rate=-.005;
  b.events.push({at:start,rate:1,kind:'Special'});
  const {pair,data,apr}=comparisonSeries([a,b],'TEST',30,end,true);
  assert.equal(pair.short,'Binance');
  assert.equal(data[0].binance,.001);
  assert.equal(data[0].xyz,0);
  assert.equal(data[5].mean,null);
  assert.ok(Math.abs(data.at(-1)!.mean!+.005)<1e-10);
  assert.ok(Math.abs(data.at(-1)!.gross!+60)<1e-8);
  assert.ok(Math.abs(apr!+.073)<1e-9);
});
test('a coverage gap stops totals, daily rates resume and rolling mean needs seven days',()=>{
  const a=leg('Binance',.001),b=leg('trade.xyz',.002);
  a.coverage=[{start,end:start+9*DAY,verified:true},{start:start+10*DAY,end,verified:true}];
  const {data,pair,apr}=comparisonSeries([a,b],'TEST',30,end);
  assert.equal(pair.completeDays,29);
  assert.equal(apr,null);
  assert.equal(data[9].binance,null);
  assert.equal(data[9].xyz,.002);
  assert.equal(data[10].difference,.001);
  assert.equal(data[15].mean,null);
  assert.equal(data[16].mean,.001);
  assert.equal(data.at(-1)?.gross,null);
  assert.equal(data.at(-1)?.binanceTotal,null);
});
test('an unverified venue or another symbol never supplies a missing leg',()=>{
  const a=leg('Binance',.002),b=leg('trade.xyz',.001);
  for(const invalid of [{...b,asset:'OTHER'},{...b,unitVerified:false},{...b,mapping:'pending'}]){
    const {pair,data}=comparisonSeries([a,invalid],'TEST',30,end);
    assert.equal(pair.completeDays,0);
    assert.equal(data[0].xyz,null);
    assert.equal(data[0].binance,.002);
    assert.equal(data[0].gross,null);
  }
});

test('later outcomes cannot change initial venue direction or earlier cash flows',()=>{
 const a=leg('Binance',.001),b=leg('trade.xyz',0);
 const first=comparisonSeries([a,b],'TEST',30,end);
 for(const e of b.events.slice(12))e.rate=.01;
 b.events.push({at:end,rate:.5});
 const next=comparisonSeries([a,b],'TEST',30,end);
 assert.equal(first.pair.long,'Binance');
 assert.equal(next.pair.long,first.pair.long);
 assert.deepEqual(next.data.slice(0,12),first.data.slice(0,12));
 assert.ok(Math.abs(next.pair.rateDifference!-.15)<1e-8);
});
test('predictions expire on settlement and reject future, stale or invalid samples',()=>{
 const m={mapping:'verified',status:'trading',fundingKind:'predicted',funding:0,fundingObservedAt:end,fundingHours:1,fundingNext:end+60000} as Market;
 assert.equal(liveRate(m,end)?.rate,0);
 for(const change of [{fundingObservedAt:end+1},{fundingObservedAt:end-150001},{fundingNext:end},{fundingHours:0},{funding:NaN},{fundingKind:'historical'}])
   assert.equal(liveRate({...m,...change} as Market,end),null);
});
test('latest settlement cannot include future samples or special cash adjustments',()=>{
 const series={...leg('Binance',.01),end,updatedAt:end+1000};
 series.events.push({at:end,rate:1},{at:end-1,rate:1,kind:'Special'});
 assert.equal(lastSettlement(series,end),null);
 assert.equal(lastSettlement(series,end+1000)?.at,end-DAY);
});

test('the default list holds securities with settled records on both venues',()=>{
 const catalog={AAPL:{Binance:{count:90},'trade.xyz':{count:720}},ABBV:{Binance:{count:90}},NEW:{Binance:{count:90},'trade.xyz':{count:0}}};
 assert.deepEqual(['AAPL','ABBV','NEW','NONE'].map(id=>comparable(catalog,id)),[true,false,false,false]);
 assert.equal(comparable(undefined,'AAPL'),false);
});
