import {US_MARKETS} from './us-universe.mjs';
import {waitForSourceTime} from './source-time.mjs';
import {createHyperliquidReader} from './hyperliquid-requests.mjs';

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

// One bounded pass per minute, including when the WebSocket is reconnecting.
export function createXyzBookRefresh({clock=Date.now,read=createHyperliquidReader('books',{clock}).read}={}){
 let lastSlot=-1;
 return async xyz=>{
  const start=clock(),slot=Math.floor(start/60000),deadline=Math.min(start+4000,(slot+1)*60000-500);
  if(slot===lastSlot||start>=deadline)return;
  lastSlot=slot;
  const age=coin=>clock()-(xyz.quotes[coin]?.time??0);
  const stale=coin=>age(coin)>(dual(coin)?2500:60_000);
  const pending=xyz.specs.filter(s=>!s.isDelisted&&stale(s.name)).map(s=>s.name)
   .sort((a,b)=>Number(!xyz.quotes[b])-Number(!xyz.quotes[a])||
    Number(dual(b))-Number(dual(a))||age(b)-age(a)).slice(0,60);
  const signal=AbortSignal.timeout(Math.max(1,deadline-clock()));
  async function worker(){
   while(pending.length&&clock()<deadline&&!signal.aborted){
    const coin=pending.shift();
    if(!stale(coin))continue;
    try{
     const book=await read({type:'l2Book',coin},{signal});
     await waitForSourceTime([book?.time],{clock});
     acceptXyzBook(xyz.quotes,coin,book,clock());
    }catch{ return; } // Preserve the websocket timestamp and let normal freshness checks apply.
   }
  }
  await Promise.all(Array.from({length:Math.min(8,pending.length)},worker));
 };
}
