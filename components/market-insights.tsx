'use client';
import {useState} from 'react';
import {ExternalLink, Search} from 'lucide-react';
import type {Snapshot,Security} from '../lib/market-types';
import {DATA_POLICY} from '../scripts/data-policy.mjs';
import {fxHealth,marketDataStatus} from '../lib/market-data-status';
import DataSourcePolicy from './data-source-policy';
import './market-insights.css';

const time=(ts:number|null)=>ts?new Date(ts).toLocaleTimeString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}):'—';
const percent=(n:number,total:number)=>total?Math.round(n*100/total)+'%':'—';
function Distribution({groups}:{groups:[string,number,string][]}){

 return <div className="mi-chart">
  <div className="mi-track" aria-hidden="true">{groups.map(([label,value,color])=><i key={label} style={{background:color,flex:value}}/>)}</div>
  <div className="mi-legend">{groups.map(([label,value,color])=><span key={label}><i style={{background:color}}/>{label} <b>{value}</b></span>)}</div>
 </div>;
}
const green='#20755e',gold='#d69d47',gray='#a2b0a5';
function Query({query,setQuery}:{query:string,setQuery:(s:string)=>void}){
 return <label className="mi-search"><Search size={15}/><input type="search" placeholder="名称、代码或平台" aria-label="名称、代码或平台" value={query} onChange={e=>setQuery(e.target.value)}/></label>;
}
export function HealthView({snapshot,now,ttl:configuredTtl}:{snapshot:Snapshot|null,now:number,ttl:number}){
 const [issues,setIssues]=useState(false),[query,setQuery]=useState('');
 const ttl=Math.min(configuredTtl,DATA_POLICY.quoteTtlMs/1000);
 const sources=snapshot?.health??[],ok=sources.filter(s=>s.ok).length;
 const max=Math.max(1,...sources.map(s=>s.elapsedMs));
 const rows=(snapshot?.markets??[]).map(m=>{
  const state=m.status==='unavailable'&&m.venue==='Binance'&&m.lastVerifiedListingAt?'Binance 报价暂停':
   m.sourceTime&&m.sourceTime>now?'源时钟异常':marketDataStatus(m,now,ttl);
  return {m,state,bad:state!=='有效快照'};
 });
 const good=rows.filter(r=>!r.bad).length;
 const stale=rows.filter(r=>r.state==='盘口过期').length;
 const shown=rows.filter(({m,bad})=>(!issues||bad)&&[m.asset,m.symbol,m.venue,snapshot?.assets.find(a=>a.id===m.asset)?.name].join(' ').toLowerCase().includes(query.trim().toLowerCase())).sort((a,b)=>Number(b.bad)-Number(a.bad));
 const fx=snapshot?.fx;
 return <div className="mi">
  <div className="mi-grid">
   <section className="panel"><h2>行情源响应 <span>{snapshot?ok+' / '+sources.length+' 请求通过':'读取中'}</span></h2>
    {sources.slice().sort((a,b)=>Number(a.ok)-Number(b.ok)||b.elapsedMs-a.elapsedMs).map(h=><details className="mi-source" key={h.source}>
     <summary><span className={h.ok?'':'mi-warn'}>{h.ok?'':'异常 · '}{h.source}</span><span className="mi-track"><i style={{width:h.elapsedMs/max*100+'%',background:h.ok?green:gold}}/></span><b>{h.elapsedMs} ms</b></summary>
     <p>{h.source==='USDC/USDT'?fxHealth(fx??null,now):h.detail}</p></details>)}
    {!sources.length&&<p>等待行情源响应</p>}
   </section>
   <section className="panel"><h2>有效盘口 <span>{snapshot?.region==='US'?'美股':'A股 / 港股'} · 快照 {time(snapshot?.at??null)}</span></h2>
    <strong className="mi-number">{percent(good,rows.length)}</strong>
    <Distribution groups={[[ '有效',good,green],['过期',stale,gold],['待核或缺失',rows.length-good-stale,gray]]}/>
    <div className="mi-caption">盘口有效期 {ttl} 秒 · 跨所时差上限 5 秒</div>
    <div className="mi-caption">USDC / USDT · {snapshot?fxHealth(fx??null,now):'读取中'}
    {fx&&<small className="mi-fx-meta">{fx.source} · {fx.bid.toFixed(5)} / {fx.ask.toFixed(5)} · {fx.referenceOnly?'接收':'源时间'} {time(fx.referenceOnly?fx.receivedAt:fx.sourceTime)}</small>}</div>
   </section>
  </div>
  <DataSourcePolicy now={now}/>
  <section className="panel"><h2>市场明细 <span>{shown.length} / {rows.length}</span></h2>
   <div className="mi-tools"><Query query={query} setQuery={setQuery}/><button className="button" aria-pressed={issues} onClick={()=>setIssues(!issues)}>只看异常 · {rows.length-good}</button></div>
   <div className="table-scroll"><table className="market-table"><thead><tr><th>平台 / 合约</th><th>源时间</th><th>距今</th><th>盘口状态</th></tr></thead>
    <tbody>{shown.map(({m,bad,state})=><tr key={m.id}><td>{m.venue}<small>{m.symbol}</small></td><td>{time(m.sourceTime)}</td><td>{m.sourceTime&&m.sourceTime<=now?Math.round((now-m.sourceTime)/1000)+' 秒':'—'}</td><td className={bad?'mi-warn':'green'}>{state}{m.error&&!m.lastVerifiedListingAt&&<small>{m.error}</small>}</td></tr>)}</tbody></table>
    {!shown.length&&<p>{!snapshot?'正在获取快照':'无匹配市场'}</p>}</div>
   <p>盘口状态仅反映数据质量，账户权限、交易限额和可成交深度需另核。</p>
  </section>
 </div>;
}

export function RegistryView({snapshot,assets,cashLabel,isUS}:{snapshot:Snapshot|null,assets:Security[],cashLabel:string,isUS:boolean}){
 const [query,setQuery]=useState(''),[filter,setFilter]=useState('全部');
 const rows=assets.map(a=>({a,ms:snapshot?.markets.filter(m=>m.asset===a.id)??[]}));
 const count=(n:number)=>rows.filter(r=>new Set(r.ms.map(m=>m.venue)).size===n).length;
 const zero=count(0),one=count(1),multi=rows.length-one-zero;
 const shown=rows.filter(({a,ms})=>[a.id,a.name,a.code,a.sector,...ms.flatMap(m=>[m.venue,m.symbol])].join(' ').toLowerCase().includes(query.trim().toLowerCase())&&
  (filter==='全部'||(filter==='多平台'?new Set(ms.map(m=>m.venue)).size>1:filter==='待核'?ms.some(m=>m.mapping==='pending'):!ms.length)));
 return <div className="mi"><section className="panel">
  <h2>{cashLabel}合约覆盖 <span>{rows.length} 只证券</span></h2>
  <Distribution groups={[[ '多平台',multi,green],['单平台',one,gold],['未登记合约',zero,gray]]}/>
  <div className="mi-tools"><Query query={query} setQuery={setQuery}/>{['全部','多平台','待核','无合约'].map(label=><button key={label} className="button" aria-pressed={filter===label} onClick={()=>setFilter(label)}>{label}</button>)}<span>{shown.length} 只</span></div>
  <div className="table-scroll"><table className="market-table"><thead><tr><th>证券 / 代码</th><th>板块</th><th>合约与来源 ↗</th></tr></thead><tbody>
   {shown.map(({a,ms})=><tr key={a.id}><td><strong>{a.name}</strong><small>{a.code}{a.id!==a.code?' · '+a.id:''}</small></td><td>{a.sector}{a.notes&&<details><summary>备注</summary><p>{a.notes}</p></details>}</td>
   <td><div className="mi-links">{ms.map(m=><a key={m.id} href={m.evidence} target="_blank" rel="noreferrer">{m.venue} · {m.symbol}{m.mapping==='pending'&&<b className="mi-warn">待核</b>}<ExternalLink size={12}/></a>)}{!ms.length&&'—'}</div></td></tr>)}
  </tbody></table>{!shown.length&&<p>{!snapshot?'正在读取证券目录':'无匹配标的'}</p>}</div>
  <p>{isUS?'普通股与 ADS 分开映射。':'按上市地、代码和股份类别映射。'}平台数量按登记合约统计，含待核映射。</p>
 </section></div>;
}
