'use client';
import {useState} from 'react';
import type {PaperSuite,BookId} from '../lib/paper-suite';
import {bookPnl,positionPnl} from '../lib/paper-pnl';
import {positionAudit} from '../lib/paper-audit';
import PaperSuiteDetails from './paper-suite-details';
import FundingAutomationMonitor from './funding-automation-monitor';
const n=(v:number|undefined,d=2)=>v===undefined||!Number.isFinite(v)?'—':v.toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d});
const time=(t:number|undefined)=>t?new Date(t).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}):'—';
const labels={CN:'A股 / 港股',US:'美股',FUNDING:'资金费'};
export default function PaperSuiteMonitor(props:{suite?:PaperSuite|null;error?:{at:number;message:string};now:number;nextAlarm?:number|null}){
 const [details,setDetails]=useState(false);
 const {suite,error,now}=props,[id,setId]=useState<BookId>('CN'),b=suite?.books[id],pnl=b?bookPnl(b):null,positions=b?.positions.slice().reverse()??[],pending=suite?.orders?.filter(o=>o.book===id&&o.status==='WORKING'&&o.purpose==='OPEN')??[];
 const occupied=suite?[...suite.books.CN.positions,...suite.books.US.positions].filter(p=>p.status==='OPEN').length+(suite.orders?.filter(o=>o.status==='WORKING'&&o.purpose==='OPEN'&&o.book!=='FUNDING').length??0):0;
 const running=suite&&now-suite.lastTick<180000&&suite.enabled&&!b?.halted&&!error;
 const audits=positions.map(p=>({p,a:positionAudit(p)}));
 const carryRecovery=positions.filter(p=>p.status==='OPEN'&&p.fundingHourlyU!=null&&p.fundingHourlyU>0&&positionPnl(p)<0);
 const renderRows=(closed:boolean)=>positions.filter(p=>(p.status==='CLOSED')===closed).map(p=><tr key={p.id}><td><strong>{p.asset}</strong>{p.legs.map(l=><small key={l.marketId}>{l.venue} · {l.side==='LONG'?'多':'空'}</small>)}</td><td>{n(p.legs.reduce((a,l)=>a+l.notional,0))} U</td><td>{p.legs.map(l=><small key={l.marketId}>{n(l.entry,5)} {l.quote}</small>)}<small>{time(p.openedAt)}</small>{!closed&&p.entryMath?.targetNative&&<small>目标平仓 {n(p.entryMath.targetNative,6)} {p.legs[0].quote}<br/>{p.targetBlocked??(p.pendingExit?'风控限价退出中':'固定目标限价等待成交')}</small>}</td><td>{p.legs.map(l=><small key={l.marketId}>{n(l.lastPrice,5)} {l.quote}</small>)}<small>{closed?time(p.closedAt):p.stale?'估值过期':p.pendingExit?'限价平仓待成交':'持仓中'}</small></td><td className={positionPnl(p)>=0?'green':'red'}><strong>{n(positionPnl(p))} U</strong>{!closed&&<small>含预计平仓费{p.stale?' · 旧估值':''}</small>}</td></tr>);
 return <section className="panel standalone funding-panel"><div className="panel-heading"><h2>实盘操作 · 模拟PnL</h2><span>{running?'运行中':'等待行情 / 暂停'} · 价差名额 {occupied}/3</span></div>
 <div className="region-switch">{(['CN','US','FUNDING'] as BookId[]).map(key=><button key={key} className={id===key?'active':''} onClick={()=>setId(key)}>{labels[key]}</button>)}</div>
 {suite?.resetArchive&&<><p>本轮统计起点：{time(suite.startedAt)}。旧账归档 {suite.resetArchive.archiveKey}，含{suite.resetArchive.archivedOpen}个旧模拟敞口；归档不代表市场平仓成交。过去30日费率回看另列，不回填为本轮现金PnL。</p><p>当前策略倒推30日净PnL：未知。历史候选快照、同期双边深度/容量、限价成交、开平费用、价格路径与结算换汇未完全核实。新账起始PnL为0不代表过去30天无盈亏；资金费基准也不等于通过现行入场规则后的收益。</p></>}
 <p>价差仅正股休市入场，每仓10,000 U，预期净额至少10U且10bps，成交即挂固定收盘锚目标限价。资金费全天候，每组预算10,000 U，双边数量等效、费用预留后取整。旧账保留。{suite?.study&&<>观察至 {time(suite.study.targetEnd)}，期满继续运行。</>}</p>
 {id==='FUNDING'&&<FundingAutomationMonitor suite={suite} now={now}/>}
 {error&&error.at>=(suite?.lastTick??0)&&<div className="error-banner">策略异常：{error.message}</div>}
 <div className="stats-grid paper-stats"><div className="stat-card"><div className="stat-label">持仓 PnL</div><div className="stat-value">{n(pnl?.floating)} U</div><small>已扣开仓费、含预计平仓费及已核实资金费{pnl?.stale?' · '+pnl.stale+'仓估值过期':''}</small></div><div className="stat-card"><div className="stat-label">已平仓 PnL</div><div className="stat-value">{n(pnl?.realized)} U</div><small>累计已实现净损益，包含归档成交</small></div><div className="stat-card"><div className="stat-label">总 PnL</div><div className="stat-value">{n(pnl?.total)} U</div><small>持仓＋已平仓；虚拟入金不计收益</small></div></div>
 <details><summary>成本与资金费核账（价格亏损与费用分开）</summary><p>确认资金费只含具备结算价格和必要换汇证据的现金模拟记录。名义费率基准不是应收现金，不计入PnL；旧成交手续费保留原记录。负数不等于方向必错，也不会通过改符号、下调历史费用来变正。</p>{audits.map(({p,a})=><div key={p.id}><strong>{p.asset} · {p.status==='OPEN'?'持仓':'已平仓'} · {p.policyVersion?'策略v'+p.policyVersion:'旧策略成交'}</strong><p>价格及汇率盈亏 {n(a.pricePnl)} U − 已扣费用 {n(p.fees)} U − 预计退出费用 {n(a.fees.estimatedCloseFees)} U ＋ 确认资金费 {n(p.funding)} U ＝ 净PnL {n(a.expectedNet)} U。</p>{a.pendingCount>0&&<p>尚有 {a.pendingCount} 笔结算待核；名义费率基准 {n(a.pendingBenchmark)} U（不是核实现金金额）。</p>}{id==='FUNDING'&&p.status==='OPEN'&&<p>当前持仓净资金费：{p.fundingHourlyU==null?'未知':n(p.fundingHourlyU,4)+' U/小时'}；按实际持仓股数及当前费率测算，未扣未来退出成本，不重复扣已付开仓费。{p.fundingEstimateReason}</p>}{p.status==='OPEN'&&now-p.openedAt>6*3600000&&positionPnl(p)<0&&<p>持续负值超过6小时：需核查基差扩大、结算缺口及费用拖累，未自动翻转方向。</p>}{a.issues.length>0&&<p className="red">核账异常：{a.issues.join('；')}</p>}</div>)}</details>
 {id==='FUNDING'&&carryRecovery.map(p=><p key={p.id}>{p.asset}：假定当前价格、汇率及净资金费不变，覆盖当前净亏损约需 {n(-positionPnl(p)/p.fundingHourlyU!,1)} 小时；当前年化只代表费率外推，不能保证价格基差损益也为正。</p>)}
 <h3>持仓</h3><div className="table-scroll"><table className="market-table"><thead><tr><th>标的 / 方向</th><th>开仓名义金额</th><th>开仓价 / 时间</th><th>当前估值</th><th>持仓净PnL</th></tr></thead><tbody>{renderRows(false)}</tbody></table>{!positions.some(p=>p.status==='OPEN')&&<div className="empty-state">暂无已成交持仓</div>}</div>
 {pending.length>0&&<p>待成交：{pending.map(o=>o.asset+' '+o.legs.map(l=>(l.side==='LONG'?'买':'卖')+' '+n(l.entry,5)).join(' / ')).join('；')}。挂单未计入成交PnL。</p>}
 <h3>已平仓</h3><div className="table-scroll"><table className="market-table"><thead><tr><th>标的 / 方向</th><th>开仓名义金额</th><th>开仓价 / 时间</th><th>平仓价 / 时间</th><th>已实现净PnL</th></tr></thead><tbody>{renderRows(true)}</tbody></table>{!positions.some(p=>p.status==='CLOSED')&&<div className="empty-state">暂无平仓成交</div>}</div>
 <details onToggle={e=>setDetails(e.currentTarget.open)}><summary>策略设置与诊断</summary><p>价差账户虚拟本金各30,000 U，资金费账户10,000 U；补充本金记作虚拟入金，不计PnL。单笔预算包含开仓费预留，股数按数量步长取整。价差残余目标0.2%，开盘前10分钟停止入场并限价退出；美股仅核实周末全时段休市。日历有效范围2026-10-08至2026-12-30，超期停止价差新仓；资金费不受限。目标单不能POST_ONLY挂入时显示等待，不假设成交。</p>{details&&<PaperSuiteDetails {...props}/>}</details>
 </section>;
}
