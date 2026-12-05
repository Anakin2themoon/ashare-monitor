import {isActiveVenue} from '../active-venues.mjs';
import {ARCHIVE_POLICY_VERSION,RANKING_POLICY_VERSION} from './policy.mjs';
import path from 'node:path';import {fileURLToPath} from 'node:url';
import {readJson,atomicJson,cacheKey} from './cache.mjs';import {cleanHistorySeries} from '../../lib/funding-history-storage.ts';
import {attestHistorySemantics,HISTORY_NORMALIZATION_VERSION} from './semantics.mjs';
import {historyUniverse} from './universe.mjs';import {readyHistoryBatches} from './ready-batches.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..'),directory=path.join(root,'.sites-runtime/funding-history');
let expectedCache=null,expectedAt=0;
let availableAssets=null,availabilityAt=0;
export async function publishCachedHistory({forceAssets=[]}={}){
 const config=await readJson(path.join(root,'.sites-runtime/extra-venues-collector.json'));
 if(config?.endpoint!=='https://ashare.date/api/venues/snapshot'||typeof config.ingestKey!=='string'||config.ingestKey.length<32)throw Error('Invalid authorized history upload configuration');
 const manifest=await readJson(path.join(directory,'manifest.json'));if(!manifest)return {uploaded:0};
 if(!manifest.instruments&&(!expectedCache||Date.now()-expectedAt>3600000)){
  const read=async url=>{const r=await fetch(url,{signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error('History registry HTTP '+r.status);return r.json();};
  const [binance,venues]=await Promise.all([read('https://ashare.date/api/binance/snapshot'),read('https://ashare.date/api/venues/snapshot')]);expectedCache=historyUniverse(binance,venues);expectedAt=Date.now();
 }
 const instruments=(manifest.instruments??expectedCache).filter(s=>isActiveVenue(s.venue)),byKey={},errors=[];
 for(const item of instruments){const key=cacheKey(item);try{const raw=await readJson(path.join(directory,key+'.json'));if(raw)byKey[key]=cleanHistorySeries(attestHistorySemantics({...raw,quote:raw.quote??item.quote}));}catch(e){errors.push(key+': '+e.message);}}
 const {ready,pending}=readyHistoryBatches(instruments,byKey),receiptFile=path.join(directory,'upload-receipts.json'),receipts=await readJson(receiptFile)??{};let uploaded=0,batches=0;
 // A previous acknowledgement may refer to an evicted volatile cache. Check
 // availability periodically so unchanged local archives can restore it too.
 if(Date.now()-availabilityAt>=300000){
  try{const r=await fetch('https://ashare.date/api/funding/history',{signal:AbortSignal.timeout(15000)});if(r.ok){const d=await r.json();availableAssets=new Set(Object.keys(d.assets??{}));}else availableAssets=new Set();availabilityAt=Date.now();}catch{availableAssets=null;}
 }
 for(const batch of ready){
  if(!forceAssets.includes(batch.asset)&&(availableAssets===null||availableAssets.has(batch.asset))&&batch.series.every(data=>receipts[cacheKey(data)]?.updatedAt>=data.updatedAt&&receipts[cacheKey(data)]?.normalizationVersion===HISTORY_NORMALIZATION_VERSION&&receipts[cacheKey(data)]?.archivePolicyVersion===ARCHIVE_POLICY_VERSION&&receipts[cacheKey(data)]?.rankingPolicyVersion===RANKING_POLICY_VERSION))continue;
  const response=await fetch('https://ashare.date/api/funding/history',{method:'POST',headers:{Authorization:'Bearer '+config.ingestKey,'Content-Type':'application/json'},body:JSON.stringify({series:batch.series,expectedVenues:batch.expectedVenues}),signal:AbortSignal.timeout(15000)});
  if(!response.ok&&response.status!==409){if(response.status===400){errors.push(batch.asset+': invalid batch');continue;}throw Error('History batch upload HTTP '+response.status);}
  if(response.ok){const ack=await response.json();if(!ack.atomic||ack.normalizationVersion!==HISTORY_NORMALIZATION_VERSION)throw Error('History server has not activated atomic normalized ingestion');}
  for(const data of batch.series)receipts[cacheKey(data)]={updatedAt:data.updatedAt,archivePolicyVersion:ARCHIVE_POLICY_VERSION,rankingPolicyVersion:RANKING_POLICY_VERSION,normalizationVersion:HISTORY_NORMALIZATION_VERSION};uploaded+=batch.series.length;batches++;
  availableAssets?.add(batch.asset);
  await atomicJson(receiptFile,receipts);await new Promise(r=>setTimeout(r,250));
 }
 return {uploaded,batches,pendingAssets:pending.length,errors,receipts:Object.keys(receipts).length};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))console.log(JSON.stringify(await publishCachedHistory({forceAssets:process.argv.find(x=>x.startsWith('--force-assets='))?.slice(15).split(',')??[]})));
