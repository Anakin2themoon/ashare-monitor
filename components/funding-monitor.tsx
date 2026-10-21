'use client';
import {useMemo,useState} from 'react';
import type {Snapshot,Settings} from '../lib/market-types';
import {annualFunding,calculateAnnualFundingPairs} from '../lib/funding-engine';
const n=(v:number|null|undefined,d=3)=>v==null||!Number.isFinite(v)?'—':v.toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d});
const pct=(v:number|null|undefined)=>v==null?'—':n(v*100,5)+'%';
const time=(v:number|null|undefined)=>v?new Date(v).toLocaleTimeString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}):'未知';
export default function FundingMonitor({snapshot,settings,now,onSettings}:{snapshot:Snapshot|null;settings:Settings;now:number;onSettings:()=>void}){
 const [symbol,setSymbol]=useState('全部标的'),[validOnly,setValidOnly]=useState(false);
 const pairs=useMemo(()=>snapshot?.region==='US'?calculateAnnualFundingPairs(snapshot,settings,now):[],[snapshot,settings,now]);
 const shown=pairs.filter(p=>(symbol==='全部标的'||p.asset===symbol)&&(!validOnly||!p.reasons.length));
 const markets=snapshot?.markets.filter(m=>(symbol==='全部标的'||m.asset===symbol))??[];
 const valid=pairs.filter(p=>!p.reasons.length),profitable=valid.filter(p=>(p.netApy??0)>0);
 return <section className="panel standalone funding-panel"><div className="panel-heading"><h2>美股 CEX / DEX 资金费 APY 套利</h2><button className="button" onClick={onSettings}>规模与成本参数</button></div>
 <div className="explainer"><p>按净 APY 从高到低比较同股多空组合，固定一年（365天）口径，不使用短期持仓小时数。正费率：多付空收；负费率：空付多收。</p><p>每腿目标 {n(settings.budget,0)} U；收益率分母＝双腿开仓名义金额合计，不使用杠杆保证金。当前可核验 {valid.length} 组，净 APY 为正 {profitable.length} 组。</p><p>APR＝每小时净资金费现金流×24×365÷双腿名义本金；净 APR＝APR−一年一次双腿开平仓总成本率。APY＝(1＋APR÷365)^365−1；净 APY 用净 APR 代入，假设每日复投、同步扩大两腿且成本按日摊销。实际不复投时应参考净 APR；全年收入金额按固定规模、不复投计算。</p><p>当前费率全年不变仅为情景假设，尚无历史均值支持，不代表可持续收益。成本包括开平仓手续费、往返点差、基差压力、退出冲击和缓冲；手续费缺失按设置估计。追加保证金、借款利息、资金转移、复投交易费及税费未计入；频繁调仓将增加成本。开仓跨所价差不计作资金费收益。</p></div>
 <div className="table-tools"><select aria-label="资金费标的" value={symbol} onChange={e=>setSymbol(e.target.value)}><option>全部标的</option>{snapshot?.assets.map(a=><option key={a.id}>{a.id}</option>)}</select><label><input type="checkbox" checked={validOnly} onChange={e=>setValidOnly(e.target.checked)}/>仅显示可核验组合</label><span>缺失与过期保留显示，不填零</span></div>
 {!snapshot?<div className="empty-state">等待行情</div>:<>
 <div className="table-scroll"><table className="market-table"><thead><tr><th>同股对冲方向</th><th>股等效数量／双腿本金</th><th>净 APY（每日复投）</th><th>毛 APY</th><th>净 APR／毛 APR（不复投）</th><th>年资金费／扣成本（不复投）</th><th>一年一次开平总成本</th><th>多腿／空腿原生费率</th><th>校验与长期假设</th></tr></thead><tbody>{shown.slice(0,150).map(p=><tr key={p.id}><td><strong>{p.asset}</strong><small>多 {p.long.venue} ／ 空 {p.short.venue}</small></td><td>{n(p.shares)} 股<small>{n(p.totalNotional,2)} U</small></td><td className={!p.reasons.length&&(p.netApy??0)>0?'green':''}>{pct(p.netApy)}<small>{p.reasons.length?'不可核验，仅理论值':'当前费率外推 · 未锁定'}</small></td><td>{pct(p.apy)}</td><td>{pct(p.netApr)}<small>毛 {pct(p.apr)}</small></td><td>{n(p.annualIncome)} U<small>净 {n(p.annualIncome!==null&&p.allCosts!==null?p.annualIncome-p.allCosts:null)} U</small></td><td>{n(p.allCosts)} U<small>本金占比 {pct(p.costRate)}</small></td><td>{pct(p.long.funding)} / {pct(p.short.funding)}<small>{n(p.long.fundingHours,0)}h / {n(p.short.fundingHours,0)}h</small></td><td><small>{p.reasons.length?p.reasons.join('；'):'数据校验通过；费率持续性、账户资格及退出仍需核验'}</small><small>当前预估费率外推365天；无历史均值验证</small></td></tr>)}</tbody></table></div>
 {!shown.length&&<div className="empty-state">暂无符合筛选的资金费组合；可降低规模检查深度，不能据此假定能成交。</div>}
 <div className="table-footer">显示前 {Math.min(150,shown.length)}／{shown.length} 组；先列可核验组合，再按净 APY 降序。APY 为每日复投情景，缺失数据保留为空。</div>
 <div className="panel-heading"><h3>各平台原生资金费与年化</h3><span>单腿以名义本金为分母；正值为空头收款，多头相反；非对冲组合收益</span></div><div className="table-scroll"><table className="market-table"><thead><tr><th>证券／平台</th><th>每期费率／周期</th><th>年化 APR（空头收取）</th><th>年化 APY（空头复投）</th><th>下一次结算（北京）</th><th>上一期已结算</th><th>费率采集时间</th><th>数据状态</th></tr></thead><tbody>{markets.map(m=><tr key={m.id}><td>{m.asset}<small>{m.venue} · {m.quote}</small></td><td>{pct(m.funding)} / {n(m.fundingHours,0)}h<small>{m.fundingKind==='predicted'?'预估参考':m.fundingKind==='historical'?'历史':'类型未核'}</small></td><td>{pct(m.funding!=null&&m.fundingHours?m.funding*24*365/m.fundingHours:null)}</td><td>{pct(m.funding!=null&&m.fundingHours?annualFunding(m.funding/m.fundingHours,1,0).apy:null)}</td><td>{time(m.fundingNext)}</td><td>{pct(m.fundingLast)}</td><td>{time(m.fundingObservedAt)}</td><td><small>{m.funding==null?'费率缺失':!m.fundingObservedAt?'采集时间待核':now-m.fundingObservedAt>90000?'费率过期':m.fundingKind==='predicted'?'下一期预估':'类型待核'} · {m.status}</small></td></tr>)}</tbody></table></div></>}
 </section>;
}

