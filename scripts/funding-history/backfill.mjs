import fs from 'node:fs/promises';import path from 'node:path';import {fileURLToPath} from 'node:url';
import {retryNetwork,archiveCutoff} from './freshness.mjs';
import {historyUniverse,registeredHistoryIdentity} from './universe.mjs';import {updateCachedHistory,atomicJson,readJson,cacheKey} from './cache.mjs';import {DAY} from './core.mjs';
import {retryAfterMs} from '../market-request-governor.mjs';
import {HISTORY_DAYS} from './policy.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..'),directory=path.join(root,'.sites-runtime/funding-history');
const sleep=ms=>new Promise(r=>setTimeout(r,ms)),stateFile=path.join(directory,'transport.json');
await fs.mkdir(directory,{recursive:true});
// Exclusive OS file handle prevents concurrent manual/automatic backfills.
// The handle is removed on exit; a stale lock is never auto-deleted by age.
let lock;try{lock=await fs.open(path.join(directory,'backfill.lock'),'wx');await lock.writeFile(JSON.stringify({pid:process.pid,startedAt:Date.now()}));}catch{throw Error('History backfill lock exists; verify its owning process before retrying');}
try{
 const state=await readJson(stateFile)??{};
 let stateSave=Promise.resolve();const saveState=()=>stateSave=stateSave.then(()=>atomicJson(stateFile,state));
 const request=async(venue,spec)=>{
  const s=state[venue]??={lastAt:0,until:0,requests:0};
  if(s.until>Date.now())throw Error(venue+' 历史回填冷却至 '+new Date(s.until).toISOString());
  // Separate low-priority budget: at most 150 incremental Binance history requests/5min,
  // leaving ample room for the minute collector's current funding metadata.
  const readPage=async()=>{
  await sleep(Math.max(0,s.lastAt+({Binance:spec.limit<=200?2000:6000,Gate:4000,Bitget:1000,'trade.xyz':1500,Lighter:4000}[venue])-Date.now()));
  s.lastAt=Date.now();s.requests++;await saveState();
  return fetch(spec.url,{method:spec.body?'POST':'GET',headers:{Accept:'application/json',...(spec.body?{'Content-Type':'application/json'}:{})},...(spec.body?{body:JSON.stringify(spec.body)}:{}),signal:AbortSignal.timeout(12000)});
  };
  let r;
  try{r=await retryNetwork(readPage);}catch(e){s.until=Date.now()+60000;await saveState();throw e;}
  if(!r.ok){s.until=Date.now()+Math.max([403,451,418].includes(r.status)?3600000:60000,retryAfterMs(r.headers.get('retry-after'),Date.now()));await saveState();throw Error(venue+' HTTP '+r.status);}
  if(venue==='Binance'&&Number(r.headers.get('x-mbx-used-weight-1m'))>=600){s.until=Date.now()+60000;await saveState();}
  let data;try{data=await r.json();}catch{ s.until=Date.now()+60000;await saveState();throw Error(venue+' non-JSON history response'); }
  if(data&&!Array.isArray(data)&&[-1003,429,510].includes(Number(data.code))){s.until=Date.now()+60000;await saveState();throw Error(venue+' funding-history business rate limit');}
  return data;
 };
 const read=async(url)=>retryNetwork(async()=>{const r=await fetch(url,{signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error('Registry snapshot HTTP '+r.status);return r.json();});
 let manifest=await readJson(path.join(directory,'manifest.json'))??{version:1,series:{}};
 const parts=await Promise.allSettled([read('https://ashare.date/api/binance/snapshot'),read('https://ashare.date/api/venues/snapshot')]);
 const discovered=historyUniverse(...parts.map(p=>p.status==='fulfilled'?p.value:null));
 const all=[],fallback=[];
 for(const venue of ['Binance','trade.xyz']){
  const live=discovered.filter(i=>i.venue===venue);
  if(live.length)all.push(...live);
  else{
   // Only reuse reviewed identities, never cached prices or rates as new observations.
   fallback.push(venue);
   all.push(...(manifest.instruments??[]).filter(i=>i.venue===venue&&registeredHistoryIdentity(i)));
  }
 }
 if(!all.length)throw Error('No validated funding instruments');
 const filter=process.argv.find(x=>x.startsWith('--assets='))?.slice(9).split(','),selected=all.filter(x=>!filter||filter.includes(x.asset));
 // Include the last hourly settlement only after a publication buffer. Keep
 // a common cutoff for the entire batch, strictly before request time.
 const end=archiveCutoff(Date.now()),start=end-HISTORY_DAYS*DAY;
 manifest={...manifest,registryFallback:fallback,version:1,start,end,startedAt:Date.now(),universeCount:all.length,selectedCount:selected.length,instruments:all,running:true};
 await atomicJson(path.join(directory,'manifest.json'),manifest);
 let manifestSave=Promise.resolve();const saveManifest=()=>manifestSave=manifestSave.then(()=>atomicJson(path.join(directory,'manifest.json'),manifest));
 const ordered=selected.toSorted((a,b)=>(['NVDA','SNDK','CXMT','UNITREE','ZHONGJI'].includes(b.asset)?1:0)-(['NVDA','SNDK','CXMT','UNITREE','ZHONGJI'].includes(a.asset)?1:0)||a.venue.localeCompare(b.venue)||a.asset.localeCompare(b.asset));
 await Promise.all(['Binance','Gate','Bitget','trade.xyz','Lighter'].map(async venue=>{for(const item of ordered.filter(i=>i.venue===venue)){
  try{
  const result=await updateCachedHistory(item,{directory,start,end,request,onPage:async(proof,raw)=>{const file=path.join(directory,'raw',cacheKey(item),String(proof.fetchedAt)+'-'+proof.page+'.json');await atomicJson(file,{proof,raw});}});
  const {events,pages,coverage,grid,...meta}=result;manifest.series[cacheKey(item)]={...meta,count:events.length,pageCount:pages.length,coverage,grid};manifest.updatedAt=Date.now();
  if(!result.error&&!result.backfillError&&manifest.failures)delete manifest.failures[cacheKey(item)];
  if(result.error||result.backfillError){manifest.failures??={};manifest.failures[cacheKey(item)]={at:Date.now(),error:result.backfillError??result.error};}await saveManifest();
  console.log(JSON.stringify({asset:item.asset,venue:item.venue,events:events.length,pages:pages.length,cached:result.cacheHit,exhausted:result.exhausted,grid:result.grid?.intervalMs,error:result.backfillError??result.error,reasons:result.reasons}));
  }catch(e){const key=cacheKey(item);manifest.failures??={};manifest.failures[key]={at:Date.now(),error:e.message};manifest.updatedAt=Date.now();await saveManifest();console.error(JSON.stringify({asset:item.asset,venue:item.venue,error:e.message,preservedPreviousArchive:true}));}
 }}));
 const incomplete=selected.filter(i=>manifest.series[cacheKey(i)]?.end!==end||manifest.failures?.[cacheKey(i)]);
 manifest.pending=incomplete.length;
 if(incomplete.length||fallback.length){console.error('Pending histories',incomplete.length,'registry fallback',fallback);process.exitCode=2;}
 manifest.running=false;manifest.completedAt=Date.now();await atomicJson(path.join(directory,'manifest.json'),manifest);
}finally{await lock.close();await fs.unlink(path.join(directory,'backfill.lock'));}
