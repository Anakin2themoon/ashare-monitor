import {US_SECURITIES} from './registry.ts';
import {longbridgeQuotes} from './longbridge-reference.ts';
import {validateBinanceSnapshot} from './binance-snapshot.ts';
import type {PaperFrame} from './paper-strategy.ts';
// Expanding the read-only watchlist must not silently expand the active simulation.
const PAPER_IDS=new Set(['AAPL','NVDA','TSLA','MSFT','AMZN','META','GOOGL','AMD','INTC','PLTR','COIN','HOOD','MSTR','CRCL','MU','ORCL','AVGO','NFLX','BABA','TSM']);
export function paperFrame(binance:any,cash:any,now=Date.now()):PaperFrame{
 const number=(v:unknown)=>v!==null&&v!==undefined&&v!==''&&Number.isFinite(Number(v))?Number(v):0;
 const valid=validateBinanceSnapshot(binance,now),quotes=longbridgeQuotes(cash?.rows,US_SECURITIES.map(a=>a.id),now);
 const sessions=binance?.schedule?.marketSchedules?.EQUITY?.sessions;
 return {now,binanceAt:valid?number(binance.collectedAt):0,cashCollectedAt:number(cash?.collectedAt),scheduleAt:number(binance?.scheduleAt),
  fx:binance?.usdIndex?.symbol==='USDTUSD'?{usdPerU:number(binance.usdIndex.index),at:number(binance.usdIndex.time)}:null,
  sessions:Array.isArray(sessions)?sessions.filter(s=>Number.isFinite(s.startTime)&&Number.isFinite(s.endTime)&&s.endTime>s.startTime&&typeof s.type==='string').slice(0,200):[],
  historyAt:number(binance?.historyAt),funding:Array.isArray(binance?.fundingHistory)?binance.fundingHistory.slice(0,1000).filter((h:any)=>h&&typeof h.symbol==='string'&&h.fundingRate!==null&&h.fundingRate!==undefined&&h.fundingRate!==''&&Number.isFinite(Number(h.fundingRate))&&Number(h.fundingTime)>0&&Number(h.markPrice)>0).map((h:any)=>({symbol:h.symbol,fundingTime:number(h.fundingTime),fundingRate:Number(h.fundingRate),markPrice:number(h.markPrice)})):[],
  error:valid?undefined:'Binance公共采集无效/缺失',
  quotes:US_SECURITIES.filter(a=>PAPER_IDS.has(a.id)).map(a=>{
   const spec=binance?.info?.symbols?.find((s:any)=>s.symbol===a.id+'USDT'),book=binance?.book?.find((s:any)=>s.symbol===a.id+'USDT'),p=binance?.premium?.find((s:any)=>s.symbol===a.id+'USDT'),q=quotes[a.id];
   const filter=(key:string)=>spec?.filters?.find((f:any)=>f.filterType===key);
   return {asset:a.id,symbol:a.id+'USDT',us:valid&&spec?.baseAsset===a.id&&spec?.quoteAsset==='USDT'&&spec?.underlyingType==='EQUITY'&&spec?.contractType==='TRADIFI_PERPETUAL',status:spec?.status??'UNKNOWN',bid:number(book?.bidPrice),ask:number(book?.askPrice),bidQty:number(book?.bidQty),askQty:number(book?.askQty),bookAt:number(book?.time),cash:number(q?.price),cashAt:number(q?.sourceTime),cashSession:q?.session??'',delayed:!!q?.delayed,tick:number(filter('PRICE_FILTER')?.tickSize),step:number(filter('LOT_SIZE')?.stepSize),minQty:number(filter('LOT_SIZE')?.minQty),maxQty:number(filter('MARKET_LOT_SIZE')?.maxQty),minNotional:number(filter('MIN_NOTIONAL')?.notional),rulesAt:number(binance?.metaAt),mark:number(p?.markPrice),markAt:number(p?.time),fundingNext:number(p?.nextFundingTime)};
  })};
}
