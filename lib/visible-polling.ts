export function startVisiblePolling(doc:Pick<Document,'hidden'|'addEventListener'|'removeEventListener'>,task:()=>unknown,period:number,timers:{setInterval:typeof setInterval;clearInterval:typeof clearInterval}=globalThis){
 let pending=false,stopped=false;
 const run=async()=>{if(stopped||doc.hidden||pending)return;pending=true;try{await task();}finally{pending=false;}};
 const wake=()=>{void run();};
 const timer=timers.setInterval(wake,period);doc.addEventListener('visibilitychange',wake);
 return ()=>{stopped=true;timers.clearInterval(timer);doc.removeEventListener('visibilitychange',wake);};
}
