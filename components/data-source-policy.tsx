'use client';
import {useEffect,useState} from 'react';
import {SOURCE_POLICIES} from '../scripts/data-policy.mjs';
import {startVisiblePolling} from '../lib/visible-polling';
import {validCollectorStatus,type CollectorStatus as Status} from '../lib/collector-status';
export default function DataSourcePolicy(){
 const [status,setStatus]=useState<Status|null>(null),[error,setError]=useState(''),[attempt,setAttempt]=useState(0);
 useEffect(()=>{let active=true;const controller=new AbortController();const read=async()=>{try{const r=await fetch('/api/data/status',{cache:'no-store',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(15000)])});if(!r.ok)throw Error('HTTP '+r.status);const d=await r.json();if(!validCollectorStatus(d))throw Error('采集状态接口格式异常');if(active){setStatus(d);setError('');}}catch(e){if(active){setError(e instanceof Error?e.message:'状态读取失败');}}};void read();const stop=startVisiblePolling(document,read,60000);return()=>{active=false;controller.abort();stop();};},[attempt]);
 return <section className="panel"><h2>采集器 <span>{status?'诊断 '+new Date(status.at).toLocaleTimeString('zh-CN',{timeZone:'Asia/Shanghai'}):'读取中'}</span></h2>
 {Object.values(status?.storage??{}).some(s=>s?.error)&&<div role="alert" className="error-banner">Cloudflare 持久化异常 · 临时缓存可能丢失</div>}
 {error&&<p role="alert">采集状态刷新失败（{error}）。下表保留上次诊断。<button className="button" onClick={()=>setAttempt(n=>n+1)}>重试采集状态</button></p>}

 <div className="mi-collectors">{status?.collectors.map(c=><details key={c.source}><summary>
 <b>{c.source}</b><span className={!error&&!c.error&&c.online?'green':'mi-warn'}>{error?'上次记录':c.error?'异常':c.online?'在线':'待恢复'} · {c.ageSeconds===null?'无上传':c.ageSeconds+' 秒'}</span>
 <span className="mi-track"><i style={{width:Math.min(100,Math.max(0,(c.ageSeconds??0)/90*100))+'%',background:!error&&!c.error&&c.online?'#20755e':'#d69d47'}}/></span></summary>
 <p>{c.lastUpload?new Date(c.lastUpload).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}):'尚未上传'} · {c.error??c.detail}</p></details>)}</div>
 <details className="mi-more"><summary>采集规则与请求统计 · 60 秒刷新 / 90 秒离线</summary>
 <p>进度条表示距上次上传的时间。电脑休眠或断网会中断采集，页面在后台暂停刷新。手动刷新仍受缓存和冷却限制。</p>
 <a href="https://ashare.date/api/binance/diagnostics" target="_blank" rel="noreferrer">Binance 直连诊断 ↗</a>
  <div className="table-scroll"><table className="market-table"><thead><tr><th>来源</th><th>获取方式</th><th>价格</th><th>资金费／目录</th><th>调用约束</th></tr></thead><tbody>{SOURCE_POLICIES.map(p=><tr key={p.source}><td><strong>{p.source}</strong></td><td>{p.transport}</td><td>{p.quotes}</td><td>{p.funding}</td><td>{p.rules}</td></tr>)}</tbody></table></div>
 <div className="table-scroll"><table className="market-table"><thead><tr><th>治理器／运行位置</th><th>上游请求累计</th><th>内存缓存命中</th><th>冷却</th></tr></thead><tbody>{[...(status?.localGovernors??[]).map(g=>({...g,location:'本机'})),...(status?.governors??[]).filter(Boolean).map(g=>({...g!,location:'Worker'}))].map(g=><tr key={g.location+g.provider}><td>{g.provider} · {g.location}</td><td>{g.requests}</td><td>{g.cacheHits??0}</td><td>{g.cooling?g.reason+'，至 '+new Date(g.retryAt!).toLocaleTimeString('zh-CN',{timeZone:'Asia/Shanghai'}):'未冷却'}</td></tr>)}</tbody></table></div></details></section>;
}
