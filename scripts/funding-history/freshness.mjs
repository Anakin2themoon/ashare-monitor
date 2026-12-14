const HOUR=3600000;
// Both sources settle on the hour with millisecond jitter. Never request
// the following slot, even if a batch starts close to an hour boundary.
export function archiveCutoff(now){
 return Math.floor((now-120000)/HOUR)*HOUR+120000;
}
export function nextRun(now,ok){
 const next=archiveCutoff(now)+HOUR;
 return ok?next:Math.min(next,now+180000);
}
export async function retryNetwork(read,pause=ms=>new Promise(resolve=>setTimeout(resolve,ms))){
 for(let attempt=0;;attempt++){
  try{return await read();}
  catch(error){
   if(attempt>=2||!['TimeoutError','AbortError'].includes(error.name)&&error.message!=='fetch failed')throw error;
   await pause(2500*(attempt+1));
  }
 }
}
