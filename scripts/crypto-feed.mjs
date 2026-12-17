import {HOUR,coinName,minTurnover,topCount,settled,validateCrypto} from '../lib/crypto-funding.mjs';
import {registerCrypto} from './binance-public-route.mjs';

async function hl(body){
 const res=await fetch('https://api.hyperliquid.xyz/info',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(4500)});
 if(!res.ok)throw Error('Hyperliquid HTTP '+res.status);
 return res.json();
}
const index=rows=>new Map(rows.map(s=>[s.symbol,s]));
const number=x=>x==null||x===''?NaN:Number(x);
const levels=a=>a.slice(0,20).map(l=>[number(l.px??l[0]),number(l.sz??l[1])]);
function commonStep(a,b){
 const unit=1e10,x=Math.round(a*unit),y=Math.round(b*unit);
 if(!(x>0&&y>0))return NaN;
 let l=x,r=y;while(r){const remain=l%r;l=r;r=remain;}
 return (x/l)*y/unit;
}
export function universe(market,payload,now){
 const [meta,ctx]=payload;
 if(meta.universe.length!==ctx.length)throw Error('Invalid Hyperliquid universe');
 const b=index(market.specs),tickers=index(market.tickers),marks=index(market.marks),info=index(market.funding);
 let shared=0;
 const rows=[];
 for(const [i,u] of meta.universe.entries()){
  const coin=u.name,symbol=coin+'USDT',s=b.get(symbol),c=ctx[i];
  if(!coinName(coin)||u.isDelisted||u.onlyClose||s?.status!=='TRADING'||s.contractType!=='PERPETUAL'||s.underlyingType!=='COIN'||
   s.baseAsset!==coin||s.marginAsset!=='USDT'||s.quoteAsset!=='USDT'||!Number.isInteger(u.szDecimals))continue;
  const t=tickers.get(symbol),p=marks.get(symbol);
  if(!p||!t||!(c.openInterest>0)||!(Math.abs(p.indexPrice/c.oraclePx-1)<.05))continue;
  shared++;
  const bVol=number(t.quoteVolume),hVol=number(c.dayNtlVlm);
  if(!(Math.min(bVol,hVol)>=minTurnover)||now-t.closeTime>100000||t.closeTime>now||now-p.time>100000||p.time>now)continue;
  const lot=s.filters.find(f=>f.filterType==='MARKET_LOT_SIZE'),notional=s.filters.find(f=>f.filterType==='MIN_NOTIONAL');
  const hours=number(info.get(symbol)?.fundingIntervalHours);
  if(!lot||!notional||![1,2,4,8].includes(hours))continue;
  rows.push({coin,bVol,hVol,bVolAt:t.closeTime,hAt:now,bAt:p.time,hours,next:p.nextFundingTime,bMark:number(p.markPrice),hOracle:number(c.oraclePx),
   bRate:number(p.lastFundingRate),hRate:number(c.funding),step:commonStep(+lot.stepSize,10**(-u.szDecimals)),min:+lot.minQty,max:+lot.maxQty,notional:+notional.notional});
 }
 rows.sort((a,b)=>Math.min(b.bVol,b.hVol)-Math.min(a.bVol,a.hVol));
 return {shared,rows:rows.slice(0,topCount)};
}
const history=new Map();
export async function cryptoFeed(read,market,available,key){
 if(!available())return;
 const meta=await hl({type:'metaAndAssetCtxs'});
 const {shared,rows}=universe(market,meta,Date.now());
 registerCrypto(rows.map(r=>r.coin));
 const out=[],fx=market.fx?{bid:market.fx.bid,ask:market.fx.ask,at:market.fx.sourceTime}:null;
 let blocked=false;
 for(const r of rows){
  if(!available()||blocked)break;
  const {coin,bVol,hVol}=r;
  try{
   const [b,h]=await Promise.all([read('/fapi/v1/depth?symbol='+coin+'USDT&limit=50'),hl({type:'l2Book',coin})]);
   if(h.coin!==coin)throw Error('Unexpected coin');
   const row={...r,b:{at:b.T,asks:levels(b.asks),bids:levels(b.bids)},h:{at:h.time,asks:levels(h.levels[1]),bids:levels(h.levels[0])},history:history.get(coin)?.data??[]};
   if(!validateCrypto({at:Date.now(),shared,rows:[row]}))throw Error('invalid timestamps or specs');
   out.push(row);
  }catch(e){
   out.push({coin,bVol,hVol,error:'盘口或合约规格缺失'});
   console.warn('Crypto '+coin+' '+e.message);blocked=/429|403/.test(e.message);
  }
 }
 if(rows.length&&!out.length)return;
 // Keep the last complete payment buckets in memory. Backfill after books, within the shared request budget.
 let reads=0;
 for(const row of out){
  const {coin,hours}=row;
  if(blocked||!available()||reads>=6)break;
  if(row.error)continue;
  const now=Date.now(),end=Math.floor(now/(8*HOUR))*8*HOUR;
  const saved=history.get(coin);
  if(saved?.data.at(-1)?.[0]===end&&saved.hours===hours&&(!saved.data.at(-1).includes(null)||now-saved.at<10*60000))continue;
  reads++;
  try{
   const [b,h]=await Promise.all([read('/fapi/v1/fundingRate?symbol='+coin+'USDT&limit=100'),hl({type:'fundingHistory',coin,startTime:end-73*HOUR,endTime:now})]);
   row.history=settled(b,h,coin,now,hours);
   history.set(coin,{data:row.history,hours,at:now});
  }catch(e){console.warn('Crypto history '+e.message);if(/429|403/.test(e.message))break;}
 }
 const data={at:Date.now(),shared,rows:out,fx};
 if(!validateCrypto(data))throw Error('invalid crypto snapshot');
 const r=await fetch('https://ashare.date/api/crypto-funding',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},
  body:JSON.stringify(data),signal:AbortSignal.timeout(6000)});
 if(!r.ok)throw Error('Crypto upload HTTP '+r.status);
 console.log('Crypto funding '+out.length+'/'+shared+' pairs, history '+out.filter(x=>x.history?.length).length);
}
