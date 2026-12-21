import {DATA_POLICY} from '../scripts/data-policy.mjs';
import {getMarketBinding,noteMarketStorage} from './market-binding.ts';
import {BINANCE_SYMBOLS as symbols,binanceUnderlyingType} from '../scripts/binance-symbols.mjs';
import type {Market} from './market-types';
export function validateBinanceSnapshot(data:any,now=Date.now()):boolean{
 if(!data||!Number.isFinite(data.collectedAt)||Math.abs(now-data.collectedAt)>DATA_POLICY.collectorTtlMs||!Number.isFinite(data.metaAt)||data.metaAt>now+60000||now-data.metaAt>180000||!Array.isArray(data.info?.symbols)||!Array.isArray(data.book)||!Array.isArray(data.premium)||!Array.isArray(data.funding)||!Array.isArray(data.depth?.bids)||!Array.isArray(data.depth?.asks))return false;
 if(data.info.symbols.length>symbols.length||data.book.length>symbols.length||data.premium.length>symbols.length||data.funding.length>symbols.length)return false;
 const known=new Set(data.info.symbols.map((s:any)=>s.symbol));
 if(known.size!==data.info.symbols.length||!known.has('CXMTUSDT'))return false;
 if(data.tickers24h!==undefined&&(!Array.isArray(data.tickers24h)||data.tickers24h.length>known.size||new Set(data.tickers24h.map((r:any)=>r.symbol)).size!==data.tickers24h.length||data.tickers24h.some((r:any)=>!known.has(r.symbol))))return false;
 for(const s of data.info.symbols)if(!symbols.includes(s.symbol)||s.quoteAsset!=='USDT'||s.baseAsset!==s.symbol.replace(/USDT$/,'')||s.contractType!=='TRADIFI_PERPETUAL'||s.underlyingType!==binanceUnderlyingType(s.symbol))return false;
 const validTime=(v:any)=>Number.isFinite(Number(v))&&Number(v)>0&&Number(v)<=now+60000;
 if(!validTime(data.depth.E??data.depth.T))return false;
 for(const rows of [data.book,data.premium]){
  if(new Set(rows.map((x:any)=>x.symbol)).size!==rows.length)return false;
  if(rows.some((x:any)=>!known.has(x.symbol)||!validTime(x.time)))return false;
 }
 if(data.funding.some((x:any)=>!known.has(x.symbol)||!Number.isFinite(Number(x.fundingIntervalHours))||Number(x.fundingIntervalHours)<=0))return false;
 return data.book.length>0&&data.book.every((x:any)=>['bidPrice','askPrice','bidQty','askQty'].every(k=>Number.isFinite(Number(x[k]))&&Number(x[k])>=0));
}
export function collectorFailureReason(failure:{observedAt:number;status:number|null;retryAt:number|null}|null,now=Date.now(),allowCooling=false){
 if(!failure||!Number.isFinite(failure.observedAt)||failure.observedAt>now+5000)return '缺少近期采集状态，请检查采集服务及网络';
 const recent=now-failure.observedAt<=DATA_POLICY.collectorTtlMs;
 if(!recent&&!(allowCooling&&failure.retryAt&&failure.retryAt>now))return '缺少近期采集状态，请检查采集服务及网络';
 const reason=failure.status===451?'Binance HTTP 451 地区或资格限制':failure.status?'上游 HTTP '+failure.status:'采集请求失败';
 const retry=failure.retryAt&&failure.retryAt>now?'；采集器计划重试 '+new Date(failure.retryAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false})+'（北京）':'';
 return (recent?'采集器在线；':'最后上报；')+reason+retry;
}

export class StaleBinanceSnapshot extends Error {
 readonly activeListings = new Map<string,number>();

 constructor(message: string, data: any, now: number) {
  super(message);
  // Validate the last accepted payload on its original clock. Only carry
  // directory identity forward. Prices and rates expire independently.
  if (!(data.collectedAt > 0 && data.collectedAt < now && data.metaAt > 0 && data.metaAt <= data.collectedAt)
   || !validateBinanceSnapshot(data,data.collectedAt)) return;
  for (const spec of data.info.symbols) {
   if (spec.status === 'TRADING') this.activeListings.set(spec.symbol,data.metaAt);
  }
 }
}

export function withLastBinanceListing(market: Market, failure: unknown): Market {
 if (market.venue !== 'Binance' || market.status !== 'unavailable' || !(failure instanceof StaleBinanceSnapshot)) return market;
 const verifiedAt = failure.activeListings.get(market.symbol);
 return verifiedAt ? {...market,lastVerifiedListingAt:verifiedAt} : market;
}

export async function loadBinanceSnapshot():Promise<any>{
 const binding=getMarketBinding(),local=process.env.NODE_ENV==='development';
 const r=binding&&!local?await binding.get(binding.idFromName('binance-public-snapshot-v1')).fetch('https://internal/binance'):await fetch(local?'http://127.0.0.1:5173/__local/binance-snapshot':'https://ashare.date/api/binance/snapshot',{signal:AbortSignal.timeout(8000)});
 if(!r.ok)throw Error('Binance公共采集 HTTP '+r.status);
 const data=await r.json() as any;
 noteMarketStorage('Binance',data.storage);
 const now=Date.now(),age=Number.isFinite(data?.collectedAt)?now-data.collectedAt:null;
 if(age===null||age>DATA_POLICY.collectorTtlMs){
  const last = age===null?'缺少上传时间':'上次成功上传 '+new Date(data.collectedAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false})+'（北京）';
  throw new StaleBinanceSnapshot('Binance 行情暂停更新 · '+last+'；'+collectorFailureReason(data?.collectorFailure,now,true)+'；旧盘口已停用', data??{}, now);
 }
 if(!validateBinanceSnapshot(data,now))throw Error('Binance采集校验失败：目录身份、元数据时效或响应结构异常；旧盘口已停用');
 return data;
}

export async function loadBinanceSpotFx(){
 const fx=(await loadBinanceSnapshot()).spotFx;
 const now=Date.now();
 if(!fx||!Number.isFinite(fx.bid)||!Number.isFinite(fx.ask)||fx.bid<=0||fx.ask<fx.bid||
    !Number.isFinite(fx.sourceTime)||fx.sourceTime>now+5000||now-fx.sourceTime>DATA_POLICY.fxTtlMs)throw Error('Binance USDC/USDT 双边汇率缺失或过期');
 return fx;
}
