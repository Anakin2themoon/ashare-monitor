import {ACTIVE_VENUES,isActiveVenue} from '../scripts/active-venues.mjs';
import {runBinanceStreamTrial,type StreamReport} from './binance-stream-shadow';
import {runBinanceShadow,type ShadowReport} from './binance-shadow';
import {SharedPublicReads} from '../lib/public-read-cache';
import {RANKING_POLICY_VERSION} from '../scripts/funding-history/policy.mjs';
import {fixedPairDirections} from '../scripts/funding-history/fixed-directions.mjs';
import {compactBinanceWrites,readBinanceStorage} from '../lib/binance-storage';
import {historicalPaperCandidates,prospectiveFundingEvidence} from '../scripts/funding-history/paper-cohort.mjs';
import { DurableObject } from 'cloudflare:workers';
import { MarketRequestGovernor } from '../scripts/market-request-governor.mjs';
import { longbridgeQuotes } from '../lib/longbridge-reference';
import {HK_SYMBOL,validHkdFx} from '../lib/hk-reference';
import { US_SECURITIES } from '../lib/registry';
import { validateBinanceSnapshot } from '../lib/binance-snapshot';
import {validateExtraVenues} from '../lib/extra-venues';
import {advancePaper,initialPaper,type PaperState} from '../lib/paper-strategy';
import {paperFrame} from '../lib/paper-inputs';
import {getSnapshot} from '../lib/market-feed';
import {getUsSnapshot} from '../lib/us-market-feed';
import {runWithMarketBinding} from '../lib/market-binding';
import {marketRoute} from '../lib/market-route';
import {compactVenueWrites,readVenueStorage} from '../lib/venue-storage';
import {readResponseCache,writeResponseCache} from '../lib/response-cache-storage';
import {binanceHealthInput,venueHealthInput,collectorHealth} from '../lib/data-health';
import {GOVERNED_PROVIDERS} from '../scripts/market-request-governor.mjs';
import {cleanHistoryBatch,historyIsNewer,compactHistoryWrites,readHistorySeries,historyRoute,HISTORY_VENUES} from '../lib/funding-history-storage';
import {historyPairSummaries} from '../scripts/funding-history/summary.mjs';
import {advanceSuite,initialSuite,type PaperSuite,type SettledPrint} from '../lib/paper-suite';
import {readSuite,compactSuiteWrites} from '../lib/paper-suite-storage';
import {validPaperControl,preparePaperReset} from '../lib/paper-reset';
import {mergeFundingSnapshots} from '../lib/funding-snapshot';
import type {Snapshot} from '../lib/market-types';
import seedIndex from '../data/paper-index-universe.json';
import {MarketStorage,isStorageQuota,storageFailure,quotaMessage} from '../lib/market-storage';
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
 private volatileSuiteError:{at:number;message:string}|undefined;
 private paperPending:Promise<PaperState>|null=null;
 private async tickSuite(){
  const old=await readSuite(k=>this.ctx.storage.get(k))??initialSuite();
  if(Date.now()-old.lastTick<55000)return;
  const read=async(name:string,path:string)=>{const r=await this.env.MARKET_GOVERNOR!.get(this.env.MARKET_GOVERNOR!.idFromName(name)).fetch('https://internal/'+path);if(!r.ok)throw Error(path+' HTTP '+r.status);return r.json() as Promise<any>;};
  const errors:string[]=[],parts=await Promise.all([['CN','snapshot?region=CN'],['US reference','snapshot?region=US&segment=reference'],['US cex','snapshot?region=US&segment=cex'],['US dex','snapshot?region=US&segment=dex']].map(async([label,path])=>{try{return {label,snapshot:await read('shared-market-snapshots-v2',path) as Snapshot};}catch(e){errors.push(label+': '+(e instanceof Error?e.message:'行情失败'));return {label,error:'行情不可用'};}}));
  const cn=parts[0].snapshot,usParts=parts.slice(1),us=usParts.some(p=>p.snapshot)?{...mergeFundingSnapshots(usParts),assets:parts.find(p=>p.label.startsWith('US')&&p.snapshot)?.snapshot?.assets??[],usdFx:usParts.find(p=>p.snapshot?.usdFx)?.snapshot?.usdFx}:undefined;
  const funding=mergeFundingSnapshots(parts),prints:SettledPrint[]=[],wanted=new Map<string,{asset:string;venue:string;symbol:string}>();
  for(const b of Object.values(old.books))for(const p of b.positions)if(p.status==='OPEN'||Date.now()-(p.closedAt??0)<2*86400000)for(const l of p.legs)wanted.set(p.asset+':'+l.venue,{asset:p.asset,venue:l.venue,symbol:l.symbol});
  const assets=[...new Set([...wanted.values()].map(x=>x.asset))];
  await Promise.all(assets.map(async asset=>{try{const d=await read('funding-history-v1','funding/history-archive?asset='+encodeURIComponent(asset));for(const h of d.series??[]){const w=wanted.get(asset+':'+h.venue);if(!w||h.symbol!==w.symbol||!h.unitVerified||h.mapping!=='verified')continue;for(const e of h.events??[])prints.push({asset,venue:h.venue,symbol:h.symbol,at:e.at,rate:e.rate,kind:e.kind,markPrice:e.markPrice,verified:h.coverage.some((c:any)=>c.verified&&c.start<=e.at&&c.end>e.at)});}}catch{errors.push(asset+'历史结算暂缺，保留待核');}}));
  const index=await read('extra-venues-v1','venues/index').catch(()=>null);
  const historyCatalog=await read('funding-history-v1','funding/history').catch(()=>{errors.push('Historical funding evidence unavailable');return null;});
  const historyFundingCandidates=historicalPaperCandidates(historyCatalog,Date.now()),fundingHistoryEvidence=prospectiveFundingEvidence(historyCatalog,Date.now());
  const legacyStatus=await read('paper-engine-v1','paper/status'),state=advanceSuite(old,{now:Date.now(),cn,us,funding,prints,errors,historyFundingCandidates,fundingHistoryEvidence,indexUniverse:index??seedIndex,legacyOpen:legacyStatus.state?.positions.some((p:any)=>p.status==='OPEN')});
  await this.ctx.blockConcurrencyWhile(async()=>{
   const writes:Record<string,unknown>={};for(const e of state.events.filter(e=>e.id>old.sequence))writes['suite-event:'+String(e.id).padStart(12,'0')]=e;
   // Persist individual fills and completed execution groups beyond the recent UI window.
   for(const r of state.fundingAutomation?.runs??[]){
    for(const fill of r.fills.filter(fill=>fill.at>old.lastTick))writes['suite-funding-fill:'+fill.id]=fill;
    if(r.endedAt&&r.endedAt>old.lastTick){const json=JSON.stringify(r),key='suite-funding-run:'+r.id;writes[key+':meta']={parts:Math.ceil(json.length/24000),endedAt:r.endedAt};for(let i=0;i<json.length;i+=24000)writes[key+':'+i/24000]=json.slice(i,i+24000);}
   }
   for(const o of state.orders?.filter(o=>o.endedAt&&o.endedAt>old.lastTick)??[]){const json=JSON.stringify(o);for(let i=0;i<json.length;i+=24000)writes[`suite-limit:${o.id}:${i/24000}`]=json.slice(i,i+24000);}
   // Durable trade journal survives compacting recent closed positions in the dashboard state.
   for(const b of Object.values(state.books))for(const p of b.positions.filter(p=>p.closedAt&&p.closedAt>old.lastTick)){
    const json=JSON.stringify(p);for(let i=0;i<json.length;i+=24000)writes[`suite-trade:${p.id}:${i/24000}`]=json.slice(i,i+24000);
   }
   for(const b of Object.values(state.books)){const closed=b.positions.filter(p=>p.status==='CLOSED');if(closed.length>100)b.positions=b.positions.filter(p=>p.status==='OPEN'||Date.now()-(p.closedAt??0)<2*86400000||closed.indexOf(p)>=closed.length-100);}
   await this.ctx.storage.put({...writes,...compactSuiteWrites(state)});
  });
 }
 private async tickPaper():Promise<PaperState>{
  if(this.paperPending)return this.paperPending;
  let needsAlarm=false;
  this.paperPending=(async()=>{
   try{
    const saved=await this.ctx.storage.get<PaperState>('paper');
    if(saved&&!saved.enabled&&!saved.positions.some(p=>p.status==='OPEN'))return saved;
    needsAlarm=true;
    const ns=this.env.MARKET_GOVERNOR;if(!ns)throw Error('行情存储未配置');
    const read=async(name:string,path:string)=>{const r=await ns.get(ns.idFromName(name)).fetch('https://internal/'+path);if(!r.ok)throw Error(path+' HTTP '+r.status);return r.json();};
    const [binance,cash]=await Promise.all([read('binance-public-snapshot-v1','binance'),read('longbridge-cash-v1','cash')]);
    return await this.ctx.blockConcurrencyWhile(async()=>{
     const old=await this.ctx.storage.get<PaperState>('paper')??initialPaper();
     // Retire old entry logic without resetting any existing cash, positions, or journals.
     old.enabled=false;const state=advancePaper(old,paperFrame(binance,cash));
     await this.ctx.storage.put('paper',state);
     const newEvents=state.events.filter(e=>e.id>old.sequence);for(const e of newEvents)await this.ctx.storage.put('paper-event:'+String(e.id).padStart(12,'0'),e);
     for(const p of state.positions.filter(p=>p.closedAt&&(p.closedAt>old.lastTick||p.funding!==old.positions.find(o=>o.id===p.id)?.funding)))await this.ctx.storage.put('paper-trade:'+p.id,p);
     // Keep active and recent closed positions for late funding reconciliation; journal persists independently.
     const closed=state.positions.filter(p=>p.status==='CLOSED');if(closed.length>50){state.positions=state.positions.filter(p=>p.status==='OPEN'||closed.indexOf(p)>=closed.length-50);await this.ctx.storage.put('paper',state);}
     return state;
    });
   }catch(e){
    const state=await this.ctx.storage.get<PaperState>('paper')??initialPaper();state.feedError=e instanceof Error?e.message:'采集异常';
    // Advance without executable input: keep positions open, flag deadline breach, never fabricate an exit.
    const next=advancePaper(state,{now:Date.now(),binanceAt:0,cashCollectedAt:0,fx:null,scheduleAt:0,sessions:[],quotes:[],funding:[],historyAt:0,error:state.feedError});await this.ctx.storage.put('paper',next);return next;
   }finally{try{if(needsAlarm)await this.ctx.storage.setAlarm(Date.now()+60000);else if(await this.ctx.storage.getAlarm()!==null)await this.ctx.storage.deleteAlarm();}catch(e){if(!isStorageQuota(e))throw e;}}
  })().finally(()=>{this.paperPending=null;});return this.paperPending;
 }
 private suitePending:Promise<void>|null=null;
 private async runSuite(){
  if(this.suitePending)return this.suitePending;
  this.suitePending=(async()=>{try{if(!await this.ctx.storage.get('suite-engine'))await this.ctx.storage.put('suite-engine',true);await this.tickSuite();this.volatileSuiteError=undefined;if(await this.ctx.storage.get('paper-suite-error'))await this.ctx.storage.delete('paper-suite-error');}catch(e){this.volatileSuiteError={at:Date.now(),message:isStorageQuota(e)?quotaMessage:e instanceof Error?e.message:'策略异常'};if(!isStorageQuota(e))await this.ctx.storage.put('paper-suite-error',this.volatileSuiteError);}finally{try{await this.ctx.storage.setAlarm(Date.now()+60000);}catch(e){if(!isStorageQuota(e))throw e;}}})().finally(()=>{this.suitePending=null;});return this.suitePending;
 }
 async alarm(){try{if(await this.ctx.storage.get('suite-engine'))await this.runSuite();else await this.tickPaper();}catch(e){if(!isStorageQuota(e))throw e;this.volatileSuiteError={at:Date.now(),message:quotaMessage};}}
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
  if(path==='/venues/index'){const meta=await this.marketStore.get<any>('venues-meta');return Response.json(meta?.indexUniverse??null);}
  if(path==='/paper/suite-status')return Response.json({suite:await readSuite(k=>this.ctx.storage.get(k)),suiteError:await this.ctx.storage.get('paper-suite-error'),suiteNextAlarm:await this.ctx.storage.getAlarm()},{headers:{'Cache-Control':'no-store'}});
  if(path==='/paper/suite-tick'&&request.method==='POST'){await this.runSuite();return this.volatileSuiteError?Response.json({ok:false,error:this.volatileSuiteError.message},{status:503}):Response.json({ok:true});}
  if(path==='/paper/suite-control'&&request.method==='POST'){
   const body=await request.json() as any;if(!validPaperControl(body))return new Response('Paper only',{status:400});
   if(body.action==='reset'){
    if(this.suitePending)await this.suitePending;
    return this.ctx.blockConcurrencyWhile(async()=>{
     const saved=await this.ctx.storage.get<any>('suite-reset-receipt:'+body.requestId);
     if(saved)return saved.previousStartedAt===body.expectedStartedAt?Response.json({ok:true,duplicate:true,...saved}):new Response('Reset request conflict',{status:409});
     const previous=await readSuite(k=>this.ctx.storage.get(k));if(!previous||previous.startedAt!==body.expectedStartedAt)return new Response('Ledger changed; reset refused',{status:409});
     const reset=preparePaperReset(previous,Date.now(),body.requestId);
     await this.ctx.storage.transaction(async tx=>{await tx.put(reset.writes);await tx.delete('paper-suite-error');});
     await this.ctx.storage.setAlarm(Date.now()+60000);return Response.json({ok:true,...reset.receipt});
    });
   }
   if(this.suitePending)await this.suitePending;const state=await readSuite(k=>this.ctx.storage.get(k))??initialSuite();state.enabled=body.action==='resume';await this.ctx.storage.put(compactSuiteWrites(state));await this.runSuite();return Response.json({ok:true});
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
   const [binance,venues,cash,...governors]=await Promise.all([
    read('binance-public-snapshot-v1','binance/health'),read('extra-venues-v1','venues/health'),read('longbridge-cash-v1','cash'),
    ...GOVERNED_PROVIDERS.filter(p=>p==='binance'||p==='tencent').map((p:string)=>read(p,'diagnostics?provider='+p))
   ]);
   const health=collectorHealth(binance,venues,cash);
   return {...health,collectors:health.collectors.filter(c=>c.source==='长桥'||isActiveVenue(c.source)),localGovernors:health.localGovernors.filter(g=>g.provider==='binance'),storage:{binance:binance?.storage,venues:venues?.storage,cash:cash?.storage},governors:governors.filter(Boolean)};
   });
  }
  if(path==='/paper/status'){
   if(request.method!=='GET')return new Response('GET only',{status:405});
   const state=await this.ctx.storage.get<PaperState>('paper');return Response.json({state:state??initialPaper(),suite:await readSuite(k=>this.ctx.storage.get(k)),suiteError:await this.ctx.storage.get('paper-suite-error'),persisted:!!state,nextAlarm:await this.ctx.storage.getAlarm(),serverTime:Date.now(),runtime:'cloudflare-durable-alarm',liveOrdersAllowed:false},{headers:{'Cache-Control':'no-store'}});
  }
  if(path==='/paper/tick'&&request.method==='POST')return Response.json(await this.tickPaper());
  if(path==='/paper/control'&&request.method==='POST'){
   let body:{action?:string;mode?:string};try{body=await request.json() as typeof body;}catch{return new Response('Invalid JSON',{status:400});}if(!body||Object.keys(body).some(k=>!['action','mode'].includes(k))||body.mode!=='paper'||!['pause','resume'].includes(body.action??''))return new Response('Paper pause/resume only',{status:400});
   if(this.paperPending)await this.paperPending;
   await this.ctx.blockConcurrencyWhile(async()=>{const state=await this.ctx.storage.get<PaperState>('paper')??initialPaper();state.enabled=body.action==='resume';const e={id:++state.sequence,at:Date.now(),type:'CONTROL',message:'模拟账户运维 '+body.action};state.events.push(e);state.events=state.events.slice(-150);await this.ctx.storage.put('paper-event:'+String(e.id).padStart(12,'0'),e);await this.ctx.storage.put('paper',state);});
   return Response.json(await this.tickPaper());
  }
  if(path==='/venues')return this.ctx.blockConcurrencyWhile(async()=>{
   if(request.method==='POST'){
    const text=await request.text();if(text.length>3000000)return new Response('Payload too large',{status:413});
    try{const data=JSON.parse(text);if(!validateExtraVenues(data))return new Response('Invalid snapshot',{status:400});const old=await this.marketStore.get<{collectedAt:number}>('venues-meta')??await this.marketStore.get<{collectedAt:number}>('venues');if(old&&old.collectedAt>=data.collectedAt)return new Response('Out of order',{status:409});await this.marketStore.put(compactVenueWrites(data));return Response.json({ok:true,storage:this.marketStore.status()});}catch{return new Response('Invalid snapshot',{status:400});}
   }
   const meta=await this.marketStore.get<{collectedAt:number}>('venues-meta');if(meta)return Response.json({...await readVenueStorage(meta,key=>this.marketStore.get(key)),storage:this.marketStore.status()},{headers:{'Cache-Control':'no-store'}});const data=await this.marketStore.get<Record<string,unknown>>('venues');return data?Response.json({...data,schemaVersion:2},{headers:{'Cache-Control':'no-store'}}):new Response('Not collected yet',{status:503});
  });
  if(path==='/diagnostics')return Response.json(this.governor.diagnostics(new URL(request.url).searchParams.get('provider')??'binance'),{headers:{'Cache-Control':'no-store'}});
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
  if(path==='/cash')return this.ctx.blockConcurrencyWhile(async()=>{
   if(request.method==='POST'){
    const text=await request.text();if(text.length>250000)return new Response('Payload too large',{status:413});
    try{
     const data=JSON.parse(text),symbols=US_SECURITIES.map(a=>a.id),aquotes=longbridgeQuotes(data.rows,symbols);
     if(!Number.isFinite(data.collectedAt)||Math.abs(Date.now()-data.collectedAt)>60000||!Object.keys(aquotes).length||!Array.isArray(data.rows)||data.rows.length>symbols.length+1||new Set(data.rows.map((r:any)=>r.symbol)).size!==data.rows.length||data.rows.some((r:any)=>r.symbol!==HK_SYMBOL&&!US_SECURITIES.some(a=>a.code===r.symbol))||(data.hkdFx!=null&&!validHkdFx(data.hkdFx)))return Response.json({error:'Invalid or incomplete quotes',schemaVersion:3,ageMs:Date.now()-data.collectedAt,rows:data.rows?.length,limit:symbols.length+1,usParsed:Object.keys(aquotes).length,fxValid:data.hkdFx==null||validHkdFx(data.hkdFx)},{status:400});
     const previous=await this.marketStore.get<{collectedAt:number}>('cash');
     if(previous&&previous.collectedAt>=data.collectedAt)return new Response('Out of order',{status:409});
     const rows=data.rows.map((r:any)=>({symbol:r.symbol,last_done:r.last_done,timestamp:r.timestamp,pre_market_quote:r.pre_market_quote,post_market_quote:r.post_market_quote,overnight_quote:r.overnight_quote}));
     await this.marketStore.put({cash:{rows,collectedAt:data.collectedAt,hkdFx:data.hkdFx??null}});return Response.json({ok:true,count:Object.keys(aquotes).length,storage:this.marketStore.status()});
    }catch{return new Response('Invalid quotes',{status:400});}
   }
   const data=await this.marketStore.get<Record<string,unknown>>('cash');return data?Response.json({...data,schemaVersion:3,storage:this.marketStore.status()},{headers:{'Cache-Control':'no-store'}}):Response.json({error:'长桥采集尚未上传',schemaVersion:3},{status:503});
  });
  if(request.method!=='GET')return new Response('GET only',{status:405});
  const u=new URL(request.url),provider=u.searchParams.get('provider')??'',target=u.searchParams.get('target')??'';
  const r=await this.governor.request(provider,target);return new Response(r.body,{status:r.status,headers:r.headers});
 }
}
