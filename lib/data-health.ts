import {DATA_POLICY,SOURCE_POLICIES} from '../scripts/data-policy.mjs';
import {collectorFailureReason} from './binance-snapshot';
const age=(v:unknown,now:number)=>typeof v==='number'&&Number.isFinite(v)&&v>0&&v<=now+5000?Math.max(0,Math.floor((now-v)/1000)):null;
// Persist counts and source clocks alongside the full books.
export function binanceHealthInput(data:any) {
 return {collectedAt:data.collectedAt, diagnostics:data.diagnostics, bookCount:data.book?.length??0};
}
export function venueHealthInput(data:any) {
 const quoteCount=(venue:any)=>Object.keys(venue?.quotes??{}).length;
 return {
  collectedAt:data.collectedAt, collectionStats:data.collectionStats,
  bitget:{observedAt:data.bitget?.observedAt,tickerCount:data.bitget?.tickers?.length??0,error:data.bitget?.error},
  gate:{metaAt:data.gate?.metaAt,quoteCount:quoteCount(data.gate),error:data.gate?.error},
  xyz:{observedAt:data.xyz?.observedAt,quoteCount:quoteCount(data.xyz),error:data.xyz?.error},
  lighter:{catalogAt:data.lighter?.catalogAt,quoteCount:quoteCount(data.lighter),error:data.lighter?.error}
 };
}
export function collectorHealth(binance:any,venues:any,cash:any,now=Date.now()){
 const item=(source:string,at:unknown,limit:number,detail:string,error?:string)=>{const seconds=age(at,now);return {source,ageSeconds:seconds,lastUpload:seconds===null||typeof at!=='number'?null:at,online:seconds!==null&&typeof at==='number'&&now-at<=limit*1000&&!error,detail,error:error??null};};
 const failure=binance?.collectorFailure;
 const failureAge=age(failure?.observedAt,now);
 const latestFailure=failureAge!==null&&failure.observedAt>(binance?.collectedAt??0);
 const retryAt=latestFailure&&Number.isFinite(failure.retryAt)&&failure.retryAt>now?failure.retryAt:null;
 const failureText=latestFailure&&(retryAt!==null||now-failure.observedAt<=DATA_POLICY.collectorTtlMs)
  ? collectorFailureReason(failure,now,true) : undefined;
 return {at:now,policy:DATA_POLICY,policies:SOURCE_POLICIES,localGovernors:[binance?.diagnostics,venues?.collectionStats?.bitget].filter(Boolean),metadataReaders:venues?.collectionStats?.metadata??null,collectors:[
  {...item('Binance',binance?.collectedAt,DATA_POLICY.collectorTtlMs/1000,`${binance?.bookCount??binance?.book?.length??0}个盘口；上传在线不等于每只盘口实时`,failureText),
   lastFailure:latestFailure?failure.observedAt:null,retryAt,
   failureStatus:failureText?failure.status:null},
  item('Bitget',venues?.bitget?.observedAt,DATA_POLICY.collectorTtlMs/1000,`${venues?.bitget?.tickerCount??venues?.bitget?.tickers?.length??0}个盘口；资金费独立60秒`,venues?.bitget?.error),
  item('Gate',venues?.collectedAt,DATA_POLICY.collectorTtlMs/1000,`${venues?.gate?.quoteCount??Object.keys(venues?.gate?.quotes??{}).length}个WS盘口；目录年龄${age(venues?.gate?.metaAt,now)??'未知'}秒`,venues?.gate?.error??(age(venues?.gate?.metaAt,now)===null||age(venues?.gate?.metaAt,now)!>180?'目录过期或缺失':undefined)),
  item('trade.xyz',venues?.collectedAt,DATA_POLICY.collectorTtlMs/1000,`${venues?.xyz?.quoteCount??Object.keys(venues?.xyz?.quotes??{}).length}个盘口（WS / REST）；资金费年龄${age(venues?.xyz?.observedAt,now)??'未知'}秒`,venues?.xyz?.error??(age(venues?.xyz?.observedAt,now)===null||age(venues?.xyz?.observedAt,now)!>DATA_POLICY.fundingTtlMs/1000?'资金费上下文过期或缺失':undefined)),
  item('Lighter',venues?.collectedAt,DATA_POLICY.collectorTtlMs/1000,`${venues?.lighter?.quoteCount??Object.keys(venues?.lighter?.quotes??{}).length}个已收到推送的市场；目录年龄${age(venues?.lighter?.catalogAt,now)??'未知'}秒`,venues?.lighter?.error??(age(venues?.lighter?.catalogAt,now)===null||age(venues?.lighter?.catalogAt,now)!>180?'目录过期或缺失':undefined)),
  item('长桥',cash?.collectedAt,DATA_POLICY.collectorTtlMs/1000,`${cash?.rows?.length??0}个正股参考；休市成交时间不会刷新`),
 ]};
}
