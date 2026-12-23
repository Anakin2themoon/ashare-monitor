import test from 'node:test';
import assert from 'node:assert/strict';
import { easternTimestamp, referenceInUsdt, usSession } from '../lib/equity-reference.ts';
import { DEFAULT_SETTINGS, type Snapshot, type Security } from '../lib/market-types.ts';
const us:Security={id:'AAPL',name:'Apple',code:'AAPL.US',gate:'AAPL',sector:'tech',region:'US',currency:'USD'};
const cn:Security={id:'MOUTAI',name:'茅台',code:'600519.SH',gate:'MOUTAI',sector:'消费'};
const snap={aquotes:{AAPL:{price:300,currency:'USD'},MOUTAI:{price:666}}} as unknown as Snapshot;
test('US cash price is USD and must never be divided by A-share 6.66',()=>{assert.equal(referenceInUsdt(snap,us,{...DEFAULT_SETTINGS,usdFxMode:'manual'}),300);assert.equal(referenceInUsdt(snap,cn,DEFAULT_SETTINGS),100);assert.equal(referenceInUsdt(snap,us,{...DEFAULT_SETTINGS,usdFxMode:'manual',fx:7.5}),300);assert.equal(referenceInUsdt(snap,us,{...DEFAULT_SETTINGS,usdFxMode:'manual',usdPerUsdt:.5}),600);});
test('Eastern source time resolves summer/winter DST independently of host zone',()=>{assert.equal(easternTimestamp('2026-10-20 16:00:01'),1792526401000);assert.equal(easternTimestamp('2026-12-01 16:00:00'),Date.parse('2026-12-01T21:00:00Z'));assert.equal(easternTimestamp('invalid'),null);assert.equal(easternTimestamp('2026-02-30 16:00:00'),null);});
test('US sessions include pre/post, holidays, early close and DST',()=>{assert.equal(usSession(Date.parse('2026-10-20T14:00:00Z')),'美股常规时段');assert.equal(usSession(Date.parse('2026-10-20T12:00:00Z')),'美股盘前');assert.equal(usSession(Date.parse('2026-10-20T22:00:00Z')),'美股盘后');assert.equal(usSession(Date.parse('2026-12-01T14:00:00Z')),'美股盘前');assert.equal(usSession(Date.parse('2026-12-01T15:00:00Z')),'美股常规时段');assert.equal(usSession(Date.parse('2026-11-26T15:00:00Z')),'美股休市');assert.equal(usSession(Date.parse('2026-11-27T19:00:00Z')),'美股盘后');});

test('New Year uses the Eastern trading date on both sides of midnight and across years',()=>{
 const cases=[
  ['2027-01-01T08:59:00+08:00','美股盘后'],
  ['2027-01-01T09:00:00+08:00','美股休市'],
  ['2027-01-01T13:30:00+08:00','美股休市'],
  ['2027-01-01T17:00:00+08:00','美股休市'],
  ['2027-01-01T23:00:00+08:00','美股休市'],
  ['2027-01-03T09:00:00+08:00','美股休市'],
  ['2027-01-04T09:00:00+08:00','美股夜盘'],
  ['2027-01-04T23:00:00+08:00','美股常规时段'],
 ] as const;
 for(const [at,expected] of cases)assert.equal(usSession(Date.parse(at)),expected,at);
});

test('published NYSE holidays and early closes apply only to their calendar years',()=>{
 const cases=[
  ['2027-03-26T14:30:00Z','美股休市'],
  ['2027-06-18T14:30:00Z','美股休市'],
  ['2027-07-05T14:30:00Z','美股休市'],
  ['2027-11-26T17:59:00Z','美股常规时段'],
  ['2027-11-26T18:00:00Z','美股盘后'],
  ['2027-11-26T22:00:00Z','美股休市'],
  ['2027-12-24T16:00:00Z','美股休市'],
  ['2027-12-31T15:00:00Z','美股常规时段'],
  ['2028-07-03T17:00:00Z','美股盘后'],
  ['2028-07-04T14:30:00Z','美股休市'],
  ['2028-12-25T15:00:00Z','美股休市'],
  ['2029-01-01T09:00:00+08:00','美股夜盘 · 假日待核'],
 ] as const;
 for(const [at,expected] of cases)assert.equal(usSession(Date.parse(at)),expected,at);
});
