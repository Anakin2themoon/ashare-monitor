import test from 'node:test';import assert from 'node:assert/strict';
import {advancePaper,initialPaper,paperWindow,type PaperFrame,type PaperState} from '../lib/paper-strategy.ts';
import {LIVE_STATUS,requirePaperMode} from '../lib/trading-modes.ts';
const at=Date.parse('2026-10-22T12:00:00Z'),open=Date.parse('2026-10-22T13:30:00Z');
function frame(now=at):PaperFrame{return {now,binanceAt:now,cashCollectedAt:now,fx:{usdPerU:1,at:now},scheduleAt:now,historyAt:now,funding:[],sessions:[{startTime:open-13.5*3600000,endTime:open-5.5*3600000,type:'OVERNIGHT'},{startTime:open-5.5*3600000,endTime:open,type:'PRE_MARKET'},{startTime:open,endTime:open+6.5*3600000,type:'REGULAR'}],quotes:[{asset:'NVDA',symbol:'NVDAUSDT',us:true,status:'TRADING',bid:103,ask:103.1,bidQty:1000,askQty:1000,bookAt:now,cash:100,cashAt:now,cashSession:'美股盘前',delayed:false,tick:.01,step:.01,minQty:.01,maxQty:100000,minNotional:5,rulesAt:now,mark:103.05,markAt:now,fundingNext:open-1800000}]};}
function entered(change?:(f:PaperFrame)=>void):PaperState{let s=initialPaper(at);for(let i=0;i<3;i++){const f=frame(at+i*10000);change?.(f);s=advancePaper(s,f);}assert.equal(s.positions.length,1);return s;}
test('US official schedule controls window, DST, weekends/holidays, and pre-open cutoffs',()=>{
 assert.equal(paperWindow(frame().sessions,at).canEnter,true);
 assert.equal(paperWindow(frame().sessions,open-15*60000).canEnter,false);
 assert.equal(paperWindow([],at).canEnter,false);
 const winter=Date.parse('2026-12-01T14:30:00Z'),sessions=[{startTime:winter-5.5*3600000,endTime:winter,type:'PRE_MARKET'},{startTime:winter,endTime:winter+6.5*3600000,type:'REGULAR'}];
 assert.equal(paperWindow(sessions,winter-3600000).closeAt,Date.parse('2026-12-01T14:25:00Z'));
 assert.equal(paperWindow([{startTime:at-3600000,endTime:at+86400000,type:'NO_TRADING'}],at).canEnter,false);
});
test('entry strictly above 2%, not midpoint/touch, requires 3 distinct cash+book quotes and 20 seconds',()=>{
 let s=initialPaper(at);for(let i=0;i<5;i++){const f=frame(at+i*10000);f.quotes[0].bid=102;f.quotes[0].ask=102.1;s=advancePaper(s,f);}assert.equal(s.positions.length,0);
 s=initialPaper(at);for(let i=0;i<3;i++){const f=frame(at+i*10000);f.quotes[0].bookAt=at;f.quotes[0].cashAt=at;s=advancePaper(s,f);}assert.equal(s.positions.length,0);
 s=entered();assert.equal(s.positions[0].side,'SHORT');assert.ok(s.positions[0].openedQty*s.positions[0].entryPrice<=2000);assert.equal(s.events.filter(e=>e.type==='LIMIT_PLACED').length,1);assert.ok(s.positions[0].limit<s.positions[0].entryPrice);assert.equal(s.positions[0].closeAt,open-300000);
});
test('discount enters long and USDT/USD conversion prevents false premium',()=>{
 const s=entered(f=>{f.quotes[0].bid=96.9;f.quotes[0].ask=97;});assert.equal(s.positions[0].side,'LONG');assert.equal(s.positions[0].limit,99.8);
 const f=frame();f.fx!.usdPerU=.98;f.quotes[0].bid=102;f.quotes[0].ask=102.1;
 const n=advancePaper(initialPaper(at),f);assert.equal(n.candidates[0].side,null);
});
test('stale/delayed/wrong-session reference, invalid identity/FX/schedule/size never enter',()=>{
 for(const change of [(f:PaperFrame)=>{f.quotes[0].cashAt=f.now-61000;},(f:PaperFrame)=>{f.quotes[0].delayed=true;},(f:PaperFrame)=>{f.quotes[0].cashSession='美股常规时段';},(f:PaperFrame)=>{f.quotes[0].us=false;},(f:PaperFrame)=>{f.fx=null;},(f:PaperFrame)=>{f.scheduleAt=0;},(f:PaperFrame)=>{f.quotes[0].bidQty=.1;},(f:PaperFrame)=>{f.quotes[0].fundingNext=f.now+30000;},(f:PaperFrame)=>{f.quotes[0].cashAt=f.now+30000; }]){
  let s=initialPaper(at);for(let i=0;i<3;i++){const f=frame(at+i*10000);change(f);s=advancePaper(s,f);}assert.equal(s.positions.length,0);
 }
});
test('resting close is reduce-only: touch cannot fill, subsequent through fills at limit and pays fees',()=>{
 let s=entered();let f=frame(at+30000);f.quotes[0].ask=s.positions[0].limit;f.quotes[0].bid=f.quotes[0].ask-.1;s=advancePaper(s,f);assert.equal(s.positions[0].status,'OPEN');
 f=frame(at+40000);f.quotes[0].ask=s.positions[0].limit-.02;f.quotes[0].bid=f.quotes[0].ask-.1;s=advancePaper(s,f);
 const p=s.positions[0];assert.equal(p.status,'CLOSED');assert.equal(p.qty,0);assert.equal(p.fills[0].price,p.limit);assert.equal(p.exitReason,'收敛限价成交');
 assert.ok(Math.abs(s.balance-(10000+p.gross-p.fees+p.funding))<1e-8);assert.ok(p.fees>0);assert.ok(p.gross>0);
});
test('pre-open IOC closes independently of stale cash, and unknown liquidity stays overdue instead of fake fill',()=>{
 let s=entered(),f=frame(open-300000);f.quotes[0].cashAt=at;s=advancePaper(s,f);assert.equal(s.positions[0].status,'CLOSED');assert.equal(s.positions[0].exitReason,'开盘前强制退出');
 s=entered();f=frame(open-300000);f.binanceAt=0;s=advancePaper(s,f);assert.equal(s.positions[0].status,'OPEN');assert.ok(s.positions[0].pendingExit);
 f=frame(open+1000);f.binanceAt=0;s=advancePaper(s,f);assert.equal(s.deadlineBreaches,1);assert.equal(s.positions[0].qty,s.positions[0].openedQty);
 f=frame(open+2000);f.binanceAt=0;s=advancePaper(s,f);assert.equal(s.deadlineBreaches,1);
});
test('partial exits do not reuse depth, restart/repeated callbacks are idempotent and never reverse position',()=>{
 let s=entered(),f=frame(at+30000);f.quotes[0].ask=106;f.quotes[0].askQty=1;s=advancePaper(s,f);
 const qty=s.positions[0].qty;assert.equal(s.positions[0].fills.length,1);assert.ok(qty>0&&qty<s.positions[0].openedQty);
 assert.deepEqual(advancePaper(JSON.parse(JSON.stringify(s)),f),s);
 f=frame(at+40000);f.quotes[0].bookAt=at+30000;f.quotes[0].ask=106;f.quotes[0].askQty=1;s=advancePaper(s,f);assert.equal(s.positions[0].qty,qty);
});
test('NO_TRADING never fabricates an exit even if exchange status still says TRADING',()=>{
 let s=entered();const f=frame(open-300000);f.sessions=[{startTime:open-3600000,endTime:open+3600000,type:'NO_TRADING'}];s=advancePaper(s,f);assert.equal(s.positions[0].status,'OPEN');assert.equal(s.positions[0].pendingExit,'开盘前强制退出');
});
test('daily loss and drawdown enforce exits; pause cannot enable live execution',()=>{
 let s=entered();s.balance=9700;s=advancePaper(s,frame(at+30000));assert.equal(s.positions[0].status,'CLOSED');assert.ok(s.candidates.every(c=>c.reasons.length));
 s=entered();s.balance=9400;s=advancePaper(s,frame(at+30000));assert.equal(s.halted,true);assert.equal(s.positions[0].status,'CLOSED');
 s=entered();s.enabled=false;s=advancePaper(s,frame(at+30000));assert.equal(s.positions[0].exitReason,'模拟账户暂停退出');
 assert.equal(LIVE_STATUS.ordersAllowed,false);assert.throws(()=>requirePaperMode('live'));assert.doesNotThrow(()=>requirePaperMode('paper'));
});
test('actual funding settles once and late funding reconciles closed trades, forecasts never create income',()=>{
 let s=entered(),f=frame(open-1800000);s=advancePaper(s,f);assert.equal(s.fundingTotal,0);assert.equal(s.positions[0].fundingUnresolved,true);
 const due=open-1800000;f=frame(open-300000);s=advancePaper(s,f);assert.equal(s.positions[0].status,'CLOSED');
 f=frame(open-290000);f.funding=[{symbol:'NVDAUSDT',fundingTime:due,fundingRate:.001,markPrice:103}];s=advancePaper(s,f);
 const actual=s.positions[0].openedQty*103*.001;assert.ok(Math.abs(s.fundingTotal-actual)<1e-10);assert.equal(s.positions[0].fundingUnresolved,false);
 const balance=s.balance;f=frame(open-280000);f.funding=[{symbol:'NVDAUSDT',fundingTime:due,fundingRate:.001,markPrice:103}];s=advancePaper(s,f);assert.equal(s.balance,balance);
});
test('stale inputs after a scheduler gap stop adding risk and force pending positions to unwind',()=>{
 let s=entered();const f=frame(at+120000);s=advancePaper(s,f);assert.equal(s.positions[0].status,'CLOSED');assert.equal(s.positions[0].exitReason,'行情中断/调度延迟退出');
});
test('wide spreads cannot trigger a false profitable convergence entry',()=>{
 let s=initialPaper(at);for(let i=0;i<3;i++){const f=frame(at+i*10000);f.quotes[0].ask=106;s=advancePaper(s,f);}assert.equal(s.positions.length,0);assert.ok(s.candidates[0].reasons.some(r=>r.includes('25bps')));
});
test('unexpected regular-session start never lets a position wait for its old deadline',()=>{
 let s=entered();const f=frame(at+30000);f.sessions=[{startTime:at+25000,endTime:open+3600000,type:'REGULAR'}];s=advancePaper(s,f);assert.equal(s.positions[0].status,'CLOSED');assert.equal(s.positions[0].exitReason,'常规盘已开始，立即退出');assert.equal(s.deadlineBreaches,1);
});
test('portfolio capital and concurrent position caps hold across multiple simultaneous symbols',()=>{
 let s=initialPaper(at);for(let i=0;i<3;i++){const f=frame(at+i*10000);f.quotes=['NVDA','AAPL','MSFT','TSLA'].map(asset=>({...f.quotes[0],asset,symbol:asset+'USDT'}));s=advancePaper(s,f);}
 assert.equal(s.positions.filter(p=>p.status==='OPEN').length,3);assert.ok(s.positions.reduce((a,p)=>a+p.qty*p.entryPrice,0)<=6000);assert.equal(s.balance,s.equity-s.positions.reduce((a,p)=>a+p.unrealized,0));
});
