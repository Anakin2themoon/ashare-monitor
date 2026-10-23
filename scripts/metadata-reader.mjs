import {retryAfterMs} from './market-request-governor.mjs';
export function createMetadataReader({fetcher=(...args)=>fetch(...args),clock=Date.now}={}){
 /** @type {Record<string,{requests:number,until:number,failures:number,lastSuccess:number,status:number}>} */
 const state={};
 return {state,async read(provider,url,body){
  const s=state[provider]??={requests:0,until:0,failures:0,lastSuccess:0,status:0};
  if(s.until>clock())throw Error(provider+' 冷却至 '+new Date(s.until).toISOString()+'，不调用上游');
  let response;try{
   s.requests++;response=await fetcher(url,{signal:AbortSignal.timeout(12000),headers:{Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},...(body?{method:'POST',body:JSON.stringify(body)}:{})});
   if(!response.ok)throw Error(provider+' HTTP '+response.status);
   const data=await response.json();if(!data||data.error||data.success===false)throw Error(provider+' invalid metadata');
   s.failures=0;s.until=0;s.status=0;s.lastSuccess=clock();return data;
  }catch(e){s.failures++;s.status=response?.status??502;const base=s.status===451?86400000:s.status===403?300000:[429,405].includes(s.status)?60000:30000;
   s.until=clock()+Math.max(Math.min(s.status===451?86400000:s.status===403?3600000:300000,base*2**Math.min(s.failures-1,5)),retryAfterMs(response?.headers.get('retry-after'),clock()));throw e;
  }
 }};
}
