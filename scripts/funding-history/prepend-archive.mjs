import fs from 'node:fs/promises';import path from 'node:path';import {fileURLToPath} from 'node:url';
import {fetchHistory} from './adapters.mjs';import {atomicJson,readJson,cacheKey} from './cache.mjs';import {normalizeEvents,DAY,covered} from './core.mjs';import {auditHistoryWindows} from './grid.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..'),dir=path.join(root,'.sites-runtime/funding-history');
let lock;try{lock=await fs.open(path.join(dir,'backfill.lock'),'wx');await lock.writeFile(JSON.stringify({pid:process.pid,startedAt:Date.now()}));}catch{throw Error('History backfill lock exists');}
try{const manifest=await readJson(path.join(dir,'manifest.json')),results=[];
 const pace={Binance:6000,Gate:1000,Bitget:1000,'trade.xyz':1500,Lighter:4000},last={},cool={};
 const request=async(venue,spec)=>{if(cool[venue])throw Error('Provider cooling after error');await new Promise(r=>setTimeout(r,Math.max(0,(last[venue]??0)+pace[venue]-Date.now())));last[venue]=Date.now();const r=await fetch(spec.url,{method:spec.body?'POST':'GET',headers:{Accept:'application/json',...(spec.body?{'Content-Type':'application/json'}:{})},...(spec.body?{body:JSON.stringify(spec.body)}:{}),signal:AbortSignal.timeout(15000)});if(!r.ok){cool[venue]=true;throw Error('HTTP '+r.status);}return r.json();};
 await Promise.all(Object.keys(pace).map(async venue=>{let done=0;for(const item of manifest.instruments.filter(i=>i.venue===venue).sort((a,b)=>Number(['UNITREE','CXMT','AAPL','NVDA','TSLA','SNDK'].includes(b.asset))-Number(['UNITREE','CXMT','AAPL','NVDA','TSLA','SNDK'].includes(a.asset))||a.asset.localeCompare(b.asset))){const key=cacheKey(item),file=path.join(dir,key+'.json'),old=await readJson(file);if(!old)continue;try{
  const start=old.end-93*DAY;if(old.start<=start)continue;
  const head=await fetchHistory({...item,start,end:Math.min(old.end,old.start+DAY)},{request,onPage:async(proof,raw)=>atomicJson(path.join(dir,'raw',key,proof.fetchedAt+'-prepend-'+proof.page+'.json'),{proof,raw})});
  if(head.error||!head.exhausted)throw Error(head.error??'incomplete pagination');
  normalizeEvents([...head.events,...old.events],start,old.end);
  const events=normalizeEvents([...head.events.filter(e=>e.at<old.start),...old.events],start,old.end),pages=[...head.pages,...old.pages];if(pages.length>60)throw Error('Page limit');
  const data={...old,start,events,pages,updatedAt:Math.max(old.updatedAt,head.updatedAt),requestedAt:head.requestedAt,restoredAt:Date.now()};const grid=auditHistoryWindows(data);data.grid=grid;data.coverage=grid.coverage;data.reasons=grid.reasons;await atomicJson(file,data);
  results.push({key,utc90:covered(data,Math.floor(old.end/DAY)*DAY-90*DAY,Math.floor(old.end/DAY)*DAY)});done++;
 }catch(e){results.push({key,error:e.message});}if(done%10===0&&done)console.log(JSON.stringify({venue,done}));}
 }));
 await atomicJson(path.join(dir,'prepend-result.json'),{at:Date.now(),results});console.log(JSON.stringify({restored:results.filter(r=>!r.error).length,covered90:results.filter(r=>r.utc90).length,failed:results.filter(r=>r.error)}));
}finally{await lock.close();await fs.unlink(path.join(dir,'backfill.lock'));}
