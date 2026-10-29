import path from 'node:path';import {fileURLToPath} from 'node:url';
import {readJson,atomicJson,cacheKey} from './cache.mjs';import {cleanHistorySeries} from '../../lib/funding-history-storage.ts';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..'),directory=path.join(root,'.sites-runtime/funding-history');
export async function publishCachedHistory(){
 const config=await readJson(path.join(root,'.sites-runtime/extra-venues-collector.json'));
 if(config?.endpoint!=='https://ashare.date/api/venues/snapshot'||typeof config.ingestKey!=='string'||config.ingestKey.length<32)throw Error('Invalid authorized history upload configuration');
 const manifest=await readJson(path.join(directory,'manifest.json'));if(!manifest)return {uploaded:0};
 const receiptFile=path.join(directory,'upload-receipts.json'),receipts=await readJson(receiptFile)??{};let uploaded=0;
 for(const item of Object.values(manifest.series)){
  const key=cacheKey(item);if(receipts[key]>=item.updatedAt)continue;
  const raw=await readJson(path.join(directory,key+'.json'));if(!raw)continue;
  const data=cleanHistorySeries({...raw,quote:raw.quote??(['trade.xyz','Lighter'].includes(raw.venue)?'USDC':'USDT')});
  const response=await fetch('https://ashare.date/api/funding/history',{method:'POST',headers:{Authorization:'Bearer '+config.ingestKey,'Content-Type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(15000)});
  if(!response.ok&&response.status!==409)throw Error('History upload HTTP '+response.status+' '+data.asset+' '+data.venue);
  receipts[key]=data.updatedAt;uploaded++;await atomicJson(receiptFile,receipts);await new Promise(r=>setTimeout(r,250));
 }
 return {uploaded,receipts:Object.keys(receipts).length};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))console.log(JSON.stringify(await publishCachedHistory()));
