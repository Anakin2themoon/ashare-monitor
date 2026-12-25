import test from 'node:test';
import assert from 'node:assert/strict';
import {closedDay,livePrice,validateCloses,extendCloses} from '../public/momentum-prices.mjs';
import {closeColumn} from '../scripts/momentum-closes.mjs';
import {runResearch} from '../public/ndx-research.mjs';

const now=Date.parse('2026-12-15T01:27:41Z');
const dates=['2026-11-27','2026-11-30','2026-12-01','2026-12-02','2026-12-03','2026-12-04'];
const column=[100,101,102,103,104,105];
const daily={dates,prices:{QQQ:column,SPY:column,A:column,AES:[15.03,15.03,15.04,null,null,null],
 TECH:[72.82,72.88,72.99,null,null,null],RKT:column,SN:column},observedAt:now};

test('US regular cutoff includes early closes, weekends, holiday, DST and overnight',()=>{
 for(const [time,expected] of [
  ['2026-12-15T01:27:41Z','2026-12-14'],['2026-12-15T20:59:59Z','2026-12-14'],
  ['2026-12-15T21:00:00Z','2026-12-15'],['2026-11-27T17:59:59Z','2026-11-25'],
  ['2026-11-28T04:00:00Z','2026-11-27'],['2026-07-06T20:00:00Z','2026-07-06'],
  ['2026-12-28T15:00:00Z','2026-12-24'],
 ])assert.equal(closedDay(Date.parse(time)),expected);
});
test('discard stale, future and wrong-session benchmark trades',()=>{
 const q={timestamp:new Date(now-1000).toISOString(),last_done:'123.45'};
 assert.equal(livePrice({overnight_quote:q},now,now).label,'夜盘');
 assert.equal(livePrice(q,now,now),null);
 assert.equal(livePrice({overnight_quote:q},now-2000,now),null);
 assert.equal(livePrice({overnight_quote:q},now,now+91000),null);
 assert.equal(livePrice({overnight_quote:q},now+1,now),null);
});
test('price panel rejects partial dates, future data, missing stocks and bad prices',()=>{
 assert.equal(validateCloses(daily,now),'2026-12-04');
 assert.throws(()=>validateCloses({...daily,observedAt:now+1},now));
 assert.throws(()=>validateCloses({...daily,observedAt:Date.parse('2026-12-04T17:00Z')},now));
 assert.throws(()=>validateCloses({...daily,dates:dates.filter(d=>d!=='2026-11-30')},now));
 assert.throws(()=>validateCloses(daily,now,['X']));
 assert.throws(()=>validateCloses({...daily,prices:{...daily.prices,A:[0,...column.slice(1)]}},now));
 assert.throws(()=>closeColumn([],dates,'A'));
});
test('no rewriting historical prices, and index changes and cash settlements take effect separately',()=>{
 const base={universe:'SP500',dates:dates.slice(0,2),qqq:[200,202],
  prices:new Map([['A',[200,202]],['AES',[15.03,15.03]],['TECH',[72.82,72.88]]]),
  membership:[new Set(),new Set(['A','TECH','AES'])]};
 const data=extendCloses(base,daily,now);
 assert.deepEqual([...data.prices.get('A')],[200,202,204,206,208,210]);
 assert.equal(base.dates.length,2);
 assert.equal(data.membership[2].has('SN'),false);
 assert.equal(data.membership[3].has('SN'),true);
 assert.equal(data.membership[3].has('RKT'),false);
 assert.equal(data.membership[5].has('RKT'),true);
 assert.equal(data.cashExits.get(3).get('AES'),15);
 assert.equal(data.cashExits.get(3).get('TECH'),73);
});
test('merger cash is available only on the effective day, with no missing price write-off',()=>{
 const series=Array.from({length:13},(_,i)=>new Date(Date.UTC(2025,9+i,28)).toISOString().slice(0,10)).concat(dates);
 const data={prices:new Map([['A',series.map((_,i)=>i+1)]]),membership:series.map(()=>new Set(['A'])),
  dates:series,qqq:series.map(()=>100),cashExits:new Map([[16,new Map([['A',18]])]])};
 const config={from:'2026-12-01',to:'2026-12-04',count:1,costBps:0};
 const a=runResearch(data,config).momentum;
 assert.equal(a.events.at(-1).type,'并购现金结算');
 assert.equal(a.holdings.length,0);
 assert.equal(a.cash,18/16);
 assert.equal(a.history[0].nav,1);
});

test('December index changes apply before the open on the effective date in both pools',()=>{
 const days=['2026-11-27','2026-11-30',...Array.from({length:18},(_,i)=>'2026-12-'+String(i+1).padStart(2,'0'))
  .filter(d=>![0,6].includes(new Date(d+'T12:00Z').getUTCDay())),'2026-12-21','2026-12-22'];
 const flat=days.map(()=>10),names=['QQQ','SPY','A','SN','RKT','LNG','ROIV','ARE','MOS','ANT','GM','HLT','KMB','MDLN','ALNY'];
 const feed={dates:days,prices:Object.fromEntries(names.map(t=>[t,flat])),observedAt:Date.parse('2026-12-23T01:00Z')};
 const at=(data,date)=>data.membership[data.dates.indexOf(date)];
 const base=(universe,members)=>({universe,dates:days.slice(0,2),qqq:[1,1],membership:[members,members],
  prices:new Map([...members].map(t=>[t,[5,5]]))});
 const history={LNG:new Map([['2026-11-27',19],['2026-11-30',20]])};
 const sp=extendCloses(base('SP500',new Set(['A','ARE','MOS'])),feed,feed.observedAt,history);
 assert.ok(at(sp,'2026-12-18').has('ARE')&&!at(sp,'2026-12-18').has('LNG'));
 assert.deepEqual([...at(sp,'2026-12-21')].sort(),['A','LNG','RKT','ROIV','SN']);
 // History is rescaled at the common close and never altered by the feed.
 assert.deepEqual([...sp.prices.get('LNG').slice(0,3)],[19,20,20]);
 assert.ok(Number.isNaN(sp.prices.get('ROIV')[0])&&sp.prices.get('ROIV').at(-1)===10);
 assert.ok(sp.prices.get('ARE').at(-1)>0);
 const ndx=extendCloses(base(undefined,new Set(['A','ALNY'])),feed,feed.observedAt);
 assert.ok(at(ndx,'2026-12-18').has('ALNY'));
 assert.deepEqual([...at(ndx,'2026-12-21')].sort(),['A','ANT','GM','HLT','KMB','MDLN']);
 const {LNG,...partial}=feed.prices;
 assert.throws(()=>extendCloses(base('SP500',new Set(['A'])),{...feed,prices:partial},feed.observedAt,history),/缺少续接价格 · LNG/);
});
