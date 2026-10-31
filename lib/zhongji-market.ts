import type {Market} from './market-types';
export const ZHONGJI_EVIDENCE='https://www.binance.com/en/support/announcement/detail/343eff2647754fb1bd0664bba24e9a36';
export function zhongjiMarket(data:any,now=Date.now()):Market{
 const symbol='ZHONGJIUSDT',spec=data.info?.symbols?.find((s:any)=>s.symbol===symbol),b=data.book?.find((s:any)=>s.symbol===symbol),p=data.premium?.find((s:any)=>s.symbol===symbol),f=data.funding?.find((s:any)=>s.symbol===symbol);
 const positive=(v:any)=>v!==null&&v!==undefined&&v!==''&&Number.isFinite(Number(v))&&Number(v)>0?Number(v):null;
 const numeric=(v:any)=>v!==null&&v!==undefined&&v!==''&&Number.isFinite(Number(v))?Number(v):null;
 const level=(price:any,size:any)=>positive(price)&&positive(size)?[{price:Number(price),shares:Number(size)}]:[];
 return {id:'Binance:'+symbol,asset:'ZHONGJI',venue:'Binance',symbol,quote:'USDT',evidence:ZHONGJI_EVIDENCE,mapping:spec?.baseAsset==='ZHONGJI'&&spec?.quoteAsset==='USDT'&&spec?.contractType==='TRADIFI_PERPETUAL'&&spec?.underlyingType==='HK_EQUITY'?'verified':'pending',
  status:!spec?'unlisted':spec.status==='TRADING'&&spec.underlyingType==='HK_EQUITY'&&b?'trading':'restricted',
  bids:level(b?.bidPrice,b?.bidQty),asks:level(b?.askPrice,b?.askQty),sourceTime:positive(b?.time),receivedAt:now,
  fee:null,mark:positive(p?.markPrice),index:positive(p?.indexPrice),funding:numeric(p?.lastFundingRate),fundingHours:positive(f?.fundingIntervalHours),fundingObservedAt:positive(p?.time),fundingNext:positive(p?.nextFundingTime),fundingKind:'predicted',
  priceTick:positive(spec?.filters?.find((f:any)=>f.filterType==='PRICE_FILTER')?.tickSize),quantityStep:positive(spec?.filters?.find((f:any)=>f.filterType==='LOT_SIZE')?.stepSize),minShares:positive(spec?.filters?.find((f:any)=>f.filterType==='LOT_SIZE')?.minQty),maxShares:positive(spec?.filters?.find((f:any)=>f.filterType==='MARKET_LOT_SIZE')?.maxQty),limitMaxShares:positive(spec?.filters?.find((f:any)=>f.filterType==='LOT_SIZE')?.maxQty),minNotional:positive(spec?.filters?.find((f:any)=>f.filterType==='MIN_NOTIONAL')?.notional),
  error:'底层为港股3308.HK，USDT计价而非Quanto；以港股HKD报价和独立汇率换算；仅最优一档，源时间保留。'};
}
