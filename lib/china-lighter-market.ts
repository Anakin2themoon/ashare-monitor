import type {Market} from './market-types';
import {lighterRate,lighterTime} from './extra-venues.ts';
export function chinaLighterMarket(data:any,asset:'CXMT'|'UNITREE',now=Date.now()):Market{
 const id=asset==='UNITREE'?220:217,c=data.details?.find((s:any)=>s.symbol===asset&&s.market_id===id&&s.market_type==='perp'),q=data.quotes?.[id],f=q?.stats;
 const positive=(v:any)=>Number.isFinite(Number(v))&&Number(v)>0?Number(v):null;
 const level=(v:any)=>positive(v?.price)&&positive(v?.size)?[{price:Number(v.price),shares:Number(v.size)}]:[];
 const verified=asset==='UNITREE'&&Number(c?.multiplier)===1;
 const current=!data.error&&Number.isFinite(data.catalogAt)&&now-data.catalogAt<=180000&&data.catalogAt<=now+60000;
 return {id:'Lighter:'+asset+' / '+id,asset,venue:'Lighter',symbol:asset+' / '+id,quote:'USDC',evidence:'https://apidocs.lighter.xyz/reference/orderbooks',mapping:verified?'verified':'pending',status:!c?'unlisted':current&&c.status==='active'&&!c.is_frozen&&!c.market_config?.force_reduce_only?'trading':'restricted',bids:current?level(q?.ticker?.b):[],asks:current?level(q?.ticker?.a):[],sourceTime:lighterTime(q?.bookTime),receivedAt:now,priceTick:c?.supported_price_decimals!=null?10**-Number(c.supported_price_decimals):null,quantityStep:c?10**-Number(c.supported_size_decimals):null,minShares:positive(c?.min_base_amount),minNotional:positive(c?.min_quote_amount),fee:c?.is_taker_fee_enabled===false?0:lighterRate(c?.taker_fee),mark:positive(f?.mark_price),index:positive(f?.index_price),funding:lighterRate(f?.current_funding_rate),fundingLast:lighterRate(f?.funding_rate),fundingHours:1,fundingBase:'index',fundingObservedAt:lighterTime(q?.statsTime),fundingNext:positive(f?.funding_timestamp)?(Math.floor(Number(f.funding_timestamp)/3600000)+1)*3600000:null,fundingKind:'predicted',error:asset==='CXMT'?'公共WS一档；证券倍率及迁移规则待核，仅观察':'公共WS一档；倍率1；百分数费率转小数，按指数价计费；账户费率另核'};
}
