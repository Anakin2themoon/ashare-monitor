import {closedDay,validateCloses} from "../public/momentum-prices.mjs";
import {monthlyLedger} from "../public/momentum-ledger.mjs";

// Keep this page independent from the editable momentum workspace.
export function loadRebalance(pool,archive,update,fail){
 const controller=new AbortController();
 let disposed=false,worker,busy=false,last="",timer;
 async function read(url){
  const res=await fetch(url,{cache:"no-store",signal:AbortSignal.any([controller.signal,AbortSignal.timeout(15000)])});
  if(!res.ok)throw Error("HTTP "+res.status);
  return res.json();
 }
 function error(e){
  busy=false;
  if(!disposed)fail(e.message||"行情暂不可用");
 }
 async function refresh(){
  if(busy||disposed||document.hidden)return;
  busy=true;
  try{
   if(archive){
    const base="/factor-lab/monthly/"+pool.toLowerCase();
    const [strategies,tape]=await Promise.all([read(base+".json"),read(base+"-stocks.json")]);
    if(!strategies.momentum?.months?.length||!tape)throw Error("因子库账本不完整");
    if(!disposed)update({strategies,tape,warning:""});
    return;
   }
   let daily;
   try{
    const snapshot=await read("/api/longbridge/momentum");
    if(snapshot.daily){
     validateCloses(snapshot.daily);
     daily=snapshot.daily;
    }
   }catch{ /* The worker can replay the dated public snapshot independently. */ }
   if(disposed)return;
   if(last&&(!daily||daily.dates.at(-1)<=last)){
    busy=false;
    if(last<closedDay())fail("日线待更新，保留截至 "+last+" 的结果");
    return;
   }
   worker??=new Worker("/ndx-worker.mjs?v=stocks1",{type:"module"});
   worker.onerror=error;
   worker.onmessage=({data})=>{
    if(disposed)return;
    try{
     if(data.error)throw Error(data.error);
     const {momentum,classic,mining}=data.result;
     const strategies={
      momentum:{label:"12−1 动量",months:monthlyLedger(momentum,10)},
      classic:{label:"12 月动量",months:monthlyLedger(classic,10)}
     };
     if(mining)strategies.walkForward={label:"滚动选因子",months:monthlyLedger(mining.account,10)};
     if(data.asOf>=last){
      last=data.asOf;
      update({strategies,tape:data.tape,warning:data.warning||(last<closedDay()?"日线待更新":"")});
     }
     busy=false;
    }catch(e){error(e)}
   };
   worker.postMessage({config:{monthlyLedger:true,from:"2016-01-01",to:closedDay(),count:10,
    costBps:10,mine:true,trend:false,universe:pool},daily});
  }catch(e){error(e)}
 }
 void refresh();
 if(!archive)timer=setInterval(refresh,60000);
 document.addEventListener("visibilitychange",refresh);
 return ()=>{
  disposed=true;controller.abort();worker?.terminate();clearInterval(timer);
  document.removeEventListener("visibilitychange",refresh);
 };
}
