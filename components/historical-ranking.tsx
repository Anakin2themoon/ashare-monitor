'use client';
import {liveRate} from '../lib/funding-comparison';
import {useState} from 'react';import {quarterRanking} from '../scripts/funding-history/quarter-ranking.mjs';import type {Security,Snapshot} from '../lib/market-types';
const pct=(n:number|null|undefined)=>n==null||!Number.isFinite(n)?'待核':(n*100).toLocaleString('zh-CN',{maximumFractionDigits:4})+'%';
const stamp=(t:number)=>new Date(t).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false});
export default function HistoricalRanking({days,assets,index,snapshot,onPick}:{days:number;assets:Security[];index:Record<string,any>;snapshot:Snapshot|null;onPick:(p:any,days:number)=>void}){
 const [mode,setMode]=useState('complete'),[desc,setDesc]=useState(true);const q=quarterRanking(assets,index,days,mode,Math.floor(Date.now()/86400000)*86400000,desc),all=q.rows;const rows=[...all].sort((a,b)=>(a.sampleApr-b.sampleApr)*(desc?-1:1));
 const peak=Math.max(1e-9,...rows.map(p=>Math.abs(p.sampleApr)));
 return <section className="history-leaders"><div className="panel-heading"><h3>{days} 日年化排行</h3><span>显示 {mode==='observation'?Math.min(10,q.observations.length):rows.length}/10只 · 按证券去重</span></div>
 <p>截至 {stamp(q.asOf)} · 完整 {q.completeSecurities} 只 · 严格达标 {q.strictSecurities} 只 · 未扣成本</p>
 <div className="history-controls"><button className={'button '+(mode==='complete'?'primary':'')} onClick={()=>setMode('complete')}>完整{days}日年化排行</button><button className={'button '+(mode==='strict'?'primary':'')} onClick={()=>setMode('strict')}>严格持续性优选</button><button className={'button '+(mode==='observation'?'primary':'')} onClick={()=>setMode('observation')}>历史不足观察</button><button className="button" onClick={()=>setDesc(x=>!x)}>{desc?'年化降序 ↓':'年化升序 ↑'}</button></div>

 {mode==='observation'?<div className="table-scroll"><table className="market-table"><thead><tr><th>证券</th><th>未入完整榜原因</th><th>缺失证据</th></tr></thead><tbody>{q.observations.slice(0,10).map((a:any)=><tr key={a.id}><td>{a.id} · {a.name}</td><td>{a.reason}</td><td>{a.missing.map((s:any)=><small key={s.venue}>{s.venue}：缺 {s.missingHours.toFixed(1)} 小时；归档 {stamp(s.archiveStart)} 至 {stamp(s.archiveEnd)}</small>)}</td></tr>)}</tbody></table><p>当前观察区共有{q.observations.length}只，展示前10只。缺失小时指未核实区间，不自动认定为上市不足；不将短历史外推成完整{days}日。</p></div>:<div className="table-scroll"><table className="market-table"><thead><tr><th>证券</th><th>样本 APR · 未扣费</th><th>正费差日</th><th>末 7 日费差</th><th>持续性</th></tr></thead><tbody>{rows.map(p=>{const w=(d:number)=>p.comparisonWindows?.find((x:any)=>x.days===d),m=snapshot?.markets.filter(x=>x.asset===p.asset&&[p.long,p.short].includes(x.venue))??[];return <tr key={p.asset}><td><button className="button" onClick={()=>onPick(p,days)}>{p.asset} · {p.name}</button><small>多 {p.long} / 空 {p.short}</small></td>
 <td><div className="rank-apr"><span><i style={{width:50*Math.abs(p.sampleApr)/peak+'%',background:p.sampleApr<0?'#b66142':'#26785e',left:p.sampleApr<0?undefined:'50%',right:p.sampleApr<0?'50%':undefined}}/></span>{pct(p.sampleApr)}</div></td>
 <td>{pct(p.positiveDayRatio)}<span className="roi-rail">{Number.isFinite(p.positiveDayRatio)&&<i style={{width:p.positiveDayRatio*100+'%'}}/>}</span></td>
 <td>{pct(p.validationDifference)}</td>
 <td><details><summary>{p.consistent&&p.sampleApr>0?'达标':'未达标'}</summary>
 <small>{p.reasons?.join(' · ')}</small><small>累计费差 {pct(p.rateDifference)} · 正周 {p.positiveWeeks}</small>
 {[30,7].map(d=><small key={d}>{d}日年化 {pct(w(d)?.difference==null?null:w(d).difference/2*365/d)}</small>)}
 {m.map(x=><small key={x.venue}>{x.venue} · {liveRate(x,Date.now())?pct(x.funding)+' / '+x.fundingHours+'h':'暂无有效预估'}</small>)}
 {!m.length&&'当前费率待核'}</details></td></tr>;})}</tbody></table>{!rows.length&&<p role="status">{mode==='strict'&&q.completeSecurities?`有${q.completeSecurities}只可计算历史年化，但没有通过严格持续性门槛；可切换完整排行。`:`当前没有完整覆盖${days}日且训练区间可核的证券。请查看历史不足观察及源覆盖计数，缺失不当作收益为0。`}</p>}</div>}
 </section>;
}
