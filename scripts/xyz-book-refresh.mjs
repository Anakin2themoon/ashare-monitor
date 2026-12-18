import {US_MARKETS} from './us-universe.mjs';
import {retryAfterMs} from './market-request-governor.mjs';

const dual=coin=>['xyz:CXMT','xyz:UNITREE'].includes(coin)||
 (coin.startsWith('xyz:')&&US_MARKETS[coin.slice(4)]?.Binance&&US_MARKETS[coin.slice(4)]?.['trade.xyz']===coin);

// A delayed websocket frame must never overwrite a more recent REST book.
export function acceptXyzBook(quotes,coin,book,now=Date.now()){
 const {time,levels}=book??{};
 if(book?.coin!==coin||!Number.isSafeInteger(time)||time<=0||time>now||time<=(quotes[coin]?.time??0))return false;
 if(!Array.isArray(levels)||levels.length!==2||!levels.every(side=>Array.isArray(side)&&side.length&&side.every(row=>Number.isFinite(+row?.px)&&+row.px>0&&Number.isFinite(+row?.sz)&&+row.sz>0)))return false;
 if(+levels[0][0].px>=+levels[1][0].px)return false;
 quotes[coin]={time,levels:levels.map(side=>side.slice(0,20))};
 return true;
}

// Shared collector only. At most 50 l2Book calls (100 weight) per minute,
// with bounded concurrency and a deadline relative to the minute boundary.
export function createXyzBookRefresh({fetcher=fetch,clock=Date.now}={}){
 let lastSlot=-1,until=0;
 return async xyz=>{
  const start=clock(),slot=Math.floor(start/60000),deadline=slot*60000+4800;
  if(slot===lastSlot||start<until||start>=deadline||xyz.error)return;
  lastSlot=slot;
  const stale=coin=>clock()-(xyz.quotes[coin]?.time??0)>2500;
  const pending=xyz.specs.filter(s=>!s.isDelisted&&dual(s.name)&&stale(s.name)).map(s=>s.name)
   .sort((a,b)=>Number(b==='xyz:CXMT'||b==='xyz:UNITREE')-Number(a==='xyz:CXMT'||a==='xyz:UNITREE')).slice(0,50);
  const signal=AbortSignal.timeout(Math.max(1,deadline-clock()));
  async function worker(){
   while(pending.length&&clock()<deadline&&!signal.aborted&&clock()>=until){
    const coin=pending.shift();
    if(!stale(coin))continue;
    try{
     const response=await fetcher('https://api.hyperliquid.xyz/info',{method:'POST',signal,headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'l2Book',coin})});
     if(!response.ok){
      until=Math.max(until,clock()+Math.max(response.status===403?300000:60000,retryAfterMs(response.headers.get('retry-after'),clock())));
      return;
     }
     const book=await response.json();
     acceptXyzBook(xyz.quotes,coin,book,clock());
    }catch{ return; } // Preserve the websocket timestamp and let normal freshness checks apply.
   }
  }
  await Promise.all(Array.from({length:Math.min(8,pending.length)},worker));
 };
}
