import fs from 'node:fs';
import {createBitgetMonitor} from './bitget-monitor-feed.mjs';
import {acceptXyzBook} from './xyz-book-refresh.mjs';
import {hyperliquidUsage} from './hyperliquid-requests.mjs';
import {refreshPairs,pairSnapshot} from './dividend-pair-feed.mjs';
import {DATA_POLICY,nextSampleDelay} from './data-policy.mjs';import path from 'node:path';import {fileURLToPath} from 'node:url';
import {createExpandedVenues} from './expanded-venues.mjs';
import seedIndex from '../data/paper-index-universe.json' with {type:'json'};
import {createPaperIndexCache} from './refresh-paper-index.mjs';
const root=fileURLToPath(new URL('../',import.meta.url)),dir=path.join(root,'.sites-runtime'),config=JSON.parse(fs.readFileSync(path.join(dir,'extra-venues-collector.json'),'utf8'));
const indexCache=createPaperIndexCache(dir,seedIndex);
if(config.endpoint!=='https://ashare.date/api/venues/snapshot'||config.ingestKey?.length<32)throw Error('Invalid collector configuration');
const pidFile=path.join(dir,'extra-venues-collector.pid');if(fs.existsSync(pidFile)){try{process.kill(Number(fs.readFileSync(pidFile,'utf8')),0);process.exit(0);}catch{}}fs.writeFileSync(pidFile,String(process.pid));process.on('exit',()=>{try{if(fs.readFileSync(pidFile,'utf8')===String(process.pid))fs.unlinkSync(pidFile);}catch{}});
const expanded=createExpandedVenues({includeGate:false});
const bitgetMonitor=createBitgetMonitor();
async function seedPreviousBooks(){
 try{
  const response=await fetch(config.endpoint,{signal:AbortSignal.timeout(4000)});
  if(!response.ok)return;
  const {xyz,collectedAt}=await response.json();
  const now=Date.now();
  if(!(collectedAt<=now&&now-collectedAt<=DATA_POLICY.collectorTtlMs))return;
  if(Array.isArray(xyz?.specs)&&xyz.specs.length&&xyz.contexts&&
    Number.isSafeInteger(xyz.observedAt)&&xyz.observedAt<=now&&now-xyz.observedAt<=DATA_POLICY.fundingTtlMs){
   expanded.xyz.specs=xyz.specs;
   expanded.xyz.contexts=xyz.contexts;
   expanded.xyz.observedAt=xyz.observedAt;
  }
  for(const [coin,quote] of Object.entries(xyz?.quotes??{})){
   if(Number.isSafeInteger(quote?.time)&&now-quote.time<=DATA_POLICY.quoteTtlMs)
    acceptXyzBook(expanded.xyz.quotes,coin,{...quote,coin},now);
  }
 }catch(error){console.warn('Hyperliquid snapshot warmup '+error.message);}
}
await seedPreviousBooks();
let stopping=false;
for(const sig of ['SIGTERM','SIGINT'])process.on(sig,()=>{stopping=true;expanded.close();});
let pairUpload;
async function publishPairs(){
 void refreshPairs();
 const data=await pairSnapshot();
 if(!Object.keys(data).length)return;
 const response=await fetch(new URL('/api/dividend-pairs',config.endpoint),{
  method:'POST',headers:{Authorization:'Bearer '+config.ingestKey,'Content-Type':'application/json'},
  body:JSON.stringify(data),signal:AbortSignal.timeout(8000)
 });
 if(!response.ok)throw Error('HTTP '+response.status);
 console.log(new Date().toISOString()+' Bitget dividend pairs '+Object.keys(data).length);
}
do{
 if(!pairUpload)pairUpload=publishPairs().catch(error=>console.warn('Bitget dividend pairs '+error.message)).finally(()=>{pairUpload=undefined;});
 indexCache.refresh();
 const [,bitget]=await Promise.all([expanded.sample(),bitgetMonitor.sample()]);
 const payload={collectedAt:Date.now(),indexUniverse:indexCache.value(),bitget,lighter:{details:[],quotes:{}},xyz:expanded.xyz,collectionStats:{metadata:{...expanded.diagnostics(),...bitgetMonitor.diagnostics(),hyperliquid:hyperliquidUsage()}}};
 if(!expanded.xyz.observedAt){
  console.warn('Hyperliquid XYZ warmup; preserve the last venue snapshot');
 }else try{const r=await fetch(config.endpoint,{method:'POST',headers:{Authorization:'Bearer '+config.ingestKey,'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(10000)});if(!r.ok){if(r.status===400)fs.writeFileSync(path.join(dir,'extra-venues-rejected-public.json'),JSON.stringify(payload));throw Error('upload HTTP '+r.status+' '+(await r.text()).slice(0,200));}console.log(new Date().toISOString()+' Hyperliquid XYZ '+Object.keys(expanded.xyz.quotes).length);}catch(e){console.error(e.message);}
 if(!stopping)await new Promise(r=>setTimeout(r,nextSampleDelay(DATA_POLICY.collectorMs)));
}while(!stopping);
