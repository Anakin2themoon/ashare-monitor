import {test} from 'node:test';
import assert from 'node:assert/strict';
import {archiveEnd,archivePair,comparisonSeries,type Series} from '../lib/funding-comparison.ts';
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
  assert.equal(archiveEnd(catalog,30,end+2*DAY),end);
  assert.equal(archivePair(catalog,'A',30,end)?.sampleApr,-.01);
  assert.equal(archivePair(catalog,'B',30,end),undefined);
  assert.equal(archivePair(catalog,'C',30,end+DAY),undefined);
});
test('venue curves preserve their own signs when training selects the reverse pair',()=>{
  const a=leg('Binance',.001),b=leg('trade.xyz',0);
  for(const e of a.events.slice(-7)) e.rate=-.005;
  b.events.push({at:start,rate:1,kind:'Special'});
  const {pair,data,apr}=comparisonSeries([a,b],'TEST',30,end);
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
