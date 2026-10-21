'use client';
import {useMemo,useState} from 'react';
import type {Snapshot,Settings} from '../lib/market-types';
import {calculateFundingPairs} from '../lib/funding-engine';
const n=(v:number|null|undefined,d=3)=>v==null||!Number.isFinite(v)?'—':v.toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d});
const pct=(v:number|null|undefined)=>v==null?'—':n(v*100,5)+'%';
const time=(v:number|null|undefined)=>v?new Date(v).toLocaleTimeString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}):'未知';
export default function FundingMonitor({snapshot,settings,now,onSettings}:{snapshot:Snapshot|null;settings:Settings;now:number;onSettings:()=>void}){
 const [symbol,setSymbol]=useState('全部标的'),[validOnly,setValidOnly]=useState(false);
 const pairs=useMemo(()=>snapshot?.region==='US'?calculateFundingPairs(snapshot,settings,now):[],[snapshot,settings,now]);
 const shown=pairs.filter(p=>(symbol==='全部标的'||p.asset===symbol)&&(!validOnly||!p.reasons.length));
 const markets=snapshot?.markets.filter(m=>(symbol==='全部标的'||m.asset===symbol))??[];
 const valid=pairs.filter(p=>!p.reasons.length),profitable=valid.filter(p=>(p.netFunding??0)>0);
 return <section className="panel standalone funding-panel"><div className="panel-heading"><h2>美股 CEX / DEX 资金费套利</h2><button className="button" onClick={onSettings}>规模与持仓参数</button></div>
 <div className="explainer"><p>正费率：多付空收；负费率：空付多收。按同一证券、相同股等效数量枚举双向组合。下一期是预估，上一期已结算不会冒充未来收入。</p><p>目标每腿 {n(settings.budget,0)} U · 持有 {n(settings.holdHours,1)} 小时 · 双腿名义约两倍，保证金另计。当前可核验 {valid.length} 组，扣成本情景为正 {profitable.length} 组。</p><p>净情景＝资金费收入−双腿开平费−当前往返点差−基差变化压力−退出冲击−缓冲。手续费优先采用公开taker费率，缺失按设置估计，账户优惠未验证。开仓跨所价差不直接记作收益；费率反转、股息特别调整、结算暂停和实际平仓基差会改变结果。</p></div>
 <div className="table-tools"><select aria-label="资金费标的" value={symbol} onChange={e=>setSymbol(e.target.value)}><option>全部标的</option>{snapshot?.assets.map(a=><option key={a.id}>{a.id}</option>)}</select><label><input type="checkbox" checked={validOnly} onChange={e=>setValidOnly(e.target.checked)}/>仅显示可核验组合</label><span>缺失与过期保留显示，不填零</span></div>
 {!snapshot?<div className="empty-state">等待行情</div>:<>
 <div className="table-scroll"><table className="market-table"><thead><tr><th>同股对冲方向</th><th>股等效数量／双腿名义</th><th>多腿／空腿每期费率</th><th>小时收入／连续H小时</th><th>结算次数 多／空</th><th>按结算收入</th><th>往返点差／全部成本</th><th>扣成本净情景</th><th>回本小时</th><th>校验与假设</th></tr></thead><tbody>{shown.slice(0,150).map(p=><tr key={p.id}><td><strong>{p.asset}</strong><small>多 {p.long.venue} ／ 空 {p.short.venue}</small></td><td>{n(p.shares)} 股<small>{n(p.totalNotional,2)} U</small></td><td>{pct(p.long.funding)} / {pct(p.short.funding)}<small>{n(p.long.fundingHours,0)}h / {n(p.short.fundingHours,0)}h</small></td><td>{n(p.hourly)} U/h<small>{n(p.continuous)} U（费率不变）</small></td><td>{p.longPayments??'未知'} / {p.shortPayments??'未知'}</td><td>{n(p.scheduled)} U</td><td>{n(p.spread)} U<small>合计 {n(p.allCosts)} U</small></td><td className={!p.reasons.length&&(p.netFunding??0)>0?'green':''}>{n(p.netFunding)} U<small>{p.scheduled===null?'连续估计':'按结算次数'} · 未锁定</small></td><td>{n(p.breakEvenHours,1)} h</td><td><small>{p.reasons.length?p.reasons.join('；'):'数据校验通过；账户资格、基差及退出仍需核验'}</small><small>{p.notes.join('；')}</small></td></tr>)}</tbody></table></div>
 {!shown.length&&<div className="empty-state">暂无符合筛选的资金费组合；可降低规模检查深度，不能据此假定能成交。</div>}
 <div className="table-footer">显示前 {Math.min(150,shown.length)}／{shown.length} 组；正净额是成本与费率不变假设下的情景。</div>
 <div className="panel-heading"><h3>各平台原生资金费</h3><span>缺失、历史和预估分别标记</span></div><div className="table-scroll"><table className="market-table"><thead><tr><th>证券／平台</th><th>每期费率／周期</th><th>每小时等效</th><th>8小时等效</th><th>下一次结算（北京）</th><th>上一期已结算</th><th>费率采集时间</th><th>数据状态</th></tr></thead><tbody>{markets.map(m=><tr key={m.id}><td>{m.asset}<small>{m.venue} · {m.quote}</small></td><td>{pct(m.funding)} / {n(m.fundingHours,0)}h<small>{m.fundingKind==='predicted'?'预估参考':m.fundingKind==='historical'?'历史':'类型未核'}</small></td><td>{pct(m.funding!=null&&m.fundingHours?m.funding/m.fundingHours:null)}</td><td>{pct(m.funding!=null&&m.fundingHours?m.funding*8/m.fundingHours:null)}</td><td>{time(m.fundingNext)}</td><td>{pct(m.fundingLast)}</td><td>{time(m.fundingObservedAt)}</td><td><small>{m.funding==null?'费率缺失':!m.fundingObservedAt?'采集时间待核':now-m.fundingObservedAt>90000?'费率过期':m.fundingKind==='predicted'?'下一期预估':'类型待核'} · {m.status}</small></td></tr>)}</tbody></table></div></>}
 </section>;
}
