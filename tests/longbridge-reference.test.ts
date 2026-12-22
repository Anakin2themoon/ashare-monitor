import test from 'node:test';
import assert from 'node:assert/strict';
import {mainlandQuotes,longbridgeQuotes,loadLongbridgeReference} from '../lib/longbridge-reference.ts';
const now=Date.parse('2026-10-21T07:30:00Z');
const row={symbol:'NVDA.US',last_done:'216',timestamp:'2026-10-20T20:00:00Z',post_market_quote:{last_done:'221',timestamp:'2026-10-20T23:59:59Z'},overnight_quote:{last_done:'220.5',timestamp:'2026-10-21T07:29:50Z'}};
test('Longbridge chooses latest source trade across sessions and never creates a cash book',()=>{
 const q=longbridgeQuotes([row],['NVDA'],now).NVDA;assert.equal(q.price,220.5);assert.equal(q.session,'美股夜盘');assert.equal(q.sourceTime,Date.parse(row.overnight_quote.timestamp));assert.equal(q.bid,null);assert.equal(q.ask,null);
 const old=longbridgeQuotes([{...row,overnight_quote:null}],['NVDA'],now+60000).NVDA;assert.equal(old.sourceTime,Date.parse(row.post_market_quote.timestamp));
});
test('Longbridge rejects symbol mismatch, invalid future and unzoned timestamps and session mismatch',()=>{
 assert.deepEqual(longbridgeQuotes([{...row,symbol:'NVDA.HK'}],['NVDA'],now),{});
 assert.deepEqual(longbridgeQuotes([{symbol:'NVDA.US',last_done:1,timestamp:'2026-10-21T12:00:00Z'}],['NVDA'],now),{});
 assert.deepEqual(longbridgeQuotes([{symbol:'NVDA.US',last_done:1,timestamp:'2026-10-21 07:29:00'}],['NVDA'],now),{});
 assert.deepEqual(longbridgeQuotes([{symbol:'NVDA.US',last_done:1,timestamp:'2026-10-21T07:29:00Z'}],['NVDA'],now),{});
 const q=longbridgeQuotes([{...row,overnight_quote:{last_done:100,timestamp:'2026-10-21T06:00:00Z'}}],['NVDA'],now).NVDA;assert.equal(q.price,100);
});
test('Longbridge heartbeat offline is explicit while source timestamps remain unchanged',async()=>{
 const r=await loadLongbridgeReference(['NVDA'],async()=>Response.json({rows:[row],collectedAt:Date.now()-90001}));
 assert.equal(r.health[0].ok,false);assert.match(r.health[0].detail,/离线/);assert.equal(r.aquotes.NVDA.sourceTime,Date.parse(row.overnight_quote.timestamp));
});

test('mainland cash preserves actual trade time at lunch and rejects stale uploads and incorrect exchange codes',()=>{
 const assets=[{id:'UNITREE',code:'688836.SH',name:'宇树',gate:'',sector:''}];
 const cnRows=[{symbol:'688836.SH',timestamp:'2026-10-21T03:29:57Z',last_done:'711.96'},
  {symbol:'688836.SZ',timestamp:'2026-10-21T03:30:00Z',last_done:'2'}];
 const q=mainlandQuotes({cnRows,collectedAt:now},assets,now).UNITREE;
 assert.equal(q.price,711.96);
 assert.equal(q.sourceTime,Date.parse(cnRows[0].timestamp));
 assert.equal(q.currency,'CNY');
 assert.equal(q.bid,null);
 assert.deepEqual(mainlandQuotes({cnRows,collectedAt:now},assets,now+100000),{});
});
