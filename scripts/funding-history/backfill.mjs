import fs from 'node:fs/promises';import path from 'node:path';import {fileURLToPath} from 'node:url';
import {historyUniverse} from './universe.mjs';import {updateCachedHistory,atomicJson,readJson,cacheKey} from './cache.mjs';import {DAY} from './core.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..'),directory=path.join(root,'.sites-runtime/funding-history');
const sleep=ms=>new Promise(r=>setTimeout(r,ms)),stateFile=path.join(directory,'transport.json');
await fs.mkdir(directory,{recursive:true});
// Exclusive OS file handle prevents concurrent manual/automatic backfills.
// The handle is removed on exit; a stale lock is never auto-deleted by age.
let lock;try{lock=await fs.open(path.join(directory,'backfill.lock'),'wx');await lock.writeFile(JSON.stringify({pid:process.pid,startedAt:Date.now()}));}catch{throw Error('History backfill lock exists; verify its owning process before retrying');}
try{
 const state=await readJson(stateFile)??{};
 const request=async(venue,spec)=>{
  const s=state[venue]??={lastAt:0,until:0,requests:0};
  if(s.until>Date.now())throw Error(venue+' 历史回填冷却至 '+new Date(s.until).toISOString());
  // Separate low-priority budget: at most 25 Binance history requests/5min,
  // leaving ample room for the minute collector's current funding metadata.
  await sleep(Math.max(0,s.lastAt+({Binance:12000,Gate:4000,Bitget:1000,'trade.xyz':1500,Lighter:4000}[venue])-Date.now()));
  s.lastAt=Date.now();s.requests++;await atomicJson(stateFile,state);
  let r;
  try{r=await fetch(spec.url,{method:spec.body?'POST':'GET',headers:{Accept:'application/json',...(spec.body?{'Content-Type':'application/json'}:{})},...(spec.body?{body:JSON.stringify(spec.body)}:{}),signal:AbortSignal.timeout(12000)});}catch(e){s.until=Date.now()+60000;await atomicJson(stateFile,state);throw e;}
  if(!r.ok){const seconds=Number(r.headers.get('retry-after'));s.until=Date.now()+Math.max([403,451,418].includes(r.status)?3600000:60000,Number.isFinite(seconds)?seconds*1000:0);await atomicJson(stateFile,state);throw Error(venue+' HTTP '+r.status);}
  if(venue==='Binance'&&Number(r.headers.get('x-mbx-used-weight-1m'))>=600){s.until=Date.now()+60000;await atomicJson(stateFile,state);}
  return r.json();
 };
 const read=async(url)=>{const r=await fetch(url,{signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error('Registry snapshot HTTP '+r.status);return r.json();};
 const [binance,venues]=await Promise.all([read('https://ashare.date/api/binance/snapshot'),read('https://ashare.date/api/venues/snapshot')]);
 const all=historyUniverse(binance,venues),filter=process.argv.find(x=>x.startsWith('--assets='))?.slice(9).split(','),selected=all.filter(x=>!filter||filter.includes(x.asset));
 const end=Math.floor(Date.now()/3600000)*3600000,start=end-30*DAY;
 let manifest=await readJson(path.join(directory,'manifest.json'))??{version:1,series:{}};manifest={...manifest,version:1,start,end,startedAt:Date.now(),universeCount:all.length,selectedCount:selected.length,running:true};
 await atomicJson(path.join(directory,'manifest.json'),manifest);
 const ordered=selected.toSorted((a,b)=>(['NVDA','SNDK','CXMT','UNITREE','ZHONGJI'].includes(b.asset)?1:0)-(['NVDA','SNDK','CXMT','UNITREE','ZHONGJI'].includes(a.asset)?1:0)||a.venue.localeCompare(b.venue)||a.asset.localeCompare(b.asset));
 for(const item of ordered){
  const result=await updateCachedHistory(item,{directory,start,end,request,onPage:async(proof,raw)=>{const file=path.join(directory,'raw',cacheKey(item),String(proof.fetchedAt)+'-'+proof.page+'.json');await atomicJson(file,{proof,raw});}});
  const {events,pages,coverage,grid,...meta}=result;manifest.series[cacheKey(item)]={...meta,count:events.length,pageCount:pages.length,coverage,grid};manifest.updatedAt=Date.now();await atomicJson(path.join(directory,'manifest.json'),manifest);
  console.log(JSON.stringify({asset:item.asset,venue:item.venue,events:events.length,pages:pages.length,cached:result.cacheHit,exhausted:result.exhausted,grid:result.grid?.intervalMs,error:result.error,reasons:result.reasons}));
 }
 manifest.running=false;manifest.completedAt=Date.now();await atomicJson(path.join(directory,'manifest.json'),manifest);
}finally{await lock.close();await fs.unlink(path.join(directory,'backfill.lock'));}
