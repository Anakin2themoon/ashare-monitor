import type {AQuote,Settings,Snapshot} from '../lib/market-types';
import {usdReferenceRate,validUsdFx} from '../lib/usdt-usd-reference';
const n=(x:number)=>x.toFixed(6);
const time=(x:number)=>new Date(x).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false});
export default function UsdReferencePanel({snapshot,settings,quote,now}:{snapshot:Snapshot|null;settings:Settings;quote?:AQuote;now:number}){
 const rate=usdReferenceRate(snapshot,settings,now),fx=snapshot?.usdFx,live=settings.usdFxMode==='live';
 return <div className="reference-direction" aria-label="美元与USDT换算"><strong>美股 USD → USDT · {live?'市场双边中间价':'手动估值'}</strong>{rate!==null?<><span>1 USDT = {n(rate)} USD</span>{quote&&<span>{quote.price} USD ÷ {n(rate)} = {(quote.price/rate).toFixed(4)} U / 股</span>}{live&&validUsdFx(fx,now)&&<><small>{fx.source} USDT/USD bid {n(fx.bid)} / ask {n(fx.ask)}</small><small>双边报价采集：{time(fx.observedAt)}{fx.tradeTime&&<><br/>最近成交：{time(fx.tradeTime)}</>}</small></>}<small>{live?'公开REST未提供盘口源时间，显示采集时间；超过150秒或采集离线暂停计算。':'手动参数不代表市场汇率；可在监控设置中切回自动。'} 中间价只作估值，换汇点差、股票买卖成本另计。</small></>:<span>USD/USDT市场报价缺失或过期，暂停正股偏离计算；不使用默认1美元替代。跨所U价比较不受该参数影响。</span>}</div>;
}
