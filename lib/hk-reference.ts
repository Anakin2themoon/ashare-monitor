import {DATA_POLICY} from '../scripts/data-policy.mjs';
import {dayStatus} from '../public/market-calendars.mjs';
import type {AQuote,HkdFx} from './market-types';
export const HK_SYMBOL='3308.HK';
const pos=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)&&v>0;
export function hkSession(now=Date.now()):string{
 const d=new Date(now+8*3600000),m=d.getUTCHours()*60+d.getUTCMinutes();
 const status=dayStatus('HK',d.toISOString().slice(0,10));
 if(status==='weekend')return '港股周末参考';
 if(status==='holiday')return '港股节假日休市';
 const note=status==='unknown'?' · 假日/半日市待核':status==='half'?' · 半日市':'';
 if(m>=570&&m<720)return '港股交易时段'+note;
 if(status==='half')return m>=720&&m<730?'港股收盘竞价 · 半日市':'港股休市参考';
 if(m>=780&&m<960)return '港股交易时段'+note;
 return m>=720&&m<780?'港股午间休市':m>=960&&m<970?'港股收盘竞价'+note:'港股休市参考';
}
export function validHkdFx(f:any,now=Date.now()):f is HkdFx{return !!f&&['usdPerHkd','hkdObservedAt','usdPerUsdtBid','usdPerUsdtAsk','usdtObservedAt'].every(k=>pos(f[k]))&&f.usdPerUsdtBid<=f.usdPerUsdtAsk&&f.hkdObservedAt<=now+60000&&f.usdtObservedAt<=now+60000&&(f.usdtTradeTime===null||pos(f.usdtTradeTime)&&f.usdtTradeTime<=now+60000);}
export function hkdConversion(f:HkdFx|null|undefined,now=Date.now()){
 if(!validHkdFx(f,now)||now-f.hkdObservedAt>DATA_POLICY.fxTtlMs||now-f.usdtObservedAt>DATA_POLICY.fxTtlMs)return null;
 const usdPerUsdt=(f.usdPerUsdtBid+f.usdPerUsdtAsk)/2,usdtPerHkd=f.usdPerHkd/usdPerUsdt;
 return {usdPerUsdt,usdtPerHkd,hkdPerUsdt:1/usdtPerHkd,usdtPerHkdLow:f.usdPerHkd/f.usdPerUsdtAsk,usdtPerHkdHigh:f.usdPerHkd/f.usdPerUsdtBid};
}
export function hkCashReference(payload:any,now=Date.now()):{quote:AQuote|null;fx:HkdFx|null;error:string|null}{
 const r=Array.isArray(payload?.rows)?payload.rows.find((r:any)=>r.symbol===HK_SYMBOL):null;
 const time=typeof r?.timestamp==='string'&&/(Z|[+-]\d{2}:\d{2})$/.test(r.timestamp)?Date.parse(r.timestamp):NaN,price=Number(r?.last_done);
 const quote:AQuote|null=Number.isFinite(time)&&time>0&&time<=now+60000&&Number.isFinite(price)&&price>0?{price,bid:null,ask:null,sourceTime:time,receivedAt:now,currency:'HKD',session:'港股',priceKind:'trade',source:'长桥证券 · 3308.HK港股成交参考 · 非执行盘口'}:null;
 const online=pos(payload?.collectedAt)&&payload.collectedAt<=now+60000&&now-payload.collectedAt<=DATA_POLICY.collectorTtlMs;
 const fx=online&&hkdConversion(payload?.hkdFx,now)?payload.hkdFx:null;
 return {quote,fx,error:!online?'长桥采集离线或超过90秒未上传':!quote?'3308.HK港股报价缺失':!fx?'HKD/USD或USD/USDT汇率缺失、无效或过期':null};
}
