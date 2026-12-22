import {validateCrypto} from '../lib/crypto-funding.mjs';
import {validPairFeed, type PairFeed} from '../lib/dividend-pair';
import {validateFeed} from '../lib/dividend.mjs';
import {ACTIVE_VENUES,isActiveVenue} from '../scripts/active-venues.mjs';
import {runBinanceStreamTrial,type StreamReport} from './binance-stream-shadow';
import {runBinanceShadow,type ShadowReport} from './binance-shadow';
import {SharedPublicReads} from '../lib/public-read-cache';
import {RANKING_POLICY_VERSION} from '../scripts/funding-history/policy.mjs';
import {fixedPairDirections} from '../scripts/funding-history/fixed-directions.mjs';
import {compactBinanceWrites,readBinanceStorage} from '../lib/binance-storage';
import { DurableObject } from 'cloudflare:workers';
import { MarketRequestGovernor } from '../scripts/market-request-governor.mjs';
import { longbridgeQuotes } from '../lib/longbridge-reference';
import {validateCloses} from '../public/momentum-prices.mjs';
import momentumSymbols from '../data/momentum-symbols.json';
import {HK_SYMBOL,validHkdFx} from '../lib/hk-reference';
import { SECURITIES, US_SECURITIES } from '../lib/registry';
import { validateBinanceSnapshot } from '../lib/binance-snapshot';
import {validateExtraVenues} from '../lib/extra-venues';
import {getSnapshot} from '../lib/market-feed';
import {getUsSnapshot} from '../lib/us-market-feed';
import {runWithMarketBinding} from '../lib/market-binding';
import {marketRoute} from '../lib/market-route';
import {compactVenueWrites,readVenueStorage} from '../lib/venue-storage';
import {readResponseCache,writeResponseCache} from '../lib/response-cache-storage';
import {binanceHealthInput,venueHealthInput,collectorHealth} from '../lib/data-health';
import {cleanHistoryBatch,historyIsNewer,compactHistoryWrites,readHistorySeries,historyRoute,HISTORY_VENUES} from '../lib/funding-history-storage';
import {historyPairSummaries} from '../scripts/funding-history/summary.mjs';
import {MarketStorage,storageFailure,quotaMessage} from '../lib/market-storage';
function activeHistoryIndex(value:unknown){
 const archive=value as Record<string,any>;
 if(!archive||!ACTIVE_VENUES.some(venue=>archive[venue]))return null;
 const out={...archive};
 for(const venue of HISTORY_VENUES)if(!isActiveVenue(venue))delete out[venue];
 const activePair=(pair:{long:string;short:string})=>isActiveVenue(pair.long)&&isActiveVenue(pair.short);
 out.pairs=Array.isArray(archive.pairs)?archive.pairs.filter(activePair):[];
 out.pairsByDays=Object.fromEntries(Object.entries(archive.pairsByDays??{}).map(([days,pairs])=>[days,Array.isArray(pairs)?pairs.filter(activePair):[]]));
 if(archive.batch?.venues)out.batch={...archive.batch,venues:archive.batch.venues.filter(isActiveVenue)};
 return out;
}

export class MarketGovernor extends DurableObject<Cloudflare.Env> {
 private governor!:MarketRequestGovernor;
 private publicReads=new SharedPublicReads();
 private marketStore!:MarketStorage;
 // Consume any alarm queued by the retired paper engines without rearming it.
 async alarm(){await this.ctx.storage.deleteAlarm();}
 constructor(ctx:DurableObjectState,env:Cloudflare.Env){
  super(ctx,env);
  this.marketStore=new MarketStorage(ctx.storage as any,(caches as unknown as {default:Cache}).default,ctx.id.toString());
  ctx.blockConcurrencyWhile(async()=>{
   const state=await this.marketStore.get<Record<string,any>>('state')??{};
   this.governor=new MarketRequestGovernor({state,save:async value=>{await this.marketStore.put({state:value});},loadCache:key=>readResponseCache(this.marketStore,key),saveCache:(key,value)=>writeResponseCache(this.marketStore,key,value)});
  });
 }
 async fetch(request:Request):Promise<Response>{try{return await this.handle(request);}catch(e){return storageFailure(e);}}
 private async handle(request:Request):Promise<Response>{
  const url=new URL(request.url);
  const path=url.pathname;
  if(path==='/dividend-pairs')return this.ctx.blockConcurrencyWhile(async()=>{
    const last=await this.marketStore.get<PairFeed>('pairs');
    if(request.method==='POST'){
      const raw=await request.text();
      if(raw.length>16000)return new Response('Too large',{status:413});
      let data:unknown;
      try{data=JSON.parse(raw);}catch{return new Response('Invalid JSON',{status:400});}
      if(!validPairFeed(data,Date.now()))return new Response('Invalid snapshot',{status:400});
      if(Object.entries(data).some(([k,q])=>q.at<=(last?.[k]?.at??0)))return new Response('Out of order',{status:409});
      await this.marketStore.put({pairs:data});
      return Response.json({ok:true});
    }
    return Response.json(last??{},{headers:{'Cache-Control':'no-store'}});
  });
  if(path==='/binance-stream-shadow'){
   const key='binance-stream-shadow';
   if(request.method==='GET')return Response.json(await this.ctx.storage.get<StreamReport>(key)??{status:'waiting',runs:[]},{headers:{'Cache-Control':'no-store'}});
   const scheduledAt=Number(url.searchParams.get('scheduledAt'));
   if(request.method!=='POST'||!Number.isSafeInteger(scheduledAt)||scheduledAt<=0)return new Response('Invalid probe invocation',{status:400});
   return this.ctx.blockConcurrencyWhile(async()=>{
    const previous=await this.ctx.storage.get<StreamReport>(key);
    const next=await runBinanceStreamTrial(scheduledAt,previous);
    if(next!==previous)await this.ctx.storage.put(key,next);
    return Response.json(next);
   });
  }
  if(path==='/binance-shadow'){
   if(request.method==='GET')return Response.json(await this.ctx.storage.get<ShadowReport>('binance-shadow')??{status:'waiting',runs:[]},{headers:{'Cache-Control':'no-store'}});
   const scheduledAt=Number(url.searchParams.get('scheduledAt'));
   if(request.method!=='POST'||!Number.isSafeInteger(scheduledAt)||scheduledAt<=0)return new Response('Invalid probe invocation',{status:400});
   return this.ctx.blockConcurrencyWhile(async()=>{
    const previous=await this.ctx.storage.get<ShadowReport>('binance-shadow');
    const next=await runBinanceShadow(this.governor,scheduledAt,previous);
    if(next!==previous)await this.ctx.storage.put('binance-shadow',next);
    return Response.json(next);
   });
  }
  if(path==='/funding/history'||(path==='/funding/history-archive'&&request.method==='GET'))return this.ctx.blockConcurrencyWhile(async()=>{
   if(request.method==='POST'){
    const text=await request.text();if(text.length>2000000)return new Response('History payload too large',{status:413});
    try{
     const batch=cleanHistoryBatch(JSON.parse(text)),data=batch.series[0],indexKey='history-index:'+data.asset,previous=await this.marketStore.get<Record<string,any>>(indexKey)??{},index:Record<string,any>=batch.atomic?{}:{...previous},writes:Record<string,unknown>={};let changed=false;
     for(const item of batch.series){const old=await this.marketStore.get(`history:${item.asset}:${item.venue}`);if(old&&(old as any).updatedAt>item.updatedAt)return new Response('Out of order',{status:409});changed=historyIsNewer(old,item)||changed;Object.assign(writes,compactHistoryWrites(item));index[item.venue]={updatedAt:item.updatedAt,start:item.start,end:item.end,count:item.events.length,exhausted:item.exhausted,error:item.error,coverage:item.coverage};}
     if(!changed&&previous.rankingPolicyVersion===RANKING_POLICY_VERSION&&previous.rankingAsOf===Math.floor(Date.now()/86400000)*86400000)return new Response('Already stored',{status:409});
     const histories=batch.atomic?batch.series:[...(await Promise.all(HISTORY_VENUES.filter(v=>v!==data.venue).map(v=>readHistorySeries(data.asset,v,k=>this.marketStore.get(k))))).filter(Boolean),data];
     index.fixedPairWindowsVersion=1;try{index.fixedPairWindows=fixedPairDirections(histories,data.asset);}catch{index.fixedPairWindows=[];}
     const rankingAsOf=Math.floor(Date.now()/86400000)*86400000;index.rankingAsOf=rankingAsOf;index.rankingPolicyVersion=RANKING_POLICY_VERSION;index.pairs=historyPairSummaries(histories,30,rankingAsOf);index.pairsByDays={'30':index.pairs,'60':historyPairSummaries(histories,60,rankingAsOf),'90':historyPairSummaries(histories,90,rankingAsOf)};if(batch.atomic)index.batch={start:data.start,end:data.end,venues:batch.series.map((s:any)=>s.venue)};
     await this.marketStore.put({...writes,[indexKey]:index});return Response.json({ok:true,asset:data.asset,count:batch.series.length,normalizationVersion:data.normalizationVersion,atomic:batch.atomic,storage:this.marketStore.status()});
    }catch{return new Response('Invalid history series',{status:400});}
   }
   if(request.method!=='GET')return new Response('GET only',{status:405});
   const route=historyRoute(request.url);if(!route)return new Response('Invalid history selection',{status:400});
   if(!route.asset){const index=await this.marketStore.list({prefix:'history-index:',limit:1000});return Response.json({version:1,storage:this.marketStore.status(),assets:Object.fromEntries([...index].flatMap(([key,value])=>{const active=activeHistoryIndex(value);return active?[[key.slice('history-index:'.length),active]]:[];})),at:Date.now()},{headers:{'Cache-Control':'no-store'}});}
   try{const index=await this.marketStore.get<Record<string,any>>('history-index:'+route.asset);if(!index&&this.marketStore.status().error)return storageFailure(this.marketStore.status().error);const venues=path.endsWith('-archive')?HISTORY_VENUES:ACTIVE_VENUES.filter(v=>index?.[v]);const rows=await Promise.all(venues.map(v=>readHistorySeries(route.asset!,v,k=>this.marketStore.get(k))));return Response.json({version:1,storage:this.marketStore.status(),asset:route.asset,series:rows.filter(Boolean),at:Date.now()},{headers:{'Cache-Control':'no-store'}});}catch{return Response.json({error:'历史存储不完整，请稍后重试'},{status:503});}
  });
  if(path==='/snapshot'){
   if(request.method!=='GET')return new Response('GET only',{status:405});
   const route=marketRoute(request.url);if(!route)return Response.json({error:'不支持的采集分组'},{status:400});
   try{return await this.publicReads.json(route.key,async()=>{const s=await runWithMarketBinding(this.env.MARKET_GOVERNOR,()=>route.region==='CN'?getSnapshot():getUsSnapshot(route.segment!),{provider:this.env.US_CASH_PROVIDER??'longbridge',key:this.env.ALPACA_API_KEY,secret:this.env.ALPACA_API_SECRET,dayFeed:this.env.ALPACA_DAY_FEED,nightFeed:this.env.ALPACA_NIGHT_FEED});return {...s,health:[...s.health,...(!s.health.some(h=>h.source==='Cloudflare存储')&&this.marketStore.status().error?[{source:'Cloudflare存储',ok:false,elapsedMs:0,detail:quotaMessage,at:Date.now()}]:[])]};});}catch{return Response.json({error:'共享行情暂不可用'},{status:503});}
  }
  if(path==='/binance/health'||path==='/venues/health'){
   const isBinance=path==='/binance/health';
   const key=isBinance?'binance':'venues';
   const failure=isBinance?await this.marketStore.get<{observedAt:number;status:number|null;retryAt:number|null}>('binance-failure'):null;
   const meta=await this.marketStore.get<any>(key+'-meta');
   let summary=meta?.health;
   if(!summary){
    // Existing checkpoints predate the compact summary.
    const data=isBinance?await readBinanceStorage(k=>this.marketStore.get(k)):meta?await readVenueStorage(meta,k=>this.marketStore.get(k)):await this.marketStore.get(key);
    if(!data&&!failure)return Response.json({error:'No snapshot yet'},{status:503});
    if(data)summary=isBinance?binanceHealthInput(data):venueHealthInput(data);
   }
   return Response.json({...summary,collectorFailure:failure,storage:this.marketStore.status()});
  }
  if(path==='/data/status'){
   if(request.method!=='GET')return new Response('GET only',{status:405});
   return this.publicReads.json('status',async()=>{
   const read=async(name:string,path:string):Promise<any>=>{try{const r=await this.env.MARKET_GOVERNOR!.get(this.env.MARKET_GOVERNOR!.idFromName(name)).fetch('https://internal/'+path);return r.ok?await r.json():null;}catch{return null;}};
   const [binance,venues,cash,crypto,dividends,...governors]=await Promise.all([
    read('binance-public-snapshot-v1','binance/health'),read('extra-venues-v1','venues/health'),read('longbridge-cash-v1','cash'),
    read('crypto-funding-v1','crypto-funding/health'),read('dividends-v1','dividends/health'),
    read('tencent','diagnostics?provider=tencent')
   ]);
   const health=collectorHealth(binance,venues,cash);
   const dependentFeeds=[
    {source:'加密资金费套利',lastUpload:crypto?.at??null,ttlMs:100_000},
    {source:'分红套利',lastUpload:dividends?.at??null,ttlMs:90_000},
   ];
   return {...health,dependentFeeds,collectors:health.collectors.filter(c=>c.source==='长桥'||c.source==='Bitget'||isActiveVenue(c.source)),localGovernors:health.localGovernors.filter(g=>g.provider==='binance'),storage:{binance:binance?.storage,venues:venues?.storage,cash:cash?.storage},governors:governors.filter(Boolean)};
   });
  }
  if(path==='/venues')return this.ctx.blockConcurrencyWhile(async()=>{
   if(request.method==='POST'){
    const text=await request.text();if(text.length>3000000)return new Response('Payload too large',{status:413});
    try{const data=JSON.parse(text);if(!validateExtraVenues(data))return new Response('Invalid snapshot',{status:400});const old=await this.marketStore.get<{collectedAt:number}>('venues-meta')??await this.marketStore.get<{collectedAt:number}>('venues');if(old&&old.collectedAt>=data.collectedAt)return new Response('Out of order',{status:409});await this.marketStore.put(compactVenueWrites(data));return Response.json({ok:true,storage:this.marketStore.status()});}catch{return new Response('Invalid snapshot',{status:400});}
   }
   const meta=await this.marketStore.get<{collectedAt:number}>('venues-meta');if(meta)return Response.json({...await readVenueStorage(meta,key=>this.marketStore.get(key)),storage:this.marketStore.status()},{headers:{'Cache-Control':'no-store'}});const data=await this.marketStore.get<Record<string,unknown>>('venues');return data?Response.json({...data,schemaVersion:2},{headers:{'Cache-Control':'no-store'}}):new Response('Not collected yet',{status:503});
  });
  if(path==='/diagnostics')return Response.json(this.governor.diagnostics(new URL(request.url).searchParams.get('provider')??'binance'),{headers:{'Cache-Control':'no-store'}});
  if(path==='/dividends/health'||path==='/crypto-funding/health'){
   const key=path==='/dividends/health'?'dividends':'crypto-funding';
   const data=await this.marketStore.get<{at:number}>(key);
   return Response.json({at:data?.at??null},{headers:{'Cache-Control':'no-store'}});
  }
  if(path==='/dividends'||path==='/crypto-funding')return this.ctx.blockConcurrencyWhile(async()=>{
   const cryptoFeed=path==='/crypto-funding',key=cryptoFeed?'crypto-funding':'dividends';
   const last=await this.marketStore.get<{at:number}>(key);
   if(request.method==='POST'){
    const text=await request.text();
    if(text.length>220000)return new Response('Too large',{status:413});
    let data;
    try{data=JSON.parse(text);if(!(cryptoFeed?validateCrypto(data):validateFeed(data)))throw Error();}
    catch{return new Response('Invalid market snapshot',{status:400});}
    if(last&&last.at>=data.at)return new Response('Out of order',{status:409});
    await this.marketStore.put({[key]:data});
    return Response.json({ok:true});
   }
   return Response.json(last??{error:'等待采集'},{status:last?200:503,headers:{'Cache-Control':'no-store'}});
  });
  if(path==='/binance')return this.ctx.blockConcurrencyWhile(async()=>{
   if(request.method==='POST'){
    const text=await request.text();if(text.length>2000000)return new Response('Payload too large',{status:413});
    try{const data=JSON.parse(text);
     if(data?.kind==='collector-failure'){
      const {observedAt,status,retryAt}=data,now=Date.now();
      if(!Number.isSafeInteger(observedAt)||Math.abs(observedAt-now)>150000||!(status==null||Number.isInteger(status)&&status>=100&&status<=599)||!(retryAt==null||Number.isSafeInteger(retryAt)&&retryAt>=observedAt-5000))return new Response('Invalid collector status',{status:400});
      const previous=await this.marketStore.get<{observedAt:number}>('binance-failure');
      if(!previous||previous.observedAt<observedAt)await this.marketStore.put({'binance-failure':{observedAt,status,retryAt}});
      return Response.json({ok:true});
     }
     if(!validateBinanceSnapshot(data))return new Response('Invalid Binance snapshot',{status:400});
     const previous=await this.marketStore.get<{collectedAt:number}>('binance-meta')??await this.marketStore.get<{collectedAt:number}>('binance');if(previous&&previous.collectedAt>=data.collectedAt)return new Response('Out of order',{status:409});
     await this.marketStore.put(compactBinanceWrites(data));return Response.json({ok:true,count:data.info.symbols.length,storage:this.marketStore.status()});
    }catch{return new Response('Invalid snapshot',{status:400});}
   }
   const data=await readBinanceStorage(k=>this.marketStore.get(k));const failure=await this.marketStore.get<{observedAt:number}>('binance-failure');return data?Response.json({...data,collectorFailure:failure&&failure.observedAt>data.collectedAt?failure:null,storage:this.marketStore.status()},{headers:{'Cache-Control':'no-store'}}):Response.json({error:'Binance公共采集尚未上传'},{status:503});
  });
  if(path==='/momentum')return this.ctx.blockConcurrencyWhile(async()=>{
   const meta=await this.ctx.storage.get<{dates:string[],observedAt:number,chunks:number}>('momentum');
   if(request.method==='POST'){
    const text=await request.text();
    if(text.length>2500000)return new Response('Payload too large',{status:413});
    let data;
    try{
     data=JSON.parse(text);
     validateCloses(data,Date.now(),momentumSymbols);
    }catch{return new Response('Invalid closing prices',{status:400});}
    if(meta&&(data.dates.at(-1)<meta.dates.at(-1)!||data.observedAt<=meta.observedAt))return new Response('Out of order',{status:409});
    const chunks=Math.ceil(momentumSymbols.length/24);
    const values:Record<string,unknown>={momentum:{dates:data.dates,observedAt:data.observedAt,chunks}};
    for(let i=0;i<chunks;i++)values['closes:'+i]=Object.fromEntries(momentumSymbols.slice(i*24,i*24+24).map(t=>[t,data.prices[t]]));
    await this.ctx.storage.put(values);
    return Response.json({ok:true,asOf:data.dates.at(-1)});
   }
   const cash=await this.marketStore.get<{benchmarks?:unknown[],collectedAt:number}>('cash');
   const batch=meta?await this.ctx.storage.get(Array.from({length:meta.chunks},(_,i)=>'closes:'+i)):null;
   const daily=meta&&batch?.size===meta.chunks?{dates:meta.dates,observedAt:meta.observedAt,prices:Object.assign({},...batch.values())}:null;
   return Response.json({daily,benchmarks:cash?.benchmarks??[],collectedAt:cash?.collectedAt},{headers:{'Cache-Control':'no-store'}});
  });
  if(path==='/cash')return this.ctx.blockConcurrencyWhile(async()=>{
   if(request.method==='POST'){
    const text=await request.text();if(text.length>250000)return new Response('Payload too large',{status:413});
    try{
     const data=JSON.parse(text),symbols=US_SECURITIES.map(a=>a.id),aquotes=longbridgeQuotes(data.rows,symbols);
     if(!Number.isFinite(data.collectedAt)||Math.abs(Date.now()-data.collectedAt)>60000||!Object.keys(aquotes).length||!Array.isArray(data.rows)||data.rows.length>symbols.length+1||new Set(data.rows.map((r:any)=>r.symbol)).size!==data.rows.length||data.rows.some((r:any)=>r.symbol!==HK_SYMBOL&&!US_SECURITIES.some(a=>a.code===r.symbol))||(data.hkdFx!=null&&!validHkdFx(data.hkdFx)))return Response.json({error:'Invalid or incomplete quotes',schemaVersion:3,ageMs:Date.now()-data.collectedAt,rows:data.rows?.length,limit:symbols.length+1,usParsed:Object.keys(aquotes).length,fxValid:data.hkdFx==null||validHkdFx(data.hkdFx)},{status:400});
     const previous=await this.marketStore.get<{collectedAt:number}>('cash');
     if(previous&&previous.collectedAt>=data.collectedAt)return new Response('Out of order',{status:409});
     const rows=data.rows.map((r:any)=>({symbol:r.symbol,last_done:r.last_done,timestamp:r.timestamp,pre_market_quote:r.pre_market_quote,post_market_quote:r.post_market_quote,overnight_quote:r.overnight_quote}));
     const cnRows=Array.isArray(data.cnRows)?data.cnRows.slice(0,SECURITIES.length)
      .filter((r:any)=>SECURITIES.some(a=>a.code===r?.symbol&&/\.(SH|SZ)$/.test(a.code)))
      .map((r:any)=>({symbol:r.symbol,timestamp:r.timestamp,last_done:r.last_done})):[];
     const benchmarks=Array.isArray(data.benchmarks)?data.benchmarks.filter((r:any)=>['SPY.US','QQQ.US'].includes(r?.symbol)).slice(0,2):[];
     await this.marketStore.put({cash:{rows,cnRows,benchmarks,collectedAt:data.collectedAt,hkdFx:data.hkdFx??null}});return Response.json({ok:true,count:Object.keys(aquotes).length,storage:this.marketStore.status()});
    }catch{return new Response('Invalid quotes',{status:400});}
   }
   const data=await this.marketStore.get<Record<string,unknown>>('cash');return data?Response.json({...data,schemaVersion:3,storage:this.marketStore.status()},{headers:{'Cache-Control':'no-store'}}):Response.json({error:'长桥采集尚未上传',schemaVersion:3},{status:503});
  });
  if(request.method!=='GET')return new Response('GET only',{status:405});
  const u=new URL(request.url),provider=u.searchParams.get('provider')??'',target=u.searchParams.get('target')??'';
  const r=await this.governor.request(provider,target);return new Response(r.body,{status:r.status,headers:r.headers});
 }
}
