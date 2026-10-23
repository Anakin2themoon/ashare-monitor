import type {AQuote,HkdFx} from '../lib/market-types';
import {hkdConversion} from '../lib/hk-reference';
const n=(v:number,d=6)=>v.toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d});
const time=(v:number)=>new Date(v).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false});
export default function HkdReferencePanel({fx,quote,now}:{fx:HkdFx|null|undefined;quote:AQuote|undefined;now:number}){
 const c=hkdConversion(fx,now||Date.now());
 return <div className="reference-direction" aria-label="港元与USDT换算"><strong>港股 3308.HK · 港元 → USDT</strong>{c&&fx?<><span>1 HKD = {n(fx.usdPerHkd)} USD（长桥参考汇率）</span><span>1 USDT = {n(c.usdPerUsdt)} USD（{fx.usdtSource??'Coinbase'} 双边中间价）</span><strong>1 USDT = {n(c.hkdPerUsdt)} HKD</strong><span>1 HKD = {n(c.usdtPerHkd)} USDT</span><span>{quote?`${n(quote.price,2)} HKD × ${n(fx.usdPerHkd)} ÷ ${n(c.usdPerUsdt)} = ${n(quote.price*c.usdtPerHkd,4)} U / 股`:'等待港股报价'}</span><small>USDT/USD bid {n(fx.usdPerUsdtBid)} / ask {n(fx.usdPerUsdtAsk)}</small><small>港元汇率采集：{time(fx.hkdObservedAt)}<br/>USDT双边报价采集：{time(fx.usdtObservedAt)}{fx.usdtTradeTime&&<><br/>USDT最近成交：{time(fx.usdtTradeTime)}</>}</small><small>长桥未提供汇率源时间，以上为采集时间；中间价仅作估值，未计股票买卖、换汇点差和税费。币安内部指数汇率可能不同。</small></>:<span>汇率缺失或过期，暂停偏离计算；不使用固定6.66或默认USDT=USD替代。</span>}</div>;
}
