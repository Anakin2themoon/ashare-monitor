'use client';
import {useMemo,useState} from 'react';
import type {Snapshot,Market} from '../lib/market-types';
import {marketCapacity,CAPACITY_POLICY} from '../lib/market-capacity';
const n=(v:number|null|undefined,d=2)=>v==null||!Number.isFinite(v)?'未知':v.toLocaleString('zh-CN',{maximumFractionDigits:d});
const pct=(v:number|null|undefined)=>v==null?'未知':n(v*100,4)+'%';
const time=(at:number|null|undefined)=>at?new Date(at).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}):'未知';
export default function MarketCapacityPanel({snapshot,now,assetId,budget=10000}:{snapshot:Snapshot|null;now:number;assetId?:string;budget?:number}){
 const [search,setSearch]=useState(''),[only,setOnly]=useState(false),[desc,setDesc]=useState(true),[side,setSide]=useState<'LONG'|'SHORT'>('LONG');
 const rows=useMemo(()=>snapshot?snapshot.markets.filter(m=>(!assetId||m.asset===assetId)&&(!search||(m.asset+' '+m.venue).toLowerCase().includes(search.toLowerCase()))).map(m=>({m,c:marketCapacity(m,snapshot,side,budget,now,{limit:true})})).filter(r=>!only||r.c.eligible).sort((a,b)=>((a.c.maxU??-1)-(b.c.maxU??-1))*(desc?-1:1)):[],[snapshot,now,assetId,budget,search,only,desc,side]);
 return <section className="panel standalone"><div className="panel-heading"><h2>模拟策略保守额度 · 非0.5%原始深度</h2><button className="button" onClick={()=>setDesc(v=>!v)}>容量 {desc?'降序 ↓':'升序 ↑'}</button></div>
 <p>目标每腿 {n(budget)} U；每个平台单独核验，组合容量由弱腿限制。只使用买卖两侧10bps内的25%可见深度，价差≤25bps，单笔金额≤该合约成交额的0.1%，同时受数量规格限制。这些是保守筛选参数，不是成交保证。</p>
 <p>一档、十档和百档只代表实际收到的可见范围，不向外推算完整订单簿。5/10/25bps容量分别展示；近端大挂单不代表真实持续流动性。平台daily与滚动24h成交额保留原口径，不合并、不除以时间冒充最近5分钟成交量。逐笔成交与排队成交率尚未核实。研究页成本VWAP同样只使用10bps内25%深度；模拟入场需连续3次独立源报价通过。</p>
 <div className="table-tools"><input aria-label="容量平台或标的搜索" value={search} onChange={e=>setSearch(e.target.value)} placeholder="搜索标的 / 平台"/><label>容量方向 <select aria-label="容量方向" value={side} onChange={e=>setSide(e.target.value as 'LONG'|'SHORT')}><option value="LONG">买入开多 → 卖出平仓</option><option value="SHORT">卖出开空 → 买入平仓</option></select></label><label><input type="checkbox" checked={only} onChange={e=>setOnly(e.target.checked)}/>仅看目标容量通过</label></div>
 <div className="table-scroll"><table className="market-table"><thead><tr><th>合约 / 币种</th><th>可见盘口 / 价差</th><th>原生成交额 / 参与比例</th><th>保守单腿容量 / 瓶颈</th><th>目标开 / 平冲击</th><th>独立门槛</th></tr></thead><tbody>{rows.slice(0,100).map(({m,c})=><tr key={m.id}><td>{m.asset} · {m.venue}<small>{m.symbol} · {m.quote}</small></td><td>买{c.levels.bid} / 卖{c.levels.ask}档<small>{n(c.spreadBps,3)} bps</small><small>盘口 {time(m.sourceTime)}</small><details><summary>分档可见深度（未乘25%）</summary>{c.bands.map(b=><small key={b.bps}>{b.bps}bps：买 {n(b.bidU)} / 卖 {n(b.askU)} U</small>)}</details></td><td>{c.activity?n(c.activity.notional)+' '+c.activity.quote:'缺失 / 过期'}<small>{c.activity?.window==='rolling24h'?'滚动24h':c.activity?'平台daily窗口':'口径未知'}；目标占比 {pct(c.volumeParticipation)}</small><small>{c.activity?.source}</small><small>成交额 {time(c.activity?.observedAt)}</small></td><td>{n(c.maxU)} U<small>{c.bottleneck}</small><small>仅当前开仓与反向退出快照上界</small></td><td>{n(c.entryImpactBps,3)} / {n(c.exitImpactBps,3)} bps<small>使用25%可见量的压力情景</small></td><td className={c.eligible?'green':''}>{c.eligible?'目标容量通过':c.maxU===null?'数据不足，仅观察':'容量不达标'}<small>{c.reasons.join('；')}</small></td></tr>)}</tbody></table>{!rows.length&&<p>暂无符合筛选的容量记录；缺失成交量不会以0补齐。</p>}</div>
 <small>容量策略v{CAPACITY_POLICY.version}；此表未扣模拟盘其他仓位占用，模拟入场会跨账本再次扣除已有持仓及待成交委托的共享容量。未来平仓深度未知。</small>
 </section>;
}
