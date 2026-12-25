import {xyzOrderLimits} from '../scripts/xyz-limits.mjs';
import {enrichFundingResearch} from './funding-research-feed.ts';
import {marketActivity} from './market-activity.ts';
import { US_SECURITIES, SOURCES } from './registry';
import type { AQuote, Health, Market, Snapshot } from './market-types';
import { easternTimestamp } from './equity-reference';
import { chartCashQuote, latestCashQuote } from './us-cash-reference';
import { positive, numberOrNull, timestamp, levels, shell, safeBook, loadUsdcReference, bitgetMarket } from './market-feed';
import { getCashSettings,marketStorageHealth } from './market-binding';
import { loadAlpacaReference } from './alpaca-reference';
import { loadLongbridgeReference } from './longbridge-reference';
import { loadBinanceSnapshot, withLastBinanceListing } from './binance-snapshot';
import {loadExtraVenues} from './extra-venues';
import {venueSymbol} from '../scripts/us-universe.mjs';
import {DATA_POLICY} from '../scripts/data-policy.mjs';
import {xyzTradingFee} from '../scripts/trading-fees.mjs';
type Json=Record<string,any>;
type Segment='all'|'reference'|'cex'|'dex';
const snapshots=new Map<string,Snapshot>(),pending=new Map<string,Promise<Snapshot>>();
const segmentSources:Record<Segment,string[]>={all:[],reference:['美股正股公开参考','美股盘前盘后公开分时','美股全时段授权行情','USDC/USDT'],cex:['Binance','Bitget'],dex:['trade.xyz']};
const lastCash:Record<string,AQuote>={};
const chartCache:Record<string,{at:number;quote:AQuote|null}>={};
const US_BINANCE='https://www.binance.com/en/support/faq/detail/fe7dcdf24f1943d98b368f5f9f744398';
async function mapBounded<T>(items:T[],fn:(x:T)=>Promise<void>){
 let index=0;const started=Date.now();
 await Promise.all(Array.from({length:4},async()=>{while(index<items.length&&Date.now()-started<12000){const i=index++;await fn(items[i]);}}));
}
async function buildUsSnapshot(segment:Segment):Promise<Snapshot>{
 const cash=getCashSettings(),useAlpaca=cash.provider==='alpaca',useLongbridge=cash.provider==='longbridge',authorized=useAlpaca||useLongbridge;
 if(cash.provider&&!['legacy','alpaca','longbridge'].includes(cash.provider))throw new Error('未支持的美股正股数据源配置');
 const markets:Market[]=[],health:Health[]=[];let aquotes:Record<string,AQuote>={},fx:Snapshot['fx']=null,usdFx:Snapshot['usdFx']=null;
 async function run(source:string,fn:()=>Promise<void>){if(segment!=='all'&&!segmentSources[segment].includes(source)||authorized&&['美股正股公开参考','美股盘前盘后公开分时'].includes(source)||!authorized&&source==='美股全时段授权行情')return;const start=Date.now();try{await fn();health.push({source,ok:true,elapsedMs:Date.now()-start,detail:'本轮请求完成',at:Date.now()});}catch(e){health.push({source,ok:false,elapsedMs:Date.now()-start,detail:e instanceof Error?e.message:'数据不可用',at:Date.now()});}}
 const jobs:Promise<void>[]=[];
 jobs.push(run('美股正股公开参考',async()=>{
  const r=await fetch('https://qt.gtimg.cn/q='+US_SECURITIES.map(a=>'us'+a.id).join(','),{signal:AbortSignal.timeout(8000)});if(!r.ok)throw new Error(`HTTP ${r.status}`);
  const body=await r.text();for(const line of body.split(';')){const m=line.match(/v_us([A-Z]+)="([\s\S]*?)"/);if(!m||!US_SECURITIES.some(a=>a.id===m[1]))continue;const f=m[2].split('~'),ts=easternTimestamp(f[30]??'');if(!positive(f[3])||!ts||ts>Date.now()+60000||f[35]!=='USD')continue;
   // Bid/ask fields can belong to another US session than Last. Do not claim a synchronized cash book.
   aquotes[m[1]]={price:Number(f[3]),bid:null,ask:null,sourceTime:ts,receivedAt:Date.now(),source:'腾讯美股常规盘公开快照 · 美国东部源时间 · 非执行行情',currency:'USD',session:'美股常规时段',priceKind:'trade'};
  }if(!Object.keys(aquotes).length)throw new Error('美股正股参考为空或格式变化');
 }));
 jobs.push(run('美股盘前盘后公开分时',async()=>{
  let failures=0,completed=0,lastError='';
  await mapBounded(US_SECURITIES,async a=>{
   try{
    if(!chartCache[a.id]||Date.now()-chartCache[a.id].at>=60000){
     const url=process.env.NODE_ENV==='development'?`http://127.0.0.1:5173/__local/us-chart?symbol=${a.id}`:`https://query1.finance.yahoo.com/v8/finance/chart/${a.id}?interval=1m&range=1d&includePrePost=true`;
     const r=await fetch(url,{signal:AbortSignal.timeout(6000)});
     if(!r.ok)throw new Error(`HTTP ${r.status}`);
     const quote=chartCashQuote(await r.json(),a.id);if(!quote)throw new Error('无有效带时间戳分时数据');
     chartCache[a.id]={at:Date.now(),quote};
    }
    completed++;
   }catch(e){failures++;lastError=e instanceof Error?e.message:'请求异常';}
  });
  if(failures||completed<US_SECURITIES.length)throw new Error(`${completed}/${US_SECURITIES.length}分时可用，失败/未完成已标记；${lastError}；一分钟参考，不保证实时`);
 }));
 jobs.push(run('美股全时段授权行情',async()=>{const symbols=US_SECURITIES.map(a=>a.id);const ref=useLongbridge?await loadLongbridgeReference(symbols):{...await loadAlpacaReference(cash,symbols),usdFx:null};aquotes=ref.aquotes;usdFx=ref.usdFx;health.push(...ref.health);if(ref.health.some(h=>!h.ok))throw new Error('正股行情或汇率部分缺失、采集离线，详见来源状态');}));
 jobs.push(run('USDC/USDT',async()=>{fx=await loadUsdcReference();}));
 jobs.push(run('trade.xyz',async()=>{
  const data=(await loadExtraVenues()).xyz;if(!data||Date.now()-data.observedAt>DATA_POLICY.fundingTtlMs)throw Error('trade.xyz资金费上下文过期/未就绪');let ready=0;
  for(const a of US_SECURITIES){const symbol=venueSymbol(a.id,'trade.xyz');if(!symbol)continue;let m=shell(a.id,'trade.xyz',symbol,'USDC',SOURCES.xyz);const c=data.contexts[symbol],s=data.specs.find((s:Json)=>s.name===symbol),b=data.quotes[symbol];if(!c||!s){markets.push({...m,status:'unavailable',error:'已登记，当前目录缺失'});continue;}
   const fee=xyzTradingFee(s);
   m={...m,fee:fee?.taker??null,makerFee:fee?.maker??null,feeNote:fee?.note,feeEvidence:fee?.evidence,feeObservedAt:data.observedAt,status:s.isDelisted?'delisted':'trading',fundingObservedAt:timestamp(data.observedAt),fundingNext:(Math.floor(data.observedAt/3600000)+1)*3600000,fundingKind:'predicted',funding:numberOrNull(c.funding),fundingHours:1,fundingBase:'index',mark:positive(c.markPx),index:positive(c.oraclePx),quantityStep:10**-Number(s.szDecimals),...xyzOrderLimits(s,Number(c.markPx)),minNotional:10,bids:levels(b?.levels?.[0],1,true),asks:levels(b?.levels?.[1]),sourceTime:timestamp(b?.time),receivedAt:Date.now()};
   if(m.bids.length&&m.asks.length)ready++;markets.push(safeBook(m));
  }if(!ready||data.error)throw Error(data.error??'trade.xyz WS盘口尚未就绪');
 }));
 jobs.push(run('Bitget',async()=>{
  const data=(await loadExtraVenues()).bitget;
  if(!data.observedAt||Date.now()-data.observedAt>DATA_POLICY.collectorTtlMs)throw Error('Bitget盘口采集过期');
  for(const asset of US_SECURITIES){
   const symbol=venueSymbol(asset.id,'Bitget');
   const market=symbol&&bitgetMarket(asset.id,symbol,data);
   if(market)markets.push(market);
  }
 }));
 jobs.push(run('Binance',async()=>{
  const assets=US_SECURITIES.filter(a=>venueSymbol(a.id,'Binance'));
  const data=await loadBinanceSnapshot().catch(error=>{
   for(const a of assets){
    const market=shell(a.id,'Binance',venueSymbol(a.id,'Binance'),'USDT',US_BINANCE);
    markets.push(withLastBinanceListing({...market,error:error instanceof Error?error.message:'Binance 行情不可用'},error));
   }
   throw error;
  });
  const {info,book,premium,funding}=data;
  for(const a of assets){let m=shell(a.id,'Binance',venueSymbol(a.id,'Binance'),'USDT',US_BINANCE);const c=info.symbols?.find((x:Json)=>x.symbol===m.symbol),b=book.find((x:Json)=>x.symbol===m.symbol),p=premium.find((x:Json)=>x.symbol===m.symbol),f=funding.find((x:Json)=>x.symbol===m.symbol);if(!c){markets.push({...m,status:'unlisted',error:'官方目录无此合约'});continue;}if(!b){const listed=c.status==='TRADING'&&c.underlyingType==='EQUITY';markets.push({...m,status:listed?'unavailable':'restricted',error:listed?'已上市，但本轮缺少盘口':'官方目录当前不可交易'});continue;}
   m={...m,status:c.status==='TRADING'&&c.underlyingType==='EQUITY'?'trading':'restricted',bids:levels([[b.bidPrice,b.bidQty]],1,true),asks:levels([[b.askPrice,b.askQty]]),sourceTime:timestamp(b.time),receivedAt:Date.now(),mark:positive(p?.markPrice),index:positive(p?.indexPrice),fundingObservedAt:timestamp(p?.time),fundingNext:timestamp(p?.nextFundingTime),fundingKind:'predicted',funding:numberOrNull(p?.lastFundingRate),fundingHours:positive(f?.fundingIntervalHours),priceTick:positive(c.filters?.find((x:Json)=>x.filterType==='PRICE_FILTER')?.tickSize),quantityStep:positive(c.filters?.find((x:Json)=>x.filterType==='LOT_SIZE')?.stepSize),minShares:positive(c.filters?.find((x:Json)=>x.filterType==='LOT_SIZE')?.minQty),minNotional:positive(c.filters?.find((x:Json)=>x.filterType==='MIN_NOTIONAL')?.notional),maxShares:positive(c.filters?.find((x:Json)=>x.filterType==='MARKET_LOT_SIZE')?.maxQty),limitMaxShares:positive(c.filters?.find((x:Json)=>x.filterType==='LOT_SIZE')?.maxQty),error:'仅最优一档可见深度；超出该档的规模按深度不足处理'};markets.push(safeBook(m));
  }
  health.push({source:'Binance公共采集链路',ok:true,elapsedMs:0,at:Date.now(),detail:'本机现有网络 → 官方fapi公共行情 → Cloudflare；一档盘口保留源时间，90秒未上传停止使用'});
 }));
 await Promise.all(jobs);
 if(segment==='all'||segment==='reference')for(const a of US_SECURITIES){
  const key=cash.provider+':'+a.id;
  const selected=latestCashQuote([aquotes[a.id],authorized?undefined:chartCache[a.id]?.quote,lastCash[key]]);
  if(selected){aquotes[a.id]=selected;lastCash[key]=selected;}
 }
 if(!authorized&&(segment==='all'||segment==='reference'))health.push({source:'美股夜盘独立行情',ok:false,elapsedMs:0,detail:'尚未配置夜盘行情源；夜盘沿用最近有效正股参考，保留原时间，不视为实时夜盘报价',at:Date.now()});
 for(const a of US_SECURITIES)for(const venue of ['Binance','trade.xyz'] as const){
  const symbol=venueSymbol(a.id,venue);
  if(!symbol||segment!=='all'&&!segmentSources[segment].includes(venue)||markets.some(m=>m.asset===a.id&&m.venue===venue))continue;
  const isXyz=venue==='trade.xyz';
  markets.push({...shell(a.id,venue,symbol,isXyz?'USDC':'USDT',isXyz?SOURCES.xyz:US_BINANCE),error:health.find(h=>h.source===venue)?.detail??'未获取到有效市场数据'});
 }
 if(markets.length){const [venues,binance]=await Promise.all([loadExtraVenues().catch(()=>null),loadBinanceSnapshot().catch(()=>null)]);for(const m of markets){m.activity=marketActivity(m,venues,binance);enrichFundingResearch(m,venues,binance);}}
 return {at:Date.now(),assets:US_SECURITIES,aquotes,markets:markets.filter(m=>venueSymbol(m.asset,m.venue)),health:[...health,...marketStorageHealth()],fx,usdFx,mode:'live',pollingSeconds:DATA_POLICY.browserMs/1000,region:'US'};
}
export async function getUsSnapshot(segment:Segment='all'):Promise<Snapshot>{const cash=getCashSettings(),key=[cash.provider??'legacy',cash.dayFeed??'sip',cash.nightFeed??'boats',segment].join(':');const cached=snapshots.get(key);if(cached&&Date.now()-cached.at<DATA_POLICY.snapshotMs)return cached;const running=pending.get(key);if(running)return running;const task=buildUsSnapshot(segment).then(s=>{snapshots.set(key,s);return s;}).finally(()=>pending.delete(key));pending.set(key,task);return task;}

