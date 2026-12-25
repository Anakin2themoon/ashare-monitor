import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {reviewedMembers,reviewedPrices} from '../scripts/weekly-actions.mjs';
import {split} from '../public/research-corrections.mjs';
import {indexChanges} from '../public/index-changes.mjs';
import {additionHistory} from '../public/index-additions.mjs';
import {isTradingDay} from '../public/market-calendars.mjs';
import {identityResolver} from '../scripts/research-panel.mjs';

test('browser and weekly job use the registered split closes',()=>{
 const {ticker,ratio,anchor,postSplit}=JSON.parse(readFileSync(new URL('../docs/factor-experiments/sndk-2026-11-split.json',import.meta.url)));
 assert.deepEqual(split,{ticker,ratio,anchor,postSplit});
});

test('members are matched to the security trading on that date',()=>{
 const dates=['2010-01-04','2013-10-29','2013-11-04','2016-08-17','2020-01-02'];
 const prices=new Map([['DELL-201310',[1,1,null,null,null]],['DELL',[null,null,null,1,1]],
  ['FOX-201903',[1,1,1,1,null]],['FOX',[null,null,null,1,1]],['META',[null,1,1,1,1]]]);
 const resolve=identityResolver(dates,prices,[{ticker:'FB',series:'META'}]);
 assert.equal(resolve('DELL','2010-01-04'),'DELL-201310');
 assert.equal(resolve('DELL','2013-11-04'),'DELL-201310');
 assert.equal(resolve('DELL','2020-01-02'),'DELL');
 assert.equal(resolve('FOX','2016-08-17'),'FOX-201903');
 assert.equal(resolve('FOX','2020-01-02'),'FOX');
 assert.equal(resolve('FB','2013-10-29'),'META');
 assert.equal(resolve('MSFT','2020-01-02'),'MSFT');
});

test('research membership corrections start on the effective session without mutating earlier snapshots',()=>{
 const shared=new Set(['EA','KHC','WBD','MSFT']);
 const members=d=>[...reviewedMembers('2026-'+d,shared)].sort();
 assert.deepEqual(members('06-26'),['EA','KHC','MSFT','WBD']);
 assert.deepEqual(members('06-29'),['EA','HONA','KHC','MSFT','WBD']);
 assert.deepEqual(members('07-06'),members('06-29'));
 assert.deepEqual(members('07-07'),['EA','HONA','KHC','MSFT','SPCX','WBD']);
 assert.deepEqual(members('08-04'),members('07-07'));
 assert.deepEqual(members('08-05'),['HONA','KHC','MSFT','SPCX','WBD']);
 assert.deepEqual(members('09-14'),['HONA','MSFT','SPCX','WBD']);
 assert.deepEqual(members('10-08'),members('09-14'));
 assert.deepEqual(members('10-09'),['HONA','MRNA','MSFT','SPCX']);
 assert.deepEqual(members('11-30'),members('10-09'));
 assert.deepEqual(members('12-18'),members('10-09'));
 assert.deepEqual([...shared],['EA','KHC','WBD','MSFT']);
});

test('cash mergers are recognized once with no future prices or synthetic quotes',()=>{
 const dates=['2026-08-04','2026-08-05','2026-10-05','2026-10-06','2026-10-07'];
 const prices=new Map([['EA',[209.7,null,null,null,null]],['WBD',[28,29,30.95,null,null]]]);
 const {cashExits}=reviewedPrices({dates,prices});
 assert.equal(cashExits.size,2);
 assert.equal(cashExits.get(1).get('EA'),210);
 assert.equal(cashExits.get(3).get('WBD'),31.01666668);
 assert.equal(prices.get('EA')[1],null);
 assert.equal(reviewedPrices({dates:dates.slice(0,1),prices}).cashExits.size,0);
 prices.get('EA')[0]=195;
 assert.throws(()=>reviewedPrices({dates,prices}),/merger price basis/);
});

test('verified split closes fill gaps only on known dates and on the same price basis',()=>{
 const dates=['2026-11-19','2026-11-20','2026-11-23','2026-12-01'];
 for(const row of [[755.16/8,null,87.711,null],Float64Array.from([755.16/8,NaN,87.711,NaN])]){
  const prices=new Map([['SNDK',row]]);
  reviewedPrices({dates,prices});
  assert.equal(row[1],79.24);assert.equal(row[2],87.711);assert.ok(!row[3]);
  row[0]=755.16;row[1]=0;
  assert.throws(()=>reviewedPrices({dates,prices}),/price basis/);
 }
});

test('securities restored by a correction are also collected daily',()=>{
 const symbols=JSON.parse(readFileSync(new URL('../data/momentum-symbols.json',import.meta.url)));
 assert.deepEqual(symbols,[...symbols].sort());
 assert.equal(new Set(symbols).size,symbols.length);
 // SPCX has been a member without prices since July. Every other change must be collected.
 const changed=indexChanges.flatMap(c=>[...c.added,...(c.effective>='2026-12-01'?c.removed:[])]).filter(t=>t!=='SPCX');
 for(const ticker of ['SNDK',...changed])assert.ok(symbols.includes(ticker),ticker);
});

test('index changes are dated trading sessions and additions carry usable history',()=>{
 for(const {effective,added,removed} of indexChanges){
  assert.equal(isTradingDay('US',effective),true,effective);
  assert.ok(added.every(t=>!removed.includes(t)));
 }
 const december=indexChanges.filter(c=>c.effective>='2026-12-01').flatMap(c=>c.added);
 assert.deepEqual(Object.keys(additionHistory).sort(),december.sort());
 for(const [ticker,closes] of Object.entries(additionHistory)){
  assert.ok([...closes.values()].every(p=>p>0),ticker);
  assert.equal([...closes.keys()].at(-1),'2026-12-24',ticker);
  assert.ok([...closes.keys()].every(d=>d&&isTradingDay('US',d)!==false||d<'2026-01-01'),ticker);
 }
 assert.ok(additionHistory.LNG.has('2025-12-31')&&!additionHistory.ANT.has('2026-11-18'));
});

test('Nasdaq-100 annual reconstitution reaches the weekly panel members',()=>{
 const before=new Set(['MSFT','ALNY','CRWV','DXCM','MCHP','ODFL']);
 assert.ok(reviewedMembers('2026-12-18',before).has('ALNY'));
 assert.deepEqual([...reviewedMembers('2026-12-21',before)].sort(),['ANT','GM','HLT','HONA','KMB','MDLN','MRNA','MSFT','SPCX']);
});
