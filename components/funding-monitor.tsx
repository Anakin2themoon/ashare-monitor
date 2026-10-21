'use client';
import {useMemo,useState} from 'react';
import type {Snapshot,Settings} from '../lib/market-types';
import {calculateAnnualFundingPairs} from '../lib/funding-engine';
const n=(v:number|null|undefined,d=3)=>v==null||!Number.isFinite(v)?'—':v.toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d});
const pct=(v:number|null|undefined)=>v==null?'—':n(v*100,5)+'%';
const time=(v:number|null|undefined)=>v?new Date(v).toLocaleTimeString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}):'未知';
export default function FundingMonitor({snapshot,settings,now,onSettings}:{snapshot:Snapshot|null;settings:Settings;now:number;onSettings:()=>void}){
 const [symbol,setSymbol]=useState('全部标的'),[validOnly,setValidOnly]=useState(false);
 const pairs=useMemo(()=>snapshot?.region==='US'?calculateAnnualFundingPairs(snapshot,settings,now):[],[snapshot,settings,now]);
 const shown=pairs.filter(p=>(symbol==='全部标的'||p.asset===symbol)&&(!validOnly||!p.reasons.length));
 const markets=snapshot?.markets.filter(m=>(symbol==='全部标的'||m.asset===symbol))??[];
 const valid=pairs.filter(p=>!p.reasons.length),profitable=valid.filter(p=>(p.netApr??0)>0);
 return <section className="panel standalone funding-panel"><div className="panel-heading"><h2>美股 CEX / DEX 资金费年化套利（不复投）</h2><button className="button" onClick={onSettings}>成本参数</button></div>
 <div className="explainer"><p>一次性投入总额 10,000 U：多仓 5,000 U＋空仓 5,000 U，固定持仓、不复投，按净年化收益率（APR）排序。正费率：多付空收；负费率：空付多收。</p><p>收益率分母固定为总投入 10,000 U，未使用资金也包含在内。按各平台数量步长向下取整，显示实际开仓金额。全局规模与短期持仓参数不影响本页。当前可核验 {valid.length} 组，净年化为正 {profitable.length} 组。</p><p>年资金费＝两腿每小时资金费净收支×24×365；年净收益＝年资金费−一年一次双腿完整开平成本；净年化＝年净收益÷10,000 U。两腿分别按5,000 U预算计算股数，价格差异会产生剩余股数敞口，不代表完全对冲。</p><p>当前费率全年不变仅为情景假设，尚无历史均值支持，不代表可持续收益。成本包括开平手续费、往返点差、基差压力、退出冲击和缓冲；手续费缺失按设置估计。借款利息、追加保证金、转移费用及税费未计入；频繁换仓增加成本。开仓跨所价差和剩余股数价格损益不计入资金费收入。</p></div>
 <div className="table-tools"><select aria-label="资金费标的" value={symbol} onChange={e=>setSymbol(e.target.value)}><option>全部标的</option>{snapshot?.assets.map(a=><option key={a.id}>{a.id}</option>)}</select><label><input type="checkbox" checked={validOnly} onChange={e=>setValidOnly(e.target.checked)}/>仅显示可核验组合</label><span>缺失与过期保留显示，不填零</span></div>
 {!snapshot?<div className="empty-state">等待行情</div>:<>
 <div className="table-scroll"><table className="market-table"><thead><tr><th>同股多空方向</th><th>多仓金额／股数</th><th>空仓金额／股数</th><th>总投入／实际开仓</th><th>净年化 APR</th><th>毛年化 APR</th><th>全年资金费／净收益</th><th>一次开平总成本</th><th>剩余股数敞口</th><th>多腿／空腿每期费率</th><th>校验与长期假设</th></tr></thead><tbody>{shown.slice(0,150).map(p=><tr key={p.id}><td><strong>{p.asset}</strong><small>多 {p.long.venue} ／ 空 {p.short.venue}</small></td><td>{n(p.longLeg.amount,2)} U<small>{n(p.longLeg.shares,6)} 股</small></td><td>{n(p.shortLeg.amount,2)} U<small>{n(p.shortLeg.shares,6)} 股</small></td><td>10,000 U<small>开仓 {n(p.totalNotional,2)} U</small></td><td className={!p.reasons.length&&(p.netApr??0)>0?'green':''}>{pct(p.netApr)}<small>{p.reasons.length?'不可核验，仅理论值':'不复投 · 未锁定'}</small></td><td>{pct(p.apr)}</td><td>{n(p.annualIncome,2)} U<small>净 {n(p.annualNet,2)} U</small></td><td>{n(p.allCosts,2)} U<small>投入占比 {pct(p.costRate)}</small></td><td>{n(p.shareExposure,6)} 股<small>多股数−空股数</small></td><td>{pct(p.long.funding)} / {pct(p.short.funding)}<small>{n(p.long.fundingHours,0)}h / {n(p.short.fundingHours,0)}h</small></td><td><small>{p.reasons.length?p.reasons.join('；'):'数据校验通过；费率持续性、账户资格及退出仍需核验'}</small><small>当前预估费率外推365天；无历史均值验证</small></td></tr>)}</tbody></table></div>
 {!shown.length&&<div className="empty-state">暂无符合筛选的资金费组合；每腿5,000 U需通过盘口深度和交易规则校验。</div>}
 <div className="table-footer">显示前 {Math.min(150,shown.length)}／{shown.length} 组；先列可核验组合，再按净年化 APR 降序。总投入10,000 U，一次投入、不复投；缺失保留为空。</div>
 <div className="panel-heading"><h3>各平台原生资金费与年化</h3><span>单腿以名义本金为分母；正值为空头收款，多头相反；非对冲组合收益</span></div><div className="table-scroll"><table className="market-table"><thead><tr><th>证券／平台</th><th>每期费率／周期</th><th>年化 APR（空头收取）</th><th>下一次结算（北京）</th><th>上一期已结算</th><th>费率采集时间</th><th>数据状态</th></tr></thead><tbody>{markets.map(m=><tr key={m.id}><td>{m.asset}<small>{m.venue} · {m.quote}</small></td><td>{pct(m.funding)} / {n(m.fundingHours,0)}h<small>{m.fundingKind==='predicted'?'预估参考':m.fundingKind==='historical'?'历史':'类型未核'}</small></td><td>{pct(m.funding!=null&&m.fundingHours?m.funding*24*365/m.fundingHours:null)}</td><td>{time(m.fundingNext)}</td><td>{pct(m.fundingLast)}</td><td>{time(m.fundingObservedAt)}</td><td><small>{m.funding==null?'费率缺失':!m.fundingObservedAt?'采集时间待核':now-m.fundingObservedAt>90000?'费率过期':m.fundingKind==='predicted'?'下一期预估':'类型待核'} · {m.status}</small></td></tr>)}</tbody></table></div></>}
 </section>;
}

