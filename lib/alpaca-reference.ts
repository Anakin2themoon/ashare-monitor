import type { AQuote, Health } from './market-types';
import { usSession } from './equity-reference.ts';
import { latestCashQuote } from './us-cash-reference.ts';

export type AlpacaConfig={key?:string;secret?:string;dayFeed?:string;nightFeed?:string};
const dayFeeds=['sip','delayed_sip','iex'],nightFeeds=['boats','overnight'];
export function alpacaSnapshotQuotes(payload:unknown,symbols:string[],feed:string,now=Date.now()):Record<string,AQuote>{
 if(!payload||typeof payload!=='object'||![...dayFeeds,...nightFeeds].includes(feed))return {};
 const rows=payload as Record<string,any>,result:Record<string,AQuote>={};
 for(const symbol of symbols){
  const trade=rows[symbol]?.latestTrade;
  // A response-generation time is never a substitute for the actual trade time.
  if(!trade||typeof trade.t!=='string'||!/(Z|[+-]\d{2}:\d{2})$/.test(trade.t))continue;
  const price=Number(trade.p),ts=Date.parse(trade.t);
  if(!Number.isFinite(price)||price<=0||!Number.isFinite(ts)||ts>now+60000)continue;
  const session=usSession(ts);
  if(nightFeeds.includes(feed)&&!session.startsWith('美股夜盘'))continue;
  if(dayFeeds.includes(feed)&&!['美股盘前','美股常规时段','美股盘后'].some(s=>session.startsWith(s)))continue;
  const delayed=feed==='delayed_sip'||feed==='overnight';
  result[symbol]={price,bid:null,ask:null,sourceTime:ts,receivedAt:now,currency:'USD',session,priceKind:'trade',delayed,source:`Alpaca ${feed.toUpperCase()} · ${delayed?'延迟成交参考':'成交参考'} · 非执行盘口`};
 }
 return result;
}

export async function loadAlpacaReference(config:AlpacaConfig,symbols:string[],fetcher:typeof fetch=fetch):Promise<{aquotes:Record<string,AQuote>;health:Health[]}>{
 const day=config.dayFeed??'sip',night=config.nightFeed??'boats';
 if(!dayFeeds.includes(day)||!nightFeeds.includes(night))throw new Error('Alpaca feed配置无效');
 if(!symbols.length||symbols.some(s=>!/^([A-Z]{1,5})$/.test(s)))throw new Error('证券代码无效');
 if(!config.key||!config.secret)throw new Error('Alpaca未配置授权；需要服务端API Key、Secret及SIP/BOATS行情权限');
 const sources=await Promise.all([{feed:day,source:'Alpaca日间正股'},{feed:night,source:'Alpaca夜盘正股'}].map(async({feed,source})=>{
  const start=Date.now();let quotes:Record<string,AQuote>={};
  try{
   const url=new URL('https://data.alpaca.markets/v2/stocks/snapshots');url.searchParams.set('symbols',symbols.join(','));url.searchParams.set('feed',feed);
   const response=await fetcher(url,{headers:{'APCA-API-KEY-ID':config.key!,'APCA-API-SECRET-KEY':config.secret!,Accept:'application/json'},signal:AbortSignal.timeout(8000)});
   if(!response.ok)throw new Error(`HTTP ${response.status}${response.status===401?' · 授权无效':response.status===403?' · 行情权限不足':response.status===429?' · 已限流':''}`);
   quotes=alpacaSnapshotQuotes(await response.json(),symbols,feed);
   const count=Object.keys(quotes).length;
   return {quotes,health:{source,ok:count===symbols.length,elapsedMs:Date.now()-start,at:Date.now(),detail:`${feed} · ${count}/${symbols.length}带时间戳成交参考；${feed==='overnight'?'该夜盘计划成交延迟15分钟，不能作实时套利基准':feed==='iex'?'单一IEX场所，不能代表全市场或保证全时段':'时效以各标的源时间为准'}`} as Health};
  }catch(e){return {quotes,health:{source,ok:false,elapsedMs:Date.now()-start,at:Date.now(),detail:`${feed} · ${e instanceof Error?e.message:'请求失败'}`} as Health};}
 }));
 const aquotes:Record<string,AQuote>={};
 for(const symbol of symbols){const q=latestCashQuote(sources.map(s=>s.quotes[symbol]));if(q)aquotes[symbol]=q;}
 return {aquotes,health:sources.map(s=>s.health)};
}
