'use client';
import {useState} from 'react';
import type {Settings,Security} from '../lib/market-types';
import type {CrossVenuePair} from '../lib/cross-venue-engine';
import {crossAssessment,crossValue,rankCrossOpportunities,type CrossMode} from '../lib/cross-opportunities';
const n=(v:number|null|undefined,d=2)=>v==null||!Number.isFinite(v)?'—':v.toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d});
const signed=(v:number|null|undefined,d=2)=>v==null?'—':(v>0?'+':'')+n(v,d);
const cash=(v:number|null|undefined)=>v==null?'缺失':v>0?'收 '+n(v,4)+' U':v<0?'付 '+n(-v,4)+' U':'0 U';
const clock=(ms:number|null)=>ms?new Date(ms).toLocaleTimeString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}):'—';
function QuoteTimes({pair:p}:{pair:CrossVenuePair}){
 const cex=p.buy.venue==='trade.xyz'?p.sell.venue:p.buy.venue;
 const paused=p.buy.lastVerifiedListingAt?p.buy:p.sell.lastVerifiedListingAt?p.sell:null;
 if(paused)return <><small>Binance 目录上次核验 {time(paused.lastVerifiedListingAt)}</small><small>Binance 盘口待恢复</small></>;
 return <><small>{p.buy.venue} {clock(p.buy.sourceTime)} · {p.sell.venue} {clock(p.sell.sourceTime)}</small>
  <small>盘口时间差 {n(p.skewMs===null?null:p.skewMs/1000,2)} 秒</small>
  {p.indicativeGap!=null&&<small><strong>中间价差 {signed(p.indicativeGap,4)}%</strong> · {cex} / XYZ<br/>
   {n(p.cexMid,4)} / {n(p.dexMid,4)} U</small>}</>;
}
const time=(v:number|null|undefined)=>v?new Date(v).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}):'未知';
export function CrossVenueTable({assets,pairs,allPairs,settings,mode,showAll,onMode,onShowAll,onSelect,onHoldHours}:{assets:Security[];pairs:CrossVenuePair[];allPairs:CrossVenuePair[];settings:Settings;mode:CrossMode;showAll:boolean;onMode:(m:CrossMode)=>void;onShowAll:(show:boolean)=>void;onSelect:(p:CrossVenuePair)=>void;onHoldHours:(hours:number)=>void}){
 const [stressOnly,setStressOnly]=useState(false),[page,setPage]=useState(0),[sort,setSort]=useState('gap'),[desc,setDesc]=useState(true);
 const groups=rankCrossOpportunities(pairs,mode),qualified=groups.filter(g=>crossAssessment(g.best,mode).positive);
 const shown=groups.filter(g=>(showAll||crossAssessment(g.best,mode).positive)&&(!stressOnly||crossAssessment(g.best,mode).stressPositive)).sort((a,b)=>{const priority=sort==='gap'?0:Number(!!a.best.reasons.length)-Number(!!b.best.reasons.length);if(priority)return priority;const x=sort==='gap'?(a.best.indicativeGap==null?null:Math.abs(a.best.indicativeGap)):sort==='funding'?a.best.funding:crossValue(a.best,mode),y=sort==='gap'?(b.best.indicativeGap==null?null:Math.abs(b.best.indicativeGap)):sort==='funding'?b.best.funding:crossValue(b.best,mode);return x==null?y==null?0:1:y==null?-1:(x-y)*(desc?-1:1);});
 const pages=Math.max(1,Math.ceil(shown.length/30)),current=Math.min(page,pages-1),visible=shown.slice(current*30,(current+1)*30),lookup=new Map(allPairs.map(p=>[p.id,p]));
 return <div className="cross-monitor"><div className="cross-controls"><label>排序 <select aria-label="跨所比较排序" value={sort} onChange={e=>{setSort(e.target.value);setPage(0);}}><option value="gap">绝对中间价差</option><option value="net">所选情景净值</option><option value="funding">资金费净值</option></select></label><button className="button" onClick={()=>{setDesc(x=>!x);setPage(0);}}>{desc?'降序 ↓':'升序 ↑'}</button><label>退出假设 <select aria-label="跨所收益情景" value={mode} onChange={e=>{onMode(e.target.value as CrossMode);setPage(0);}}><option value="carry">价差不变</option><option value="convergence">假设价差收敛</option></select></label><label>持仓估算 <select aria-label="跨所持仓估算" value={settings.holdHours} onChange={e=>{onHoldHours(Number(e.target.value));setPage(0);}}>{![8,24,168,720,8760].includes(settings.holdHours)&&<option value={settings.holdHours}>{settings.holdHours} 小时</option>}<option value={8}>8 小时</option><option value={24}>1 天</option><option value={168}>7 天</option><option value={720}>30 天</option><option value={8760}>365 天 · 不复投</option></select></label><label><input type="checkbox" checked={stressOnly} onChange={e=>{setStressOnly(e.target.checked);setPage(0);}}/>收款减半后仍为正</label><button className="button" aria-pressed={showAll} onClick={()=>{onShowAll(!showAll);setPage(0);}}>{showAll?'仅看情景为正且数据通过':'显示全部比较与待核'}</button></div>
 <div className="comparison-rule">
  <strong>{qualified.length} 组预估为正 · 收款减半后 {qualified.filter(g=>crossAssessment(g.best,mode).stressPositive).length} 组仍为正</strong>
  <br/>{mode==='carry'?'价差持续时，开仓差在平仓时抵消。净收益 = 资金费 − 往返点差 − 四笔手续费 − 预留。':'假设退出价差降至 '+settings.residualBps+' bp，仅做情景测算，不触发提醒。'}
 </div>
 <div className="table-scroll"><table className="market-table cross-table"><thead><tr>
  <th>标的 / 盘口时间</th><th>多空方向 / 开仓差</th><th>即开即平 / 资金费</th>
  <th>{mode==='carry'?'价差不变':'假设收敛'} · {settings.holdHours}h 净收益</th><th>校验 / 反向比较</th>
 </tr></thead><tbody>{visible.map(g=>{
  const p=g.best,a=crossAssessment(p,mode),reverse=lookup.get(p.sell.id+'>'+p.buy.id);
  const asset=assets.find(x=>x.id===p.asset);
  return <tr key={g.key} tabIndex={0} onClick={()=>onSelect(p)} onKeyDown={e=>{if(e.key==='Enter'&&e.target===e.currentTarget)onSelect(p);}}>
   <td><strong>{p.asset} · {asset?.name}</strong><QuoteTimes pair={p}/></td>
   {a.valid?<><td>
    <strong>多 {p.buy.venue} / 空 {p.sell.venue}</strong>
    <small>买 {n(p.buyPrice,4)} · 卖 {n(p.sellPrice,4)} U</small>
    <small>开仓差 {signed(p.gapPct,4)}%</small>
    {g.priceBest&&g.priceBest.id!==p.id&&<small>反向开仓差 {signed(g.priceBest.gapPct,4)}%</small>}
   </td><td><strong>往返 {signed(p.roundTrip,3)} U</strong>
    <small>含四笔手续费 {n(p.fees,3)} U</small>
    <small>预计资金费 {cash(p.funding)}</small>
   </td><td><strong className={a.positive?'green':'red'}>{signed(a.value,3)} U</strong>
    <small>收款减半 {signed(a.stress,3)} U</small>
    <small>{a.shortfall!==null?'回本还差 '+n(a.shortfall,3)+' U':a.label}</small>
   </td><td><span className={'badge '+(a.positive?'teal':'amber')}>{mode==='convergence'?'依赖退出假设':a.positive?'预估为正':'未覆盖成本'}</span>
    {reverse&&<details onClick={e=>e.stopPropagation()}><summary>反向比较</summary>
     <small>多 {reverse.buy.venue} / 空 {reverse.sell.venue}</small>
     <small>{reverse.reasons[0]??('情景净收益 '+signed(crossValue(reverse,mode),3)+' U')}</small>
     <button className="button" onClick={()=>onSelect(reverse)}>反向明细</button>
    </details>}
   </td></>:<>
   <td>{[p.buy,p.sell].map(m=><small key={m.id}>{m.venue} · {m.quote}<br/>{n(m.bids[0]?.price,4)} / {n(m.asks[0]?.price,4)}</small>)}</td>
   <td colSpan={2}><strong>{p.buy.lastVerifiedListingAt||p.sell.lastVerifiedListingAt?'Binance 报价暂停':p.reasons[0]??'报价不完整'}</strong><small>{p.indicativeGap!=null?'中间价差可观察，开仓与收益试算暂停':'等待有效双边盘口或汇率'}</small></td>
   <td><span className="badge amber">待核验</span><small>不参与排名和提醒</small></td>
   </>}
  </tr>;
 })}</tbody></table>
 {!shown.length&&<div className="empty-state">
  <strong>{!groups.length?'当前范围内暂无已确认的双所组合':'当前筛选条件下没有符合要求的组合'}</strong>
  {groups.length>0&&<button className="button" onClick={()=>{onShowAll(true);setStressOnly(false);}}>查看全部比较与待核</button>}
 </div>}</div>
 <div className="cross-controls"><button className="button" disabled={current===0} onClick={()=>setPage(current-1)}>上一页</button><span>第 {current+1}／{pages} 页 · {shown.length} 个平台对 · 原始双向 {pairs.length} 条</span><button className="button" disabled={current>=pages-1} onClick={()=>setPage(current+1)}>下一页</button></div>
 <details className="section-details"><summary>测算假设与风险说明</summary><p className="cross-footnote">按两所等股数和中间价上下 0.5% 内可见深度测算。即开即平仅含当前往返点差与手续费，持有情景另计资金费和预留。限价订单仍需排队，所列taker成本为即时盘口保守参照，不保证挂单成交。预测余量依赖整个持仓期的资金费兑现，尚未到账，不能作为当前可承受浮亏或止损线。它是情景净收益能承受的额外损失总额，资金费、平仓价差和费用会共同消耗它，不能分别重复使用。收款减半逐腿削减收入50%，付款不减；实际收付按各所结算时点计数。未来费率与退出价格未锁定，无论持仓多久都不保证盈利。</p></details></div>;
}
export function CrossVenueDetail({pair:p,settings:s,mode}:{pair:CrossVenuePair;settings:Settings;mode:CrossMode}){
 const assessment=crossAssessment(p,mode);
 if(!assessment.valid)return <section className="panel strategy-card cross-detail">
  <div className="section-title">{p.asset} · 暂停测算</div>
  <div className="reference-direction"><QuoteTimes pair={p}/></div>
  <div className="block-reasons">{p.reasons.map(r=><span key={r}>· {r}</span>)}</div>
 </section>;
 const base=p.totalNotional!==null?p.totalNotional/2:null;
 return <section className="panel strategy-card cross-detail"><div className="section-title">{p.asset} · 收益条件与退出观察</div><div className="direction-row"><div><small>买入做多</small><strong>{p.buy.venue}</strong></div><span>→</span><div><small>卖出做空</small><strong>{p.sell.venue}</strong></div></div>
 <p>多腿目标 {n(s.budget)} U · 每腿 {n(p.shares,6)} 股 · 合计 {n(p.totalNotional)} U</p>
 <div className="cost-list">{[mode==='carry'?['往返点差（含换汇）','−'+n(p.spread,4)+' U']:['开仓差金额',signed(p.gross,4)+' U'],['四笔开平手续费','−'+n(p.fees,4)+' U'],['残差／冲击／缓冲','−'+n(p.costs.residual+p.costs.exit+p.costs.buffer,4)+' U'],['持仓期资金费净收付',signed(p.funding,4)+' U']].map(([a,b])=><div key={a}><span>{a}</span><b>{b}</b></div>)}</div>
 <div className="net-total"><span>{mode==='carry'?'价差不变':'价差收敛情景'}<small>新开仓估算，未锁定</small></span><strong className={assessment.positive?'green':''}>{signed(assessment.value,3)+' U'}</strong></div>
 <div className="reference-direction"><strong>{assessment.label}</strong><span>{assessment.positive?'预测资金费全部实现时，额外损失总余量 '+n(assessment.extraLossAllowance,4)+' U，约 '+n(assessment.extraLossPerShare,4)+' U/股。若不利价差、额外费用与资金费变化合计耗尽这份余量，当前情景将不再盈利。':assessment.shortfall!==null?'距离覆盖成本还差 '+n(assessment.shortfall,4)+' U。'+(assessment.netFundingOutflow?'当前净资金费不流入，延长持仓不能按当前费率回本。':'可检查回本时间及结算时点；当前仍不满足正收益条件。'):'先恢复有效盘口、资金费与结算时间，再评估入场。'}</span><span>这里没有实际成交与持仓记录；所显示的是此刻重新开仓的测算，不是你的持仓实时盈亏。</span></div>
 <div className="stress-view"><strong>净收益压力测试 · U</strong>
 {[['收敛',p.net,p.stressNet],['不变',p.carryNet,p.stressCarryNet]].map(([label,v,stress])=><div key={String(label)}>
 <b>{label}</b>{[v,stress].map((value,i)=>{
 const peak=Math.max(...[p.net,p.stressNet,p.carryNet,p.stressCarryNet].map(x=>Math.abs(x??0)),1e-9);
 const x=typeof value==='number'?value:null;
 return <div key={i}><span>{i?'收款减半':'原情景'}</span><span className="stress-track">{x!=null&&<i style={{width:Math.abs(x)*50/peak+'%',left:x>=0?'50%':undefined,right:x<0?'50%':undefined,background:x<0?'#b66142':'#23795d'}}/>}</span>{signed(x,4)}</div>;
 })}</div>)}</div>
 <details open><summary>盈亏平衡条件</summary><div className="reference-direction"><span>收敛 · 平仓空腿买回额减多腿卖出额须低于 {n(p.maxClosingBasis,4)} U（{n(p.maxClosingBps,2)} bp）。当前 {n(p.closingBasis,4)} U，目标 {n(p.costs.residual,4)} U。</span><span>资金费 · 净收款须高于 {n(p.neededFunding,4)} U，预计 {n(p.funding,4)} U。{p.hourly!==null&&p.hourly<=0?'当前净费率无法回本。':'估算回本 '+n(p.carryBreakEvenHours,1)+' 小时，按结算时点复核。'}</span></div></details>
 <details><summary>两腿费率、收付及手续费</summary>{([{m:p.buy,leg:p.longLeg,label:'多腿'},{m:p.sell,leg:p.shortLeg,label:'空腿'}]).map(({m,leg,label})=><div className="cross-leg" key={label}><strong>{label} {m.venue} · {m.symbol}</strong><span>原生费率 {signed(m.funding===null?null:m.funding*100,6)}%／{n(m.fundingHours,0)}h；正费率多付空收，负费率相反。</span><span>每期 {cash(leg.perSettlement)}；{s.holdHours}h内 {leg.payments??'未知'} 次，合计 {cash(leg.scheduled)}。</span><span>计费基准 {m.fundingBase==='index'?'指数价':'标记价'} {n(m.fundingBase==='index'?m.index:m.mark,6)} {m.quote}；收款按兑换bid、付款按ask。</span><span>下一结算 {time(m.fundingNext)}；费率采集 {time(m.fundingObservedAt)}。</span><span>单次 taker {n(leg.feeRate*100,4)}%（{leg.feeEstimated?'设置估计，账户费率未核':'公开规格，账户费率未核'}）；开 {n(leg.openFee,4)}＋平 {n(leg.closeFee,4)} U。</span><span>开/平 VWAP {n(leg.entry,6)}／{n(leg.exit,6)} U/股。</span></div>)}</details>
 <details><summary>退出成本与预留</summary> <p>预留基数 {n(base,4)} U；残差 {s.residualBps}bps＋退出压力 {s.exitBps}bps＋缓冲 {s.bufferBps}bps。收敛情景只扣残差目标，不再重复扣当前往返点差；资金费情景不将开仓差另计为收入。四笔手续费按当前开/反向平仓名义逐笔估算，未来平仓费用会变化。</p></details>
 {!!p.reasons.length&&<div className="block-reasons">{p.reasons.map(r=><span key={r}>· {r}</span>)}</div>}<p>费率可能反转，价差不保证收敛。两所独立计保证金，分别核对清算、ADL、交易时段和公司行动。</p>
 </section>;
}
