import fs from 'node:fs';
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
 await expanded.sample();
 const payload={collectedAt:Date.now(),indexUniverse:indexCache.value(),bitget:{specs:[],tickers:[],funding:[]},lighter:{details:[],quotes:{}},xyz:expanded.xyz,collectionStats:{metadata:{...expanded.diagnostics(),hyperliquid:hyperliquidUsage()}}};
 if(!expanded.xyz.observedAt){
  console.warn('Hyperliquid XYZ warmup; preserve the last venue snapshot');
 }else try{const r=await fetch(config.endpoint,{method:'POST',headers:{Authorization:'Bearer '+config.ingestKey,'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(10000)});if(!r.ok){if(r.status===400)fs.writeFileSync(path.join(dir,'extra-venues-rejected-public.json'),JSON.stringify(payload));throw Error('upload HTTP '+r.status+' '+(await r.text()).slice(0,200));}console.log(new Date().toISOString()+' Hyperliquid XYZ '+Object.keys(expanded.xyz.quotes).length);}catch(e){console.error(e.message);}
 if(!stopping)await new Promise(r=>setTimeout(r,nextSampleDelay(DATA_POLICY.collectorMs)));
}while(!stopping);
