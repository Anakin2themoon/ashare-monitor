import {DATA_POLICY} from '../scripts/data-policy.mjs';
import type {Security,AQuote,Health,UsdFx} from './market-types';
import {collectedUsdFx} from './usdt-usd-reference.ts';
import {usSession} from './equity-reference.ts';
import {latestCashQuote} from './us-cash-reference.ts';
import {getMarketBinding,noteMarketStorage} from './market-binding.ts';
import {US_IDS,canonicalUsTicker} from '../scripts/us-universe.mjs';
export function longbridgeQuotes(payload:unknown,symbols:string[],now=Date.now()):Record<string,AQuote>{
 const result:Record<string,AQuote>={};
 if(!Array.isArray(payload)||payload.length>Math.max(100,US_IDS.length+1))return result;
 for(const row of payload){
  const raw=typeof row?.symbol==='string'?row.symbol:'';
  const symbol=canonicalUsTicker(raw.replace(/\.US$/,''));
  if(!raw.endsWith('.US')||!symbols.includes(symbol))continue;
  const candidates:AQuote[]=[];
  for(const [data,expected] of [[row,'美股常规时段'],[row.pre_market_quote,'美股盘前'],[row.post_market_quote,'美股盘后'],[row.overnight_quote,'美股夜盘']] as const){
   if(!data||typeof data.timestamp!=='string'||!/(Z|[+-]\d{2}:\d{2})$/.test(data.timestamp))continue;
   const ts=Date.parse(data.timestamp),price=Number(data.last_done);
   if(!Number.isFinite(ts)||ts<=0||ts>now+60000||!Number.isFinite(price)||price<=0)continue;
   const session=usSession(ts);
   if(expected==='美股常规时段'&&!session.startsWith(expected)&&!usSession(ts-1).startsWith(expected))continue;
   // Closing auction prints can be stamped at exactly 16:00; retain them as regular closes.
   if(expected!=='美股常规时段'&&!session.startsWith(expected))continue;
   candidates.push({price,bid:null,ask:null,sourceTime:ts,receivedAt:now,currency:'USD',session:expected,priceKind:'trade',delayed:false,source:'长桥证券 · '+expected.replace('美股','')+'成交参考 · 非执行盘口'});
  }
  const chosen=latestCashQuote(candidates,now);if(chosen)result[symbol]=chosen;
 }
 return result;
}
export async function loadLongbridgeReference(symbols:string[],fetcher:typeof fetch=fetch):Promise<{aquotes:Record<string,AQuote>;health:Health[];usdFx:UsdFx|null}>{
 const start=Date.now(),binding=getMarketBinding();
 const local=process.env.NODE_ENV==='development';
 const response=binding&&!local?await binding.get(binding.idFromName('longbridge-cash-v1')).fetch('https://internal/cash'):await fetcher(local?'http://127.0.0.1:5173/__local/longbridge-reference':'https://ashare.date/api/longbridge/reference',{signal:AbortSignal.timeout(8000)});
 if(!response.ok)throw new Error(`长桥采集服务 HTTP ${response.status}`);
 const data=await response.json() as {rows:unknown;collectedAt:number;storage?:unknown};noteMarketStorage('长桥',data.storage);
 const aquotes=longbridgeQuotes(data.rows,symbols),count=Object.keys(aquotes).length;
 const active=Number.isFinite(data.collectedAt)&&data.collectedAt<=Date.now()+60000&&Date.now()-data.collectedAt<DATA_POLICY.collectorTtlMs;
 const usdFx=collectedUsdFx(data);
 return {aquotes,usdFx,health:[{source:'长桥全时段正股',ok:active&&count===symbols.length,elapsedMs:Date.now()-start,at:Date.now(),detail:`${count}/${symbols.length}正股参考；${active?'本机授权采集在线':'采集离线或超过90秒未更新'}；各标的时效以成交源时间为准；盘口未用于执行价差`},{source:'USD/USDT市场估值',ok:!!usdFx,elapsedMs:0,at:Date.now(),detail:usdFx?`${usdFx.source} USDT/USD双边报价；1 USDT = ${(usdFx.bid+usdFx.ask)/2} USD；共享已有采集，不增加上游请求`:'汇率缺失、过期或采集离线；自动模式暂停美股偏离，不回退到1美元'}]};
}

export function mainlandQuotes(payload:{collectedAt:number;cnRows?:unknown},assets:Security[],now=Date.now()){
 const quotes:Record<string,AQuote>={};
 if(!Number.isFinite(payload.collectedAt)||payload.collectedAt>now+5000||
    now-payload.collectedAt>DATA_POLICY.collectorTtlMs||!Array.isArray(payload.cnRows))return quotes;
 for(const row of payload.cnRows){
  const asset=assets.find(a=>a.code===row?.symbol&&/\.(SH|SZ)$/.test(a.code));
  if(!asset||typeof row.timestamp!=='string'||!/(Z|[+-]\d{2}:\d{2})$/.test(row.timestamp))continue;
  const sourceTime=Date.parse(row.timestamp),price=Number(row.last_done);
  if(!(sourceTime>0&&sourceTime<=payload.collectedAt+5000&&price>0&&Number.isFinite(price)))continue;
  quotes[asset.id]={price,sourceTime,receivedAt:payload.collectedAt,bid:null,ask:null,currency:'CNY',priceKind:'trade',source:'长桥证券 · A股成交参考 · 非执行盘口'};
 }
 return quotes;
}
