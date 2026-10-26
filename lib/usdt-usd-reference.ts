import {DATA_POLICY} from '../scripts/data-policy.mjs';
import type {Snapshot,Settings,UsdFx} from './market-types';
// Ticker REST responses expose observation time; do not invent a book source timestamp.
export function validUsdFx(q:UsdFx|null|undefined,now=Date.now()):q is UsdFx {
 return !!q&&['Kraken','Coinbase'].includes(q.source)&&[q.bid,q.ask,q.observedAt].every(n=>Number.isFinite(n)&&n>0)&&q.bid<=q.ask&&q.observedAt<=now+5000&&now-q.observedAt<=DATA_POLICY.fxTtlMs&&(q.tradeTime===null||Number.isFinite(q.tradeTime)&&q.tradeTime>0&&q.tradeTime<=now+5000);
}
export function collectedUsdFx(payload:any,now=Date.now()):UsdFx|null {
 const f=payload?.hkdFx;
 if(!Number.isFinite(payload?.collectedAt)||payload.collectedAt>now+5000||now-payload.collectedAt>DATA_POLICY.collectorTtlMs||!f)return null;
 const q:UsdFx={bid:f.usdPerUsdtBid,ask:f.usdPerUsdtAsk,observedAt:f.usdtObservedAt,tradeTime:f.usdtTradeTime,source:f.usdtSource};
 return validUsdFx(q,now)?q:null;
}
export function usdReferenceRate(snapshot:Snapshot|null,s:Settings,now=Date.now()):number|null {
 if(s.usdFxMode==='manual')return Number.isFinite(s.usdPerUsdt)&&s.usdPerUsdt>0?s.usdPerUsdt:null;
 return validUsdFx(snapshot?.usdFx,now)?(snapshot!.usdFx!.bid+snapshot!.usdFx!.ask)/2:null;
}
export function usdtUsdQuote(data:any,source:'Kraken'|'Coinbase',now=Date.now()){
 const row=source==='Kraken'?data.error?.length?null:data.result?.USDTZUSD:data;
 const bid=Number(source==='Kraken'?row?.b?.[0]:row?.bid),ask=Number(source==='Kraken'?row?.a?.[0]:row?.ask);
 if(!Number.isFinite(bid)||!Number.isFinite(ask)||bid<=0||ask<bid)return null;
 const tradeTime=source==='Kraken'?null:Date.parse(row?.time);if(tradeTime!==null&&(!Number.isFinite(tradeTime)||tradeTime>now+60000))return null;
 return {bid,ask,source,tradeTime,observedAt:now};
}
export async function fetchUsdtUsd(fetcher:typeof fetch=fetch){
 for(const [source,url] of [['Kraken','https://api.kraken.com/0/public/Ticker?pair=USDTUSD'],['Coinbase','https://api.exchange.coinbase.com/products/USDT-USD/ticker']] as const){
  try{const r=await fetcher(url,{signal:AbortSignal.timeout(5000)});if(!r.ok)continue;const q=usdtUsdQuote(await r.json(),source);if(q)return q;}catch{}
 }
 throw Error('USD/USDT public bid/ask sources unavailable');
}
