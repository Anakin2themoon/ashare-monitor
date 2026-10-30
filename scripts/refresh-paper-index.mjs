import fs from 'node:fs';import path from 'node:path';import {fileURLToPath,pathToFileURL} from 'node:url';
import {HOLDING_SOURCES,spyRows,intersectUniverse} from './update-us-universe.mjs';
import {validPaperIndex} from './paper-index-policy.mjs';
export async function fetchPaperIndex(fetcher=fetch,now=Date.now()){
 const read=async(key)=>{const r=await fetcher(HOLDING_SOURCES[key],{signal:AbortSignal.timeout(25000)});if(!r.ok)throw Error('Index '+key+' HTTP '+r.status);return key==='SPY'?spyRows(Buffer.from(await r.arrayBuffer())):r.json();};
 const [qqq,spy]=await Promise.all([read('QQQ'),read('SPY')]);
 const result=intersectUniverse(qqq,spy,{binance:{symbols:[]},gate:[],bitget:{data:[]},xyz:[{universe:[]}],lighter:{order_book_details:[]},mexc:{data:[]}});
 const data={version:1,retrievedAt:now,asOf:result.asOf,sources:result.sources,method:result.method,constituents:result.constituents.map(({id,indices})=>({id,indices:[...new Set(indices)]}))};
 if(!validPaperIndex(data,now))throw Error('Incomplete issuer index holdings; previous whitelist preserved');return data;
}
export function createPaperIndexCache(directory,seed){
 const filename=path.join(directory,'paper-index-universe.json');let data=seed,next=0,pending=null;
 try{const stored=JSON.parse(fs.readFileSync(filename,'utf8'));if(validPaperIndex(stored))data=stored;}catch{}
 return {value:()=>data,refresh(){if(pending||Date.now()<next||Date.now()-data.retrievedAt<24*3600000)return;pending=fetchPaperIndex().then(value=>{const temp=filename+'.'+process.pid+'.tmp';fs.writeFileSync(temp,JSON.stringify(value));fs.renameSync(temp,filename);data=value;next=Date.now()+24*3600000;}).catch(error=>{next=Date.now()+3600000;console.error('Index whitelist refresh: '+error.message);}).finally(()=>{pending=null;});}};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){const data=await fetchPaperIndex();const filename=fileURLToPath(new URL('../data/paper-index-universe.json',import.meta.url));fs.writeFileSync(filename,JSON.stringify(data,null,2)+'\n');console.log(JSON.stringify({asOf:data.asOf,count:data.constituents.length,retrievedAt:data.retrievedAt}));}
