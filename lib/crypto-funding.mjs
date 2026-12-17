export const HOUR=3600000;
export const minTurnover=5e6, topCount=20;
export const cryptoDefaults={hours:24,perLeg:5000,bFee:5,hFee:4.5,slip:1};
const positive=x=>Number.isFinite(x)&&x>0;
const fresh=(at,now,ms=100000)=>Number.isSafeInteger(at)&&at<=now&&now-at<=ms;
export const coinName=k=>typeof k==='string'&&/^[A-Z][A-Z0-9]{0,17}$/.test(k);
const validLevels=a=>Array.isArray(a)&&a.length<=20&&a.every(p=>Array.isArray(p)&&p.length===2&&p.every(positive));
export function validateCrypto(data,now=Date.now()){
 if(!fresh(data?.at,now)||!Array.isArray(data.rows)||data.rows.length>topCount||!Number.isInteger(data.shared)||data.shared<data.rows.length)return false;
 if(data.fx&&(!positive(data.fx.bid)||!(data.fx.ask>=data.fx.bid)||!Number.isSafeInteger(data.fx.at)||data.fx.at>data.at))return false;
 const seen=new Set();
 for(const r of data.rows){
  if(!coinName(r?.coin)||seen.has(r.coin)||![r.bVol,r.hVol].every(n=>Number.isFinite(n)&&n>=minTurnover))return false;
  seen.add(r.coin);
  if(r.error){if(typeof r.error!=='string'||r.error.length>60)return false;continue;}
  if(![r.bMark,r.hOracle,r.step,r.min,r.max,r.notional].every(positive)||![1,2,4,8].includes(r.hours)||
   ![r.bRate,r.hRate].every(n=>Number.isFinite(n)&&Math.abs(n)<1)||![r.bAt,r.hAt,r.bVolAt,r.b.at,r.h.at].every(t=>Number.isSafeInteger(t)&&t<=data.at)||
   !Number.isSafeInteger(r.next)||![r.b,r.h].every(s=>validLevels(s.bids)&&validLevels(s.asks)))return false;
  if(!Array.isArray(r.history)||r.history.length>9||!r.history.every(([t,b,h],i)=>Number.isSafeInteger(t)&&t% (8*HOUR)===0&&t<=data.at&&
   (!i||t>r.history[i-1][0])&&[b,h].every(v=>v===null||Number.isFinite(v))))return false;
 }
 return true;
}
// Compare actual payments in each completed (start,end] UTC bucket. Never prorate a missing payment.
export function settled(b,h,coin,now,hours){
 const end=Math.floor(now/(8*HOUR))*8*HOUR;
 function index(rows,binance){
  const map=new Map();
  for(const r of rows){
   const at=binance?r.fundingTime:r.time;
   if(!Number.isSafeInteger(at)||at>now||at%HOUR>60000||r.fundingRate==null||r.fundingRate==='')continue;
   if(binance?(r.symbol!==coin+'USDT'||r.rateType&&r.rateType!=='Regular'):r.coin!==coin)continue;
   const key=Math.floor(at/HOUR),n=Number(r.fundingRate);
   map.set(key,map.has(key)||!Number.isFinite(n)?null:n);
  }
  return map;
 }
 const left=index(b,true),right=index(h,false);
 function sum(map,t,interval){
  let total=0;
  for(let i=0;i<8;i++){
   const v=map.get(t/HOUR-i);
   if(i%interval!==0){if(v!==undefined)return null;continue;}
   if(!Number.isFinite(v))return null;
   total+=v;
  }
  return total;
 }
 return Array.from({length:9},(_,i)=>{const t=end-(8-i)*8*HOUR;return [t,sum(left,t,hours),sum(right,t,1)];});
}
function fill(levels,q){
 let left=q,notional=0;
 for(const [price,size] of levels){
  const take=Math.min(size,left);notional+=take*price;left-=take;
  if(left<=q*1e-10)return notional/q;
 }
 return null;
}
function depth(side){
 return side.bids[0]?.[0]>0&&side.asks[0]?.[0]>side.bids[0][0]&&
  ['bids','asks'].every(k=>side[k].every(([p,q],i)=>positive(p)&&positive(q)&&(!i||(k==='bids'?p<side[k][i-1][0]:p>side[k][i-1][0]))));
}
export function analyze(r,fx,now,o=cryptoDefaults){
 const stop=reason=>({reason,coin:r.coin});
 if(r.error)return stop(r.error);
 if(![r.bAt,r.hAt,r.bVolAt].every(at=>fresh(at,now))||!(r.next>now&&r.next<=r.bAt+r.hours*HOUR)||
    Math.floor(now/HOUR)!==Math.floor(r.hAt/HOUR))return stop('费率或成交额待更新');
 if(!fx||!fresh(fx.at,now)||!positive(fx.bid)||!(fx.ask>=fx.bid))return stop('汇率待更新');
 if(!fresh(r.b.at,now)||!fresh(r.h.at,now)||Math.abs(r.b.at-r.h.at)>5000)return stop('盘口不同步');
 if(!depth(r.b)||!depth(r.h))return stop('盘口缺失');
 if(!positive(o.perLeg)||![8,24,72,168].includes(o.hours)||![o.bFee,o.hFee,o.slip].every(n=>Number.isFinite(n)&&n>=0&&n<=100))return stop('参数无效');
 const mid=(fx.bid+fx.ask)/2;
 if(Math.abs(r.bMark/(r.hOracle*mid)-1)>.05)return stop('跨所价格异常');
 const maxQty=o.perLeg/Math.max(r.b.asks[0][0],r.h.asks[0][0]*fx.ask);
 let qty=Math.floor(maxQty/r.step+1e-10)*r.step;
 const books=[r.b.asks,r.b.bids,r.h.asks,r.h.bids];
 let prices;
 for(let i=0;i<5;i++){
  if(!(qty>=r.min&&qty<=r.max))return stop('数量限制');
  prices=books.map(a=>fill(a,qty));
  if(prices.some(p=>!positive(p)))return stop('深度不足');
  const affordable=o.perLeg/Math.max(prices[0],prices[2]*fx.ask);
  if(qty<=affordable+1e-12)break;
  qty=Math.floor(affordable/r.step)*r.step;
  if(i===4)return stop('超出预算');
 }
 const [ba,bb,ha,hb]=prices;
 if(qty*bb<r.notional||qty*hb<10)return stop('低于最低名义');
 const countB=Math.floor((now+o.hours*HOUR-r.next)/(r.hours*HOUR))+1;
 const countH=o.hours;
 const spread=qty*(ba-bb+(ha-hb)*mid);
 const fees=qty*((ba+bb)*o.bFee+(ha+hb)*fx.ask*o.hFee)/10000;
 const slip=qty*((ba+bb)+(ha+hb)*fx.ask)*o.slip/10000;
 const cost=fees+spread+slip;
 const sides=[1,-1].map(d=>{
  // +1 shorts Binance, longs Hyperliquid. Positive funding is paid by longs.
  const b=d*r.bMark*r.bRate*qty*countB;
  const native=-d*r.hOracle*r.hRate*qty*countH;
  const h=native*(native>=0?fx.bid:fx.ask);
  const gross=b+h,net=gross-cost;
  return {d,b,h,gross,net,roi:net/(2*o.perLeg),bEntry:d===1?bb:ba,hEntry:d===1?ha:hb};
 });
 const best=sides[0].net>=sides[1].net?sides[0]:sides[1];
 const b8=r.bRate*8/r.hours,h8=r.hRate*8;
 return {reason:null,coin:r.coin,b8,h8,edge:Math.abs(b8-h8),qty,countB,countH,spread,fees,slip,cost,sides,best,
  adverse:best.net/qty,nextH:(Math.floor(now/HOUR)+1)*HOUR,breakeven:best.gross>0?cost*o.hours/best.gross:null};
}
