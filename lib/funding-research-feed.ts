import type {Market,Level} from './market-types.ts';
const positive=(v:any)=>v!==null&&v!==''&&Number.isFinite(Number(v))&&Number(v)>0;
const rows=(r:any):Level[]=>Array.isArray(r)?r.map(x=>({price:Number(x[0]??x.price),shares:Number(x[1]??x.remaining_base_amount)})).filter(x=>positive(x.price)&&positive(x.shares)):[];
export function enrichFundingResearch(m:Market,v:any,b:any){
 const d=m.venue==='Binance'?b?.depths?.[m.symbol]:m.venue==='Bitget'?v?.bitget?.depths?.[m.symbol]:null;
 if(d){const at=Number(d.E??d.T??d.ts??d.observedAt);if(positive(at))m.researchBook={bids:rows(d.bids),asks:rows(d.asks),sourceAt:at,source:'官方REST多档快照'};}
 if(m.venue==='Gate'){const d=v?.gate?.depths?.[m.symbol],c=v?.gate?.specs?.find((s:any)=>s.name===m.symbol);if(d&&positive(c?.quanto_multiplier)){const raw=Number(d.t),at=raw<1e11?raw*1000:raw;m.researchBook={bids:rows(d.bids).map(x=>({...x,shares:x.shares*Number(c.quanto_multiplier)})),asks:rows(d.asks).map(x=>({...x,shares:x.shares*Number(c.quanto_multiplier)})),sourceAt:at,source:'Gate官方REST100档，张数已乘乘数'};}}
 if(m.venue==='Lighter'){const c=v?.lighter?.details?.find((s:any)=>s.symbol===m.asset),d=v?.lighter?.depths?.[c?.market_id];if(d)m.researchBook={bids:rows(d.bids),asks:rows(d.asks),sourceAt:d.observedAt,timeVerified:false,source:'官方REST前100订单（接收时间，上游无快照时间）'};}
 if(m.venue==='Binance'){const oi=b?.openInterests?.[m.symbol];if(positive(oi?.openInterest)&&positive(oi?.time))m.openInterest={shares:Number(oi.openInterest),observedAt:Number(oi.time),source:'Binance openInterest（线性合约基础数量）',convention:'未平仓合约基础数量，不再乘2'};}
 if(m.venue==='trade.xyz'){const ctx=v?.xyz?.contexts?.[m.symbol];if(positive(ctx?.openInterest))m.openInterest={shares:Number(ctx.openInterest),observedAt:v.xyz.observedAt,source:'Hyperliquid HIP-3 asset context',convention:'未平仓基础数量，不再乘2'};}
}
