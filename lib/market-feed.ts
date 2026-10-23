import type { AQuote, Health, Level, Market, Snapshot, Venue } from './market-types';
import { SECURITIES, SOURCES } from './registry';
import { localPublicTarget } from '../scripts/public-market-route.mjs';
import { getMarketBinding } from './market-binding';
import { GOVERNED_PROVIDERS } from '../scripts/market-request-governor.mjs';
import { publicMarketHosts } from '../scripts/public-market-route.mjs';
import { loadBinanceSnapshot } from './binance-snapshot';
import {zhongjiMarket} from './zhongji-market';
import {unitreeBinanceMarket} from './unitree-market';
import {lighterRate,lighterTime} from './extra-venues';
import {loadExtraVenues} from './extra-venues';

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
async function buildSnapshot():Promise<Snapshot>{
  const health:Health[]=[],markets:Market[]=[];let aquotes:Record<string,AQuote>={};let fx:Snapshot['fx']=null;
  async function run(source:string,fn:()=>Promise<void>){const start=Date.now();try{await fn();health.push({source,ok:true,elapsedMs:Date.now()-start,detail:'本轮请求完成',at:Date.now()});}catch(e){health.push({source,ok:false,elapsedMs:Date.now()-start,detail:e instanceof Error?e.message:'数据不可用',at:Date.now()});}}
  const jobs:Promise<void>[]=[];
  jobs.push(run('A股公开参考',async()=>{
    const symbols=SECURITIES.map(s=>s.code.endsWith('.SH')?'sh'+s.code.slice(0,6):'sz'+s.code.slice(0,6));
    const r=await fetch('https://qt.gtimg.cn/q='+symbols.join(','),{signal:AbortSignal.timeout(8000)});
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
    if(!Object.keys(parsed).length)throw new Error('参考报价为空或格式变化');aquotes=parsed;
  }));
  jobs.push(run('USDC/USDT',async()=>{
    const b=await json('https://api.gateio.ws/api/v4/spot/order_book?currency_pair=USDC_USDT&limit=5');
    const bid=positive(b.bids?.[0]?.[0]),ask=positive(b.asks?.[0]?.[0]);if(!bid||!ask||bid>ask)throw new Error('无有效双边汇率');
    fx={bid,ask,sourceTime:timestamp(b.current),receivedAt:Date.now(),source:'Gate USDC_USDT 可交易盘口'};
  }));
  jobs.push(run('Gate',async()=>{
    const contracts=await metadata('gate',()=>json('https://api.gateio.ws/api/v4/futures/usdt/contracts'));
    if(!Array.isArray(contracts))throw new Error('合约目录格式变化');
    let failures=0;
    await Promise.all(SECURITIES.filter(s=>s.gate).map(async asset=>{
      let m=shell(asset.id,'Gate',asset.gate+'_USDT','USDT',asset.id==='UNITREE'?SOURCES.gateUnitree:asset.id==='CXMT'?'https://www.gate.com/zh/help/annlist/others/100836/gate-announcement-on-migration-of-cxmtusdt-pre-market-perpetual-contract-to-official-perpetual-contract-trading':(['CAMBRICON','EOPTOLINK','IEIT','MONTAGE','FII','NAURA','AMEC','SUNGROW','CMOC','BLUEFOCUS'].includes(asset.id)?SOURCES.gateFirst:SOURCES.gate));
      const c=contracts.find((x:Json)=>x.name===m.symbol);
      if(!c){markets.push({...m,error:'目录无此合约'});return;}
      m={...m,status:c.status==='trading'&&!c.in_delisting&&!c.is_pre_market?'trading':'restricted',fee:numberOrNull(c.taker_fee_rate),fundingObservedAt:metadataObservedAt('gate'),fundingNext:timestamp(c.funding_next_apply),fundingKind:'predicted',funding:numberOrNull(c.funding_rate),fundingHours:positive(c.funding_interval)?Number(c.funding_interval)/3600:null,mark:positive(c.mark_price),index:positive(c.index_price),quantityStep:positive(c.quanto_multiplier),minShares:Number(c.order_size_min)*Number(c.quanto_multiplier),maxShares:Number(c.market_order_size_max??c.order_size_max)*Number(c.quanto_multiplier)};
      try{const b=await json(`https://api.gateio.ws/api/v4/futures/usdt/order_book?contract=${m.symbol}&limit=20&with_id=true`);const mult=positive(c.quanto_multiplier);if(!mult)throw new Error('合约乘数缺失');m={...m,bids:levels(b.bids,mult,true),asks:levels(b.asks,mult),sourceTime:timestamp(b.current),receivedAt:Date.now()};}catch(e){failures++;m={...m,status:'unavailable',error:String(e)};}
      markets.push(safeBook(m));
    }));
    if(failures)throw new Error(`${failures} 个盘口请求失败，已保留缺失状态`);
  }));
  jobs.push(run('trade.xyz',async()=>{
    const [meta,contexts]=await json('https://api.hyperliquid.xyz/info',{type:'metaAndAssetCtxs',dex:'xyz'});
    await Promise.all(['CXMT','CAMBRICON','GIGADEV','UNITREE'].map(async asset=>{
      let m=shell(asset,'trade.xyz','xyz:'+asset,'USDC',SOURCES.xyz);
      const i=meta.universe.findIndex((x:Json)=>x.name===m.symbol),c=contexts[i],spec=meta.universe[i];
      if(i<0||!c||spec.isDelisted){markets.push({...m,status:'delisted',error:'未上市或已下架'});return;}
      m={...m,status:'trading',funding:numberOrNull(c.funding),fundingHours:1,fundingBase:'index',fundingObservedAt:Date.now(),fundingNext:(Math.floor(Date.now()/3600000)+1)*3600000,fundingKind:'predicted',mark:positive(c.markPx),index:positive(c.oraclePx),quantityStep:10**-Number(spec.szDecimals),minNotional:10};
      try{const b=await json('https://api.hyperliquid.xyz/info',{type:'l2Book',coin:m.symbol});m={...m,bids:levels(b.levels?.[0],1,true),asks:levels(b.levels?.[1]),sourceTime:timestamp(b.time),receivedAt:Date.now()};}catch(e){m={...m,status:'unavailable',error:String(e)};}
      markets.push(safeBook(m));
    }));
  }));
  jobs.push(run('Binance',async()=>{
    let m=shell('CXMT','Binance','CXMTUSDT','USDT',SOURCES.binance);
    const data=await loadBinanceSnapshot(),info=data.info,b=data.depth,p=data.premium.find((x:Json)=>x.symbol===m.symbol);
    const spec=info.symbols?.find((s:Json)=>s.symbol===m.symbol);
    if(!spec){markets.push({...m,status:'unlisted',error:'官方目录无此合约'});return;}
    if(!p)throw new Error('Binance标记价格缺失');
    // Funding cadence is read from the current endpoint, never inferred from an old listing.
    const fees=data.funding;
    const f=fees.find((x:Json)=>x.symbol===m.symbol);
    m={...m,status:spec?.status==='TRADING'&&spec?.underlyingType==='CN_EQUITY'?'trading':'restricted',bids:levels(b.bids,1,true),asks:levels(b.asks),sourceTime:timestamp(b.E??b.T),receivedAt:Date.now(),mark:positive(p.markPrice),index:positive(p.indexPrice),funding:numberOrNull(p.lastFundingRate),fundingObservedAt:timestamp(p.time),fundingNext:timestamp(p.nextFundingTime),fundingKind:'predicted',fundingHours:positive(f?.fundingIntervalHours),quantityStep:positive(spec?.filters?.find((f:Json)=>f.filterType==='LOT_SIZE')?.stepSize),minShares:positive(spec?.filters?.find((f:Json)=>f.filterType==='LOT_SIZE')?.minQty),maxShares:positive(spec?.filters?.find((f:Json)=>f.filterType==='MARKET_LOT_SIZE')?.maxQty),minNotional:positive(spec?.filters?.find((f:Json)=>f.filterType==='MIN_NOTIONAL')?.notional)};
    markets.push(safeBook(m));
    markets.push(safeBook(zhongjiMarket(data)));
    markets.push(safeBook(unitreeBinanceMarket(data)));
    health.push({source:'Binance公共采集链路',ok:true,elapsedMs:0,at:Date.now(),detail:'本机现有网络 → 官方fapi公共行情 → Cloudflare；10秒采集，源时间保留；无需API Key'});
  }));
  jobs.push(run('Bitget',async()=>{
    const d=(await loadExtraVenues()).bitget;if(d.error||Date.now()-d.observedAt>30000)throw Error(d.error??'Bitget采集过期');
    for(const asset of ['CXMT','UNITREE']){let m=shell(asset,'Bitget',asset+'USDT','USDT',asset==='UNITREE'?'https://www.bitget.com/support/articles/12560603892507':SOURCES.bitget);
     const c=d.specs.find((x:Json)=>x.symbol===m.symbol),p=d.tickers.find((x:Json)=>x.symbol===m.symbol),f=d.funding.find((x:Json)=>x.symbol===m.symbol);if(!c||!p){markets.push({...m,error:'目录或盘口缺失'});continue;}
     m={...m,status:c.symbolStatus==='normal'&&c.isRwa==='YES'&&c.baseCoin===asset?'trading':'restricted',bids:levels([[p.bidPr,p.bidSz]],1,true),asks:levels([[p.askPr,p.askSz]]),sourceTime:timestamp(p.ts),receivedAt:Date.now(),fee:numberOrNull(c.takerFeeRate),quantityStep:positive(c.sizeMultiplier),minShares:positive(c.minTradeNum),minNotional:positive(c.minTradeUSDT),maxShares:positive(c.maxMarketOrderQty),funding:numberOrNull(f?.fundingRate),fundingHours:positive(f?.fundingRateInterval),fundingObservedAt:timestamp(d.fundingAt),fundingNext:timestamp(f?.nextUpdate),fundingKind:'predicted',mark:positive(p.markPrice),index:positive(p.indexPrice)};markets.push(safeBook(m));
    }
  }));
  jobs.push(run('MEXC',async()=>{
    let m=shell('CXMT','MEXC','CXMTSTOCK_USDT','USDT',SOURCES.mexc,'pending');
    const [spec,b]=await Promise.all([metadata('mexc',()=>json('https://contract.mexc.com/api/v1/contract/detail')),json('https://contract.mexc.com/api/v1/contract/depth/CXMTSTOCK_USDT')]);
    const c=spec.data?.find((x:Json)=>x.symbol===m.symbol);if(!c)throw new Error('无合约规格');const mult=positive(c.contractSize);if(!mult)throw new Error('合约乘数缺失');
    m={...m,status:c.state===0?'trading':'restricted',bids:levels(b.data?.bids,mult,true),asks:levels(b.data?.asks,mult),sourceTime:timestamp(b.data?.timestamp??b.data?.ts),receivedAt:Date.now(),quantityStep:positive(c.volUnit)?Number(c.volUnit)*mult:null,minShares:Number(c.minVol)*mult,maxShares:Number(c.maxVol)*mult,fee:numberOrNull(c.takerFeeRate),error:'盘前迁移与指数规则待核；缺少可靠源时间时不计算有效机会'};markets.push(safeBook(m));
  }));
  jobs.push(run('Lighter',async()=>{
    let extra:any;try{extra=(await loadExtraVenues()).lighter;if(extra.error||Date.now()-extra.catalogAt>180000)throw Error(extra.error??'Lighter采集过期');}catch(e){health.push({source:'Lighter公共采集',ok:false,elapsedMs:0,at:Date.now(),detail:String(e)});}
    const c=extra?.details.find((x:Json)=>x.symbol==='UNITREE'&&x.market_type==='perp');
    if(c){const q=extra.quotes[c.market_id],f=q?.stats;const unitree:Market={...shell('UNITREE','Lighter','UNITREE / '+c.market_id,'USDC',SOURCES.lighter,Number(c.multiplier)===1?'verified':'pending'),status:c.status==='active'&&!c.is_frozen&&!c.market_config?.force_reduce_only?'trading':'restricted',bids:levels([[q?.ticker?.b?.price,q?.ticker?.b?.size]],1,true),asks:levels([[q?.ticker?.a?.price,q?.ticker?.a?.size]]),sourceTime:lighterTime(q?.bookTime),receivedAt:Date.now(),quantityStep:10**-Number(c.supported_size_decimals),minShares:positive(c.min_base_amount),minNotional:positive(c.min_quote_amount),fee:c.is_taker_fee_enabled===false?0:lighterRate(c.taker_fee),mark:positive(f?.mark_price),index:positive(f?.index_price),funding:lighterRate(f?.current_funding_rate),fundingLast:lighterRate(f?.funding_rate),fundingHours:1,fundingBase:'index',fundingObservedAt:lighterTime(q?.statsTime),fundingNext:f?.funding_timestamp?(Math.floor(Number(f.funding_timestamp)/3600000)+1)*3600000:null,fundingKind:'predicted'};markets.push(safeBook(unitree));}
    if(!c)markets.push({...shell('UNITREE','Lighter','UNITREE / 220','USDC',SOURCES.lighter),error:health.find(h=>h.source==='Lighter公共采集')?.detail??'官方目录无此合约'});
    let m=shell('CXMT','Lighter','CXMT / 217','USDC',SOURCES.lighter,'pending');
    const [directory,b]=await Promise.all([metadata('lighter',()=>json('https://mainnet.zklighter.elliot.ai/api/v1/orderBooks')),json('https://mainnet.zklighter.elliot.ai/api/v1/orderBookOrders?market_id=217&limit=100')]);
    const spec=directory.order_books?.find((x:Json)=>x.market_id===217&&x.symbol==='CXMT');
    m={...m,status:spec?.status==='active'?'trading':'restricted',bids:levels(b.bids,1,true),asks:levels(b.asks),receivedAt:Date.now(),error:'证券倍率与源快照时间待核，暂不列为有效组合'};markets.push(safeBook(m));
  }));
  await Promise.all(jobs);
  // Preserve failed sources as visible rows rather than silently dropping a venue.
  const expected:[string,Venue,string,'USDT'|'USDC',string][]=[['UNITREE','Binance','UNITREEUSDT','USDT',SOURCES.binanceUnitree],['UNITREE','Bitget','UNITREEUSDT','USDT','https://www.bitget.com/support/articles/12560603892507'],['UNITREE','Lighter','UNITREE / 220','USDC',SOURCES.lighter],['ZHONGJI','Binance','ZHONGJIUSDT','USDT',SOURCES.binanceZhongji],['CXMT','Binance','CXMTUSDT','USDT',SOURCES.binance],['CXMT','Bitget','CXMTUSDT','USDT',SOURCES.bitget],['CXMT','MEXC','CXMTSTOCK_USDT','USDT',SOURCES.mexc],['CXMT','Lighter','CXMT / 217','USDC',SOURCES.lighter],...['CXMT','CAMBRICON','GIGADEV','UNITREE'].map(a=>[a,'trade.xyz','xyz:'+a,'USDC',SOURCES.xyz] as [string,Venue,string,'USDT'|'USDC',string]),...SECURITIES.filter(s=>s.gate).map(s=>[s.id,'Gate',s.gate+'_USDT','USDT',SOURCES.gate] as [string,Venue,string,'USDT'|'USDC',string])];
  for(const [asset,venue,symbol,quote,evidence] of expected)if(!markets.some(m=>m.venue===venue&&m.asset===asset))markets.push({...shell(asset,venue,symbol,quote,evidence,asset==='ZHONGJI'?'pending':'verified'),error:health.find(h=>h.source===venue)?.detail??'行情不可用'});
  return {at:Date.now(),assets:SECURITIES,aquotes,markets,health,fx,mode:'live',pollingSeconds:15};
}
export async function getSnapshot():Promise<Snapshot>{
  if(cached&&Date.now()-cached.at<5_000)return cached;
  if(inFlight)return inFlight;
  inFlight=buildSnapshot().then(s=>{cached=s;return s;}).finally(()=>{inFlight=null;});return inFlight;
}




