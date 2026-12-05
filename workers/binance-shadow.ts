import {BINANCE_SYMBOLS} from '../scripts/binance-symbols.mjs';
import {DATA_POLICY} from '../scripts/data-policy.mjs';
import type {MarketRequestGovernor} from '../scripts/market-request-governor.mjs';

export const binanceShadowId='binance-collection-shadow-v1';
const sampleSymbols=['CXMTUSDT','UNITREEUSDT','ZHONGJIUSDT','NVDAUSDT'];
const endpoints=['/fapi/v1/exchangeInfo','/fapi/v1/ticker/bookTicker','/fapi/v1/premiumIndex'] as const;
type Upstream={path:string; status:number; freshResponse:boolean};
type Run={
 scheduledAt:number; observedAt:number; endpoints:Upstream[];
 counts?:{contracts:number; books:number; funding:number};
 times?:{book:number; funding:number}; error?:string;
};
export type ShadowReport={status:'running'|'passed'|'failed'; runs:Run[]};
type FeedRow={symbol:string;time:number;bidPrice?:string;askPrice?:string;lastFundingRate?:string};

export async function runBinanceShadow(governor:MarketRequestGovernor, scheduledAt:number, previous?:ShadowReport):Promise<ShadowReport>{
 const runs=previous?.runs??[];
 const last=runs.at(-1);
 if(previous && (previous.status!=='running'||(last && scheduledAt<=last.scheduledAt)))return previous;
 const run:Run={scheduledAt,observedAt:Date.now(),endpoints:[]};
 try{
  const rows=[];
  for(const path of endpoints){
   const response=await governor.request('binance',path);
   const freshResponse=response.headers['X-Market-Cache']==='MISS';
   run.endpoints.push({path,status:response.status,freshResponse});
   if(response.status!==200||!freshResponse)throw Error('Upstream response failed or was cached');
   rows.push(JSON.parse(response.body));
  }
  const listed=new Set<string>(rows[0].symbols.filter((s:{symbol:string;contractType:string;status:string;quoteAsset:string})=>BINANCE_SYMBOLS.includes(s.symbol)&&s.contractType==='TRADIFI_PERPETUAL'&&s.status==='TRADING'&&s.quoteAsset==='USDT').map((s:{symbol:string})=>s.symbol));
  if(!sampleSymbols.every(s=>listed.has(s)))throw Error('Representative contracts missing from directory');
  const matching=(data:FeedRow[])=>data.filter(r=>listed.has(r.symbol));
  const books=matching(rows[1]),funding=matching(rows[2]);
  run.counts={contracts:listed.size,books:books.length,funding:funding.length};
  const now=Date.now();
  const latest=(data:FeedRow[],valid:(r:FeedRow)=>boolean)=>{
   const times=sampleSymbols.map(symbol=>data.find(r=>r.symbol===symbol&&valid(r))?.time??0);
   if(times.some(t=>!Number.isFinite(t)||t>now+5000||now-t>DATA_POLICY.fundingTtlMs))throw Error('Missing or stale representative data');
   return Math.max(...times);
  };
  run.times={
   book:latest(books,r=>Number(r.bidPrice)>0&&Number(r.askPrice)>=Number(r.bidPrice)),
   funding:latest(funding,r=>!!r.lastFundingRate&&Number.isFinite(Number(r.lastFundingRate))),
  };
  if(last && (scheduledAt-last.scheduledAt!==60000 || !last.times || run.times.book<=last.times.book || run.times.funding<=last.times.funding))throw Error('Schedule or upstream timestamps did not advance');
 }catch(error){
  run.error=error instanceof Error?error.message:'Probe failed';
 }
 const report=[...runs,run];
 return {status:run.error?'failed':report.length===3?'passed':'running',runs:report};
}
