const symbols=['CXMTUSDT','UNITREEUSDT','ZHONGJIUSDT','NVDAUSDT'];
const streams=[
 {kind:'book',group:'public',event:'bookTicker'},
 {kind:'funding',group:'market',event:'markPrice@1s'},
] as const;
type StreamResult={kind:string;status:number|null;events:Record<string,number>;error?:string};
type Attempt={scheduledAt:number;observedAt:number;streams:StreamResult[]};
export type StreamReport={status:'running'|'passed'|'failed';runs:Attempt[]};

async function collectStream({kind,group,event}:typeof streams[number]):Promise<StreamResult>{
 const report:StreamResult={kind,status:null,events:{}};
 const url='https://fstream.binance.com/'+group+'/stream?streams='+symbols.map(s=>s.toLowerCase()+'@'+event).join('/');
 try{
  const response=await fetch(url,{headers:{Upgrade:'websocket'},redirect:'manual',signal:AbortSignal.timeout(5000)});
  report.status=response.status;
  const socket=response.webSocket;
  if(!socket)return {...report,error:'WebSocket upgrade rejected'};
  await new Promise<void>(resolve=>{
   const finish=()=>{
    clearTimeout(timer);
    try{socket.close(1000,'Probe finished');}catch{}
    resolve();
   };
   const timer=setTimeout(finish,9000);
   socket.addEventListener('close',finish);
   socket.addEventListener('error',finish);
   socket.addEventListener('message',message=>{
    try{
     const row=JSON.parse(String(message.data)).data;
     if(!row||!symbols.includes(row.s))return;
     const age=Date.now()-row.E;
     if(!Number.isSafeInteger(row.E)||age< -5000||age>30000)return;
     const valid=kind==='book'?
      row.e==='bookTicker'&&Number(row.b)>0&&Number(row.a)>=Number(row.b):
      row.e==='markPriceUpdate'&&typeof row.r==='string'&&row.r.trim()!==''&&Number.isFinite(Number(row.r));
     if(!valid)return;
     report.events[row.s]=row.E;
     if(Object.keys(report.events).length===symbols.length)finish();
    }catch{/* Ignore frames that are not Binance market events. */}
   });
   socket.accept();
  });
  if(Object.keys(report.events).length!==symbols.length)report.error='Missing fresh contract events';
 }catch(error){
  report.error=error instanceof Error?error.message.slice(0,180):'Stream request failed';
 }
 return report;
}

export async function runBinanceStreamTrial(scheduledAt:number,previous?:StreamReport):Promise<StreamReport>{
 const old=previous?.runs??[];
 const last=old.at(-1);
 if(previous&&(previous.status!=='running'||(last&&scheduledAt<=last.scheduledAt)))return previous;
 const results=await Promise.all(streams.map(collectStream));
 const runs=[...old,{scheduledAt,observedAt:Date.now(),streams:results}];
 const failed=results.some(result=>result.error||
  (last&&symbols.some(symbol=>result.events[symbol]<=(last.streams.find(s=>s.kind===result.kind)?.events[symbol]??0))));
 return {status:failed?'failed':runs.length===3?'passed':'running',runs};
}
