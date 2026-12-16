import test from 'node:test';
import assert from 'node:assert/strict';
import archive from '../public/dividend-archive.json' with {type:'json'};
import {MIN,defaults as o,symbols,series,replay,windows,decision,estimateAt,revised,announced,projection,plan,validateFeed} from '../lib/dividend.mjs';
import {joinCloses} from '../scripts/dividend-feed.mjs';
import {binancePublicUrl} from '../scripts/binance-public-route.mjs';

const d=archive.EWY,T=d.special,p=series(d,1);
const run=(m,end=5)=>replay(d,p,T+m*MIN,T+end*MIN,o);
test('archived windows include blocked entries, zero volume bars and a missing leg',()=>{
 assert.equal(symbols.length,7);
 assert.equal(symbols.flatMap(k=>windows(archive[k],k)).length,46);
 assert.match(run(-30).reason,/禁开/);
 assert.match(run(0).reason,/禁开/);
 assert.equal(run(1).sp,0);
 assert.equal(run(1).up.toFixed(3),'6.968');
 assert.equal(run(2).thin,true);
 assert.equal(run(2).volume,3.6);
 assert.match(run(3).reason,/缺价/);
 assert.match(replay(archive.ARTY,[],0,1,o).reason,/XYZ/);
 assert.match(replay(archive.BX,series(archive.BX,1),archive.BX.special-60*MIN,archive.BX.special+60*MIN,o).reason,/禁开/);
});
test('cash flows reverse but both directions pay round-trip costs, no missing funding treated as zero',()=>{
 const r=run(-716);
 assert.equal(r.up.toFixed(3),'4.596');
 assert.equal(r.sp,0.11567*139.03);
 assert.ok(Math.abs(r.up+r.down+2*r.cost)<1e-9);
 assert.match(replay({...d,xf:[]},p,T-45*MIN,T+5*MIN,o).reason,/缺口/);
 assert.match(replay({...d,bf:[]},p,T-45*MIN,T+5*MIN,o).reason,/特殊费/);
});
test('point-in-time decision uses known announcement and waits for next bar',()=>{
 assert.equal(estimateAt('EWY',announced-1),null);
 assert.equal(estimateAt('EWY',revised-1),12.462);
 assert.equal(estimateAt('EWY',revised),16.0816);
 const a=decision('EWY',d,p,-716,o);
 const b=decision('EWY',{...d,bf:[]},p.filter(x=>x.at<=a.signal),-716,o);
 assert.equal(a.expected,b.expected);
 assert.equal(a.entry,a.signal+MIN);
 assert.equal(a.result.up.toFixed(3),'4.616');
 assert.equal(decision('EWY',d,p,1,o).dividend,0);
 assert.match(decision('EWY',d,p,1,o).reason,/量不足/);
 assert.match(decision('EWT',archive.EWT,series(archive.EWT,1),-46,o).reason,/门槛/);
});
const side={at:T,bids:[[100,20]],asks:[[100.1,20]]};
const row={trading:true,b:side,x:side,step:.1,xyzStep:.01,min:.1,max:100,notional:5,
 minutes:Array.from({length:181},(_,i)=>[T+(i-181)*MIN,100+i/100,100])};
test('feed accepts only bounded queries and completed matched candles',()=>{
 assert.ok(binancePublicUrl('/fapi/v1/klines?symbol=EWYUSDT&interval=1m&limit=181'));
 assert.equal(binancePublicUrl('/fapi/v1/klines?symbol=BTCUSDT&interval=1m&limit=181'),null);
 const bars=[-2,-1,0].map(m=>[T+MIN*m,0,0,0,10,1,0,0,2]);
 const xyz=bars.map(([t],i)=>({s:'xyz:EWY',t,n:i,v:1,c:11,i:'1m'}));
 assert.deepEqual(joinCloses(bars,xyz,'xyz:EWY',T),[[T-MIN,10,11]]);
 assert.ok(validateFeed({at:T,rows:{EWY:row}},T));
 assert.ok(!validateFeed({at:T,rows:{EWY:{...row,minutes:[[T,10,10]]}}},T));
});
test('forecast halts on stale, skewed, insufficient, or future data',()=>{
 for(const now of [T-1,T+90001])assert.match(projection(row,now,o,1).reason,/时间/);
 assert.match(projection({...row,b:{...side,at:T-5001}},T,o,1).reason,/时差/);
 assert.match(projection(row,T,{...o,qty:21},1).reason,/深度/);
 assert.match(projection({...row,minutes:[]},T,o,1).reason,/样本/);
 const r=projection({...row,minutes:[...row.minutes,[T,900,1]]},T,o,1);
 assert.equal(r.n,18);
 assert.ok(Math.abs(r.scenarios[1].gap-0.1)<1e-6);
 assert.ok(r.scenarios[1].net<0);
});
test('what-if thresholds solve both legs and reject assumed reduce-only period',()=>{
 for(const dir of [1,-1]){
  const live=projection(row,T,o,dir);
  const sim=plan(live,o,dir,T+60*MIN,T,1,0,0);
  const zero=plan(live,o,dir,T+60*MIN,T,1,sim.breakEven,0);
  assert.ok(Math.abs(zero.unit)<1e-9);
  const atLimit=plan({...live,B:sim.limit,entry:sim.limit-live.X},o,dir,T+60*MIN,T,1,0,0);
  assert.ok(Math.abs(atLimit.unit-o.threshold)<1e-9);
  assert.match(plan(live,o,dir,T+30*MIN,T,1,0,0).reason,/只减仓/);
 }
});
