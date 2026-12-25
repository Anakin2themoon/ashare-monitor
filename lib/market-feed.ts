import {xyzOrderLimits} from '../scripts/xyz-limits.mjs';
import {mainlandQuotes} from './longbridge-reference.ts';
import {enrichFundingResearch} from './funding-research-feed.ts';
import {marketActivity} from './market-activity.ts';
import type { AQuote, Health, Level, Market, Snapshot, Venue } from './market-types';
import { SECURITIES, SOURCES } from './registry';
import { localPublicTarget } from '../scripts/public-market-route.mjs';
import { getMarketBinding,marketStorageHealth } from './market-binding';
import { GOVERNED_PROVIDERS } from '../scripts/market-request-governor.mjs';
import { publicMarketHosts } from '../scripts/public-market-route.mjs';
import { loadBinanceSnapshot,loadBinanceSpotFx,withLastBinanceListing } from './binance-snapshot';
import {zhongjiMarket} from './zhongji-market';
import {unitreeBinanceMarket} from './unitree-market';
import {hkCashReference} from './hk-reference';
import {loadExtraVenues} from './extra-venues';
import {DATA_POLICY} from '../scripts/data-policy.mjs';
import {bitgetBase} from '../scripts/us-universe.mjs';
import {xyzTradingFee} from '../scripts/trading-fees.mjs';
import {loadKrakenUsdcReference} from './usdc-reference';

export async function loadUsdcReference(){
  try{return await loadBinanceSpotFx();}
  catch{
   const bitget=(await loadExtraVenues().catch(()=>null))?.bitget?.spotFx;
   const now=Date.now();
   if(bitget?.source==='Bitget USDC/USDT'&&bitget.bid>0&&bitget.ask>=bitget.bid&&
     Number.isSafeInteger(bitget.sourceTime)&&bitget.sourceTime<=now&&now-bitget.sourceTime<=DATA_POLICY.fxTtlMs&&
     Number.isSafeInteger(bitget.receivedAt)&&bitget.receivedAt<=now)return bitget;
   return loadKrakenUsdcReference();
  }
}

// Public market data only. Each request has a deadline; failed feeds remain missing.
type Json = Record<string, any>;
let cached: Snapshot | null = null;
let inFlight: Promise<Snapshot> | null = null;
const metadataCache = new Map<string,{at:number; value:any}>();
export async function json(url:string, body?:unknown):Promise<any> {
  const target=body?url:localPublicTarget(url,process.env.NODE_ENV==='development');
  const u=new URL(url),provider=GOVERNED_PROVIDERS.find(p=>publicMarketHosts[p as keyof typeof publicMarketHosts]===u.hostname);
  const namespace=getMarketBinding();
  const context=u.hostname+' '+u.pathname+': ';
  let response:Response;
  try{response=namespace&&provider&&!body?await namespace.get(namespace.idFromName(provider)).fetch('https://market.internal/?provider='+provider+'&target='+encodeURIComponent(u.pathname+u.search)):await fetch(target,{signal:AbortSignal.timeout(8000),headers:{Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},...(body?{method:'POST',body:JSON.stringify(body)}:{})});}
  catch(e){throw new Error(`${context}${e instanceof Error?e.message:'请求失败'}`);}
  if(!response.ok){let detail='';try{const e=await response.json() as Json;detail=String(e.error??e.msg??e.message??'').slice(0,220);}catch{}throw new Error(`${context}HTTP ${response.status}${detail?' · '+detail:''}`);}
  const data=await response.json() as Json;
  if(data.success===false || data.code && !['00000',200,0].includes(data.code))throw new Error(`接口拒绝 ${data.code}: ${String(data.msg??data.message??'').slice(0,100)}`);
  return data;
}
export const metadataObservedAt=(key:string):number|null=>metadataCache.get(key)?.at??null;
export async function metadata(key:string,fn:()=>Promise<any>){
  // The shared governor owns these TTLs. Layering another 60s cache here
  // could extend metadata age and conceal a provider-wide cooldown.
  if(['binance','binance_funding','bitget','bitget_all','mexc'].includes(key))return fn();
  const old=metadataCache.get(key);if(old&&Date.now()-old.at<60_000)return old.value;
  const value=await fn();metadataCache.set(key,{at:Date.now(),value});return value;
}
export const positive=(v:unknown):number|null=>{const n=Number(v);return Number.isFinite(n)&&n>0?n:null;};
export const numberOrNull=(v:unknown):number|null=>v===null||v===undefined||v===''?null:Number.isFinite(Number(v))?Number(v):null;
export function timestamp(v:unknown){const n=positive(v);return n===null?null:n<1e12?n*1000:n;}
export function levels(raw:any[], multiplier=1, descending=false):Level[]{
  if(!Array.isArray(raw)||!positive(multiplier))return [];
  return raw.map(x=>({price:Number(x.p??x.px??x.price??x[0]),shares:Number(x.s??x.sz??x.remaining_base_amount??x[1])*multiplier}))
    .filter(x=>positive(x.price)&&positive(x.shares)).sort((a,b)=>descending?b.price-a.price:a.price-b.price).slice(0,100);
}
export function safeBook(m:Market):Market {
  if(m.bids[0]&&m.asks[0]&&m.bids[0].price>=m.asks[0].price)return {...m,status:'invalid',error:'交叉或锁定盘口，已隔离',bids:[],asks:[]};
  return m;
}
export function shell(asset:string,venue:Venue,symbol:string,quote:'USDT'|'USDC',evidence:string,mapping:'verified'|'pending'='verified'):Market {
  return {id:`${venue}:${symbol}`,asset,venue,symbol,quote,evidence,mapping,bids:[],asks:[],status:'unavailable',sourceTime:null,receivedAt:Date.now(),fee:null,funding:null,fundingHours:null,mark:null,index:null,quantityStep:null};
}
export function bitgetMarket(asset:string,symbol:string,data:Json):Market|null{
 const spec=data.specs.find((s:Json)=>s.symbol===symbol);
 if(!spec||spec.baseCoin!==bitgetBase(asset)||spec.quoteCoin!=='USDT'||spec.isRwa!=='YES'||spec.symbolType!=='perpetual')return null;
 const quote=data.tickers.find((s:Json)=>s.symbol===symbol);
 const rate=data.funding.find((s:Json)=>s.symbol===symbol);
 const m=shell(asset,'Bitget',symbol,'USDT',SOURCES.bitget);
 if(spec.symbolStatus!=='normal')return {...m,status:'restricted',error:'Bitget 合约暂停开仓'};
 if(!quote)return {...m,error:'已上市，但本轮缺少盘口'};
 return safeBook({...m,status:'trading',bids:levels([[quote.bidPr,quote.bidSz]],1,true),asks:levels([[quote.askPr,quote.askSz]]),
  sourceTime:timestamp(quote.ts),mark:positive(quote.markPrice),index:positive(quote.indexPrice),fundingBase:'mark',
  fee:numberOrNull(spec.takerFeeRate),makerFee:numberOrNull(spec.makerFeeRate),fundingKind:'predicted',
  funding:numberOrNull(rate?.fundingRate),fundingHours:positive(rate?.fundingRateInterval),
  fundingObservedAt:timestamp(data.fundingAt),fundingNext:timestamp(rate?.nextUpdate),
  quantityStep:positive(spec.sizeMultiplier),minShares:positive(spec.minTradeNum),minNotional:positive(spec.minTradeUSDT),
  maxShares:numberOrNull(spec.maxMarketOrderQty),limitMaxShares:positive(spec.maxOrderQty),
  error:'Bitget 买一/卖一可见深度'});
}

async function buildSnapshot():Promise<Snapshot>{
  const health:Health[]=[],markets:Market[]=[];let aquotes:Record<string,AQuote>={};let fx:Snapshot['fx']=null;let hkdFx:Snapshot['hkdFx']=null;
  async function run(source:string,fn:()=>Promise<void>){const start=Date.now();try{await fn();health.push({source,ok:true,elapsedMs:Date.now()-start,detail:'本轮请求完成',at:Date.now()});}catch(e){health.push({source,ok:false,elapsedMs:Date.now()-start,detail:e instanceof Error?e.message:'数据不可用',at:Date.now()});}}
  let mainland:Record<string,AQuote>={};
  const jobs:Promise<void>[]=[];
  jobs.push(run('A股公开参考',async()=>{
    const symbols=SECURITIES.filter(s=>/\.(SH|SZ)$/.test(s.code)).map(s=>s.code.endsWith('.SH')?'sh'+s.code.slice(0,6):'sz'+s.code.slice(0,6));
    const url='https://qt.gtimg.cn/q='+symbols.join(','),ns=getMarketBinding();
    const r=ns&&process.env.NODE_ENV!=='development'?await ns.get(ns.idFromName('tencent')).fetch('https://internal/?provider=tencent&target='+encodeURIComponent('/q='+symbols.join(','))):await fetch(localPublicTarget(url,process.env.NODE_ENV==='development'),{signal:AbortSignal.timeout(8000)});
    if(!r.ok)throw new Error(`HTTP ${r.status}`);
    const body=await r.text();const parsed:Record<string,AQuote>={};
    for(const line of body.split(';')){
      const match=line.match(/v_(sh|sz)(\d{6})="([\s\S]*?)"/);if(!match)continue;
      const fields=match[3].split('~'),asset=SECURITIES.find(s=>s.code===`${match[2]}.${match[1]==='sh'?'SH':'SZ'}`),dt=fields[30];
      if(!asset||!positive(fields[3])||!/^\d{14}$/.test(dt))continue;
      const ts=Date.parse(`${dt.slice(0,4)}-${dt.slice(4,6)}-${dt.slice(6,8)}T${dt.slice(8,10)}:${dt.slice(10,12)}:${dt.slice(12,14)}+08:00`);
      if(!Number.isFinite(ts)||ts>Date.now()+60_000)continue;
      parsed[asset.id]={price:Number(fields[3]),bid:positive(fields[9]),ask:positive(fields[19]),sourceTime:ts,receivedAt:Date.now(),source:'腾讯公开快照 · 非授权执行行情'};
    }
    if(!Object.keys(parsed).length)throw new Error('参考报价为空或格式变化');Object.assign(aquotes,parsed);
  }));
  jobs.push(run('港股3308.HK与汇率',async()=>{
    const binding=getMarketBinding(),local=process.env.NODE_ENV==='development';
    const response=binding&&!local?await binding.get(binding.idFromName('longbridge-cash-v1')).fetch('https://internal/cash'):await fetch(local?'http://127.0.0.1:5173/__local/longbridge-reference':'https://ashare.date/api/longbridge/reference',{signal:AbortSignal.timeout(8000)});
    if(!response.ok)throw Error('长桥港股采集 HTTP '+response.status);
    const cash=await response.json() as Parameters<typeof mainlandQuotes>[0];
    mainland=mainlandQuotes(cash,SECURITIES);
    const d=hkCashReference(cash);if(d.quote)aquotes.ZHONGJI=d.quote;hkdFx=d.fx;if(d.error)throw Error(d.error);
  }));
  jobs.push(run('USDC/USDT',async()=>{fx=await loadUsdcReference();}));
  jobs.push(run('trade.xyz',async()=>{
    const data=(await loadExtraVenues()).xyz;
    if(!data||Date.now()-data.observedAt>DATA_POLICY.fundingTtlMs)throw Error(data?.error??'trade.xyz共享资金费上下文过期/未就绪');let ready=0;
    for(const asset of ['CXMT','CAMBRICON','GIGADEV','UNITREE']){
      let m=shell(asset,'trade.xyz','xyz:'+asset,'USDC',SOURCES.xyz);
      const spec=data.specs.find((x:Json)=>x.name===m.symbol),c=data.contexts[m.symbol],b=data.quotes[m.symbol];
      if(!spec||!c||spec.isDelisted){markets.push({...m,status:'unavailable',error:'共享目录缺失或下架'});continue;}
      const fee=xyzTradingFee(spec);
      m={...m,fee:fee?.taker??null,makerFee:fee?.maker??null,feeNote:fee?.note,feeEvidence:fee?.evidence,feeObservedAt:data.observedAt,status:'trading',funding:numberOrNull(c.funding),fundingHours:1,fundingBase:'index',fundingObservedAt:timestamp(data.observedAt),fundingNext:(Math.floor(data.observedAt/3600000)+1)*3600000,fundingKind:'predicted',mark:positive(c.markPx),index:positive(c.oraclePx),quantityStep:10**-Number(spec.szDecimals),...xyzOrderLimits(spec,Number(c.markPx)),minNotional:10,bids:levels(b?.levels?.[0],1,true),asks:levels(b?.levels?.[1]),sourceTime:timestamp(b?.time),receivedAt:Date.now()};
      if(m.bids.length&&m.asks.length)ready++;markets.push(safeBook(m));
    }if(data.error||!ready)throw Error(data.error??'trade.xyz中国标的共享WS尚未获得盘口');
  }));
  jobs.push(run('Bitget',async()=>{
    const data=(await loadExtraVenues()).bitget;
    if(!data.observedAt||Date.now()-data.observedAt>DATA_POLICY.collectorTtlMs)throw Error('Bitget盘口采集过期');
    for(const asset of ['CXMT','UNITREE']){
      const market=bitgetMarket(asset,asset+'USDT',data);
      if(market)markets.push(market);
    }
  }));
  jobs.push(run('Binance',async()=>{
    let m=shell('CXMT','Binance','CXMTUSDT','USDT',SOURCES.binance);
    const data=await loadBinanceSnapshot().catch(error=>{
      for(const candidate of [m,shell('UNITREE','Binance','UNITREEUSDT','USDT',SOURCES.binanceUnitree),shell('ZHONGJI','Binance','ZHONGJIUSDT','USDT',SOURCES.binanceZhongji,'pending')]){
        markets.push(withLastBinanceListing({...candidate,error:error instanceof Error?error.message:'Binance 行情不可用'},error));
      }
      throw error;
    });
    const {info,depth:b}=data,p=data.premium.find((x:Json)=>x.symbol===m.symbol);
    const spec=info.symbols?.find((s:Json)=>s.symbol===m.symbol);
    if(!spec){markets.push({...m,status:'unlisted',error:'官方目录无此合约'});return;}
    if(!p)throw new Error('Binance标记价格缺失');
    // Funding cadence is read from the current endpoint, never inferred from an old listing.
    const fees=data.funding;
    const f=fees.find((x:Json)=>x.symbol===m.symbol);
    m={...m,status:spec?.status==='TRADING'&&spec?.underlyingType==='CN_EQUITY'?'trading':'restricted',bids:levels(b.bids,1,true),asks:levels(b.asks),sourceTime:timestamp(b.E??b.T),receivedAt:Date.now(),mark:positive(p.markPrice),index:positive(p.indexPrice),funding:numberOrNull(p.lastFundingRate),fundingObservedAt:timestamp(p.time),fundingNext:timestamp(p.nextFundingTime),fundingKind:'predicted',fundingHours:positive(f?.fundingIntervalHours),priceTick:positive(spec?.filters?.find((f:Json)=>f.filterType==='PRICE_FILTER')?.tickSize),quantityStep:positive(spec?.filters?.find((f:Json)=>f.filterType==='LOT_SIZE')?.stepSize),minShares:positive(spec?.filters?.find((f:Json)=>f.filterType==='LOT_SIZE')?.minQty),maxShares:positive(spec?.filters?.find((f:Json)=>f.filterType==='MARKET_LOT_SIZE')?.maxQty),limitMaxShares:positive(spec?.filters?.find((f:Json)=>f.filterType==='LOT_SIZE')?.maxQty),minNotional:positive(spec?.filters?.find((f:Json)=>f.filterType==='MIN_NOTIONAL')?.notional)};
    markets.push(safeBook(m));
    markets.push(safeBook(zhongjiMarket(data)));
    markets.push(safeBook(unitreeBinanceMarket(data)));
    health.push({source:'Binance公共采集链路',ok:true,elapsedMs:0,at:Date.now(),detail:'本机现有网络 → 官方fapi公共行情 → Cloudflare；60秒采集，源时间保留；无需API Key'});
  }));
  await Promise.all(jobs);
  for(const [id,q] of Object.entries(mainland)){
    if(!aquotes[id]||q.sourceTime>=aquotes[id].sourceTime-90_000||q.price===aquotes[id].price)aquotes[id]=q;
  }
  health.push({source:'长桥A股',ok:Object.keys(mainland).length>0,elapsedMs:0,at:Date.now(),detail:Object.keys(mainland).length+' 只成交参考，缺失或异价且落后超过90秒时使用腾讯'});
  // Preserve failed sources as visible rows rather than silently dropping a venue.
  const expected:[string,Venue,string,'USDT'|'USDC',string][]=[
    ['UNITREE','Binance','UNITREEUSDT','USDT',SOURCES.binanceUnitree],
    ['ZHONGJI','Binance','ZHONGJIUSDT','USDT',SOURCES.binanceZhongji],
    ['CXMT','Binance','CXMTUSDT','USDT',SOURCES.binance],
    ...['CXMT','CAMBRICON','GIGADEV','UNITREE'].map(a=>[a,'trade.xyz','xyz:'+a,'USDC',SOURCES.xyz] as [string,Venue,string,'USDT'|'USDC',string]),
  ];
  for(const [asset,venue,symbol,quote,evidence] of expected)if(!markets.some(m=>m.venue===venue&&m.asset===asset))markets.push({...shell(asset,venue,symbol,quote,evidence,asset==='ZHONGJI'?'pending':'verified'),error:health.find(h=>h.source===venue)?.detail??'行情不可用'});
  if(markets.length){const [venues,binance]=await Promise.all([loadExtraVenues().catch(()=>null),loadBinanceSnapshot().catch(()=>null)]);for(const m of markets){m.activity=marketActivity(m,venues,binance);enrichFundingResearch(m,venues,binance);}}
  return {at:Date.now(),assets:SECURITIES,aquotes,markets,health:[...health,...marketStorageHealth()],fx,hkdFx,mode:'live',pollingSeconds:DATA_POLICY.browserMs/1000};
}
export async function getSnapshot():Promise<Snapshot>{
  if(cached&&Date.now()-cached.at<DATA_POLICY.snapshotMs)return cached;
  if(inFlight)return inFlight;
  inFlight=buildSnapshot().then(s=>{cached=s;return s;}).finally(()=>{inFlight=null;});return inFlight;
}




