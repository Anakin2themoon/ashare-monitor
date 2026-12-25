import type {Market} from './market-types.ts';
import {lighterTime} from './extra-venues.ts';
const HOUR=3_600_000,DAY=24*HOUR;
const amount=(v:any)=>v!==null&&v!==undefined&&v!==''&&typeof v!=='boolean'&&Number.isFinite(Number(v))&&Number(v)>=0?Number(v):null;
export function marketActivity(m:Market,venues:any,binance:any):Market['activity']{
 let value:any,at:any,window:'rolling24h'|'venue-day'='rolling24h',source='';
 if(m.venue==='Binance'){const r=binance?.tickers24h?.find((r:any)=>r.symbol===m.symbol);value=r?.quoteVolume;at=binance?.collectedAt;source='Binance ticker/24hr quoteVolume';
  // closeTime is the last trade, which can be hours old in a quiet contract. The volume
  // itself covers the 24 hours before the request.
  if(!r||!(r.closeTime<=at+5000)||!(Math.abs(at-r.openTime-DAY)<=2*HOUR))return undefined;}
 if(m.venue==='Bitget'){const r=venues?.bitget?.tickers?.find((r:any)=>r.symbol===m.symbol);value=r?.quoteVolume;at=r?.ts;source='Bitget mix/market/tickers quoteVolume';}
 if(m.venue==='Gate'){const r=venues?.gate?.tickers?.[m.symbol];value=r?.volume_24h_quote;at=r?.at;source='Gate futures.tickers volume_24h_quote';}
 if(m.venue==='trade.xyz'){value=venues?.xyz?.contexts?.[m.symbol]?.dayNtlVlm;at=venues?.xyz?.observedAt;window='venue-day';source='Hyperliquid metaAndAssetCtxs dayNtlVlm';}
 if(m.venue==='Lighter'){const id=m.symbol.split(' / ')[1],r=venues?.lighter?.quotes?.[id];value=r?.stats?.daily_quote_token_volume;at=lighterTime(r?.volumeTime);window='venue-day';source='Lighter market_stats daily_quote_token_volume';}
 const notional=amount(value),observedAt=Number(at);return notional!==null&&Number.isFinite(observedAt)&&observedAt>0?{notional,quote:m.quote,observedAt,window,source}:undefined;
}
