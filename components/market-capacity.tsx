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
 return <section className="panel standalone"><div className="panel-heading"><h2>保守容量 · 10 bp 深度</h2><button className="button" onClick={()=>setDesc(v=>!v)}>容量 {desc?'降序 ↓':'升序 ↑'}</button></div>
 <p>每腿 {n(budget)} U · 取 10 bp 内可见量的 25% · 组合受较弱一侧限制</p>
 <details><summary>额度与成交限制</summary><p>价差 ≤ 25 bp，单笔 ≤ 合约成交额的 0.1%，另受数量规格限制。仅统计可见挂单。平台自然日与滚动 24 小时成交额各用原口径，排队成交率未知。</p></details>
 <div className="table-tools"><input aria-label="容量平台或标的搜索" value={search} onChange={e=>setSearch(e.target.value)} placeholder="搜索标的 / 平台"/><label>容量方向 <select aria-label="容量方向" value={side} onChange={e=>setSide(e.target.value as 'LONG'|'SHORT')}><option value="LONG">买入开多 → 卖出平仓</option><option value="SHORT">卖出开空 → 买入平仓</option></select></label><label><input type="checkbox" checked={only} onChange={e=>setOnly(e.target.checked)}/>仅看目标容量通过</label></div>
 <div className="table-scroll"><table className="market-table"><thead><tr><th>合约 / 币种</th><th>可见盘口 / 价差</th><th>原生成交额 / 参与比例</th><th>保守单腿容量 / 瓶颈</th><th>目标开 / 平冲击</th><th>独立门槛</th></tr></thead><tbody>{rows.slice(0,100).map(({m,c})=><tr key={m.id}><td>{m.asset} · {m.venue}<small>{m.symbol} · {m.quote}</small></td><td>买{c.levels.bid} / 卖{c.levels.ask}档<small>{n(c.spreadBps,3)} bps</small><small>盘口 {time(m.sourceTime)}</small><details><summary>分档可见深度（未乘25%）</summary>{c.bands.map(b=><small key={b.bps}>{b.bps}bps：买 {n(b.bidU)} / 卖 {n(b.askU)} U</small>)}</details></td><td>{c.activity?n(c.activity.notional)+' '+c.activity.quote:'缺失 / 过期'}<small>{c.activity?.window==='rolling24h'?'滚动24h':c.activity?'平台daily窗口':'口径未知'}；目标占比 {pct(c.volumeParticipation)}</small><small>{c.activity?.source}</small><small>成交额 {time(c.activity?.observedAt)}</small></td><td>{n(c.maxU)} U<small>{c.bottleneck}</small><small>仅当前开仓与反向退出快照上界</small></td><td>{n(c.entryImpactBps,3)} / {n(c.exitImpactBps,3)} bps<small>使用25%可见量的压力情景</small></td><td className={c.eligible?'green':''}>{c.eligible?'目标容量通过':c.maxU===null?'数据不足，仅观察':'容量不达标'}<small>{c.reasons.join('；')}</small></td></tr>)}</tbody></table>{!rows.length&&<p>暂无符合筛选的容量记录；缺失成交量不会以0补齐。</p>}</div>
 <small>容量策略 v{CAPACITY_POLICY.version} · 未扣已有仓位和挂单，未来平仓深度未知。</small>
 </section>;
}
