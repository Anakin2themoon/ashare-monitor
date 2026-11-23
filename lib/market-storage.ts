// Market caches may degrade to volatile data. Financial ledgers never use this store.
type Store={get:<T=any>(key:string)=>Promise<T|undefined>;put:(values:Record<string,unknown>)=>Promise<any>;list:(options:{prefix:string;limit:number})=>Promise<Map<string,any>>};
type Edge={match:(key:string)=>Promise<Response|undefined>;put:(key:string,value:Response)=>Promise<any>};
export const isStorageQuota=(e:unknown)=>/Exceeded allowed (rows written|rows read)|Durable Objects.*(limit|quota)|storage.*quota|Cloudflare存储额度/i.test(e instanceof Error?e.message:String(e));
export const quotaMessage='Cloudflare存储额度异常；行情使用可丢失缓存，模拟账本不能可靠写入时暂停推进，旧账未重置';
export function storageFailure(e:unknown){return Response.json({error:isStorageQuota(e)?quotaMessage:'数据存储暂不可用',code:isStorageQuota(e)?'STORAGE_QUOTA':'STORAGE_UNAVAILABLE',at:Date.now(),retryAt:isStorageQuota(e)?Math.floor(Date.now()/86400000)*86400000+86400000:null},{status:503,headers:{'Cache-Control':'no-store','Retry-After':'300'}});}
export class MarketStorage{
 private backing:Store;private edge:Edge;private name:string;private clock:()=>number;
 private memory=new Map<string,{value:any;at:number;size:number}>();private bytes=0;private blockedUntil=0;private error:string|null=null;
 private lastCheckpoint=new Map<string,number>();private lastDurableAt:number|null=null;private cacheError:string|null=null;
 constructor(backing:Store,edge:Edge,name:string,clock=Date.now){this.backing=backing;this.edge=edge;this.name=name;this.clock=clock;}
 status(){return {mode:this.error?'volatile-cache':'durable-checkpoint',error:this.error,cacheError:this.cacheError,lastDurableAt:this.lastDurableAt,retryAt:this.blockedUntil||null,liveCheckpointSeconds:60,historyCheckpointSeconds:21600};}
 private url(key:string){return 'https://ashare.date/__market-cache-v1/'+encodeURIComponent(this.name)+'/'+encodeURIComponent(key);}
 private remember(key:string,value:any,at:number){const size=JSON.stringify(value).length*2;if(size>12000000)return;const old=this.memory.get(key);if(old)this.bytes-=old.size;this.memory.delete(key);this.memory.set(key,{value,at,size});this.bytes+=size;
  while(this.bytes>12000000&&this.memory.size){const k=this.memory.keys().next().value!;this.bytes-=this.memory.get(k)!.size;this.memory.delete(k);}}
 private async cached(key:string,minAt=0){const mem=this.memory.get(key);if(mem&&mem.at>=minAt&&this.clock()-mem.at<172800000)return mem.value;
  try{const r=await this.edge.match(this.url(key));if(r){const d=await r.json() as any;if(typeof d.at==='number'&&d.at>=minAt&&d.at<=this.clock()+5000&&this.clock()-d.at<172800000){if(typeof d.error==='string')this.error=d.error;this.remember(key,d.value,d.at);return d.value;}}}catch(e){this.cacheError=String(e instanceof Error?e.message:e).slice(0,120);}return undefined;}
 private fail(e:unknown){this.error=isStorageQuota(e)?quotaMessage:String(e instanceof Error?e.message:e).slice(0,160);this.blockedUntil=this.clock()+300000;}
 async get<T=any>(key:string):Promise<T|undefined>{if(/^(paper|suite)/.test(key))throw Error('Financial ledgers cannot use volatile market storage');const group=key==='cash'?'cash':key.startsWith('binance-')?'binance':key.startsWith('venues-')?'venues':null;
  // On a cold actor the edge can still have a previous generation. Compare its
  // write clock with the durable checkpoint before using any of its chunks.
  if(group&&!this.lastCheckpoint.has(group)&&this.blockedUntil<=this.clock()){
   try{this.lastCheckpoint.set(group,await this.backing.get<number>('market-checkpoint:'+group)??0);}
   catch(e){if(!isStorageQuota(e))throw e;this.fail(e);}
  }
  const cached=await this.cached(key,group?this.lastCheckpoint.get(group)??0:0);if(cached!==undefined)return cached;
  if(this.blockedUntil>this.clock())return undefined;
  try{const value=await this.backing.get<T>(key);if(value!==undefined)this.remember(key,value,this.clock());return value;}catch(e){if(!isStorageQuota(e))throw e;this.fail(e);return undefined;}}
 async put(values:Record<string,unknown>){
  if(Object.keys(values).some(k=>/^(paper|suite)/.test(k)))throw Error('Financial ledgers cannot use volatile market storage');
  const now=this.clock(),history=Object.keys(values).some(k=>k.startsWith('history:')||k.startsWith('history-index:')),group=history?Object.keys(values).find(k=>k.startsWith('history-index:'))??'history':Object.keys(values).some(k=>k.startsWith('venues-'))?'venues':Object.keys(values).some(k=>k.startsWith('binance-'))?'binance':Object.keys(values)[0];
  const live=group==='binance'||group==='venues'||group==='cash';
  const interval=history?21600000:live?60000:300000;let persisted=false;
  if(now>=this.blockedUntil){
   try{
    if(!this.lastCheckpoint.has(group))this.lastCheckpoint.set(group,await this.backing.get<number>('market-checkpoint:'+group)??0);
    const last=this.lastCheckpoint.get(group)??0;
    const due=live?Math.floor(now/interval)>Math.floor(last/interval):now-last>=interval;
    if(this.error||!last||due){await this.backing.put({...values,['market-checkpoint:'+group]:now});this.lastCheckpoint.set(group,now);this.lastDurableAt=now;this.error=null;this.blockedUntil=0;persisted=true;}
   }catch(e){if(!isStorageQuota(e))throw e;this.fail(e);}
  }
  // Cache only validated public-market payloads. The HTTP ingest layer authenticates first.
  await Promise.all(Object.entries(values).map(async([key,value])=>{try{await this.edge.put(this.url(key),Response.json({at:now,value,error:this.error},{headers:{'Cache-Control':'public, max-age=172800'}}));}catch(e){this.cacheError=String(e instanceof Error?e.message:e).slice(0,120);}}));
  for(const [key,value]of Object.entries(values))this.remember(key,value,now);
  const indexes=Object.entries(values).filter(([k])=>k.startsWith('history-index:'));
  if(indexes.length){let previous=await this.cached('__history-index');if(!previous){try{previous=Object.fromEntries(await this.backing.list({prefix:'history-index:',limit:1000}));}catch(e){if(isStorageQuota(e))this.fail(e);previous={};}}for(const [key,value]of indexes)previous[key]=value;this.remember('__history-index',previous,now);try{await this.edge.put(this.url('__history-index'),Response.json({at:now,value:previous},{headers:{'Cache-Control':'public, max-age=172800'}}));}catch(e){this.cacheError=String(e instanceof Error?e.message:e).slice(0,120);}}
  return {persisted,...this.status()};
 }
 async list(options:{prefix:string;limit:number}){
  if(options.prefix!=='history-index:')throw Error('Unsupported market index');
  const cached=await this.cached('__history-index');if(cached)return new Map<string,any>(Object.entries(cached).slice(0,options.limit));
  try{return await this.backing.list(options);}catch(e){if(isStorageQuota(e))this.fail(e);throw e;}
 }
}
