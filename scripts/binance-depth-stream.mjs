import {reconnectDelay} from './ws-retry.mjs';

// Books of the futures "public" route. The legacy /stream path still opens but sends
// nothing since 2026-04-23.
const endpoint='wss://fstream.binance.com/public/stream?streams=';
const levels=20;

export function streamBook(message,wanted,now){
 const data=message?.data;
 if(!data||!wanted.has(data.s)||!Array.isArray(data.b)||!Array.isArray(data.a)||!data.b.length||!data.a.length)return null;
 if(!Number.isSafeInteger(data.E)||data.E<=0||data.E>now+1000||now-data.E>10_000)return null;
 return [data.s,{E:data.E,T:data.T,bids:data.b,asks:data.a}];
}

// Multi-level books for one sampling round, taken while the quotes are read. A book
// fetched later by REST is always older than the next round's best quote, so it can
// never be used together with it.
export function createDepthStream({open=url=>new WebSocket(url),clock=Date.now,timeoutMs=2500}={}){
 let failures=0,retryAt=0;
 return {
  // Resolves to {} on any failure. The REST rotation then remains the only source.
  capture(symbols){
   if(!symbols.length||clock()<retryAt)return Promise.resolve({});
   return new Promise(resolve=>{
    const wanted=new Set(symbols),books={};
    let socket,timer,done=false;
    const finish=()=>{
     if(done)return;
     done=true;
     clearTimeout(timer);
     try{socket?.close();}catch{}
     if(Object.keys(books).length)failures=0;
     else retryAt=clock()+reconnectDelay(++failures);
     resolve(books);
    };
    timer=setTimeout(finish,timeoutMs);
    try{
     socket=open(endpoint+symbols.map(s=>s.toLowerCase()+'@depth'+levels+'@500ms').join('/'));
     socket.onmessage=event=>{
      if(done)return;
      try{
       const found=streamBook(JSON.parse(event.data),wanted,clock());
       if(!found)return;
       books[found[0]]=found[1];
       if(Object.keys(books).length===wanted.size)finish();
      }catch{}
     };
     socket.onerror=finish;
     socket.onclose=finish;
    }catch{finish();}
   });
  },
  state:()=>({failures,retryAt}),
 };
}

// REST work for the rest of the minute. Books already streamed are skipped, so the
// budget goes to open interest and to contracts without a stream, oldest first.
export function researchQueue(symbols,depths,openInterests,now,{depthMs,openInterestMs}){
 const age=at=>at>0?now-at:Infinity;
 return symbols.map(symbol=>{
  const book=age(depths[symbol]?.E??depths[symbol]?.T),oi=age(openInterests[symbol]?.time);
  return {symbol,depth:book>=depthMs,openInterest:oi>=openInterestMs,wait:Math.max(book>=depthMs?book:0,oi>=openInterestMs?oi:0)};
 }).filter(row=>row.depth||row.openInterest).sort((a,b)=>b.wait===a.wait?0:b.wait-a.wait);
}
