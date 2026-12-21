'use client';
import {useEffect,useState} from 'react';
import {DATA_POLICY,SOURCE_POLICIES} from '../scripts/data-policy.mjs';
import {startVisiblePolling} from '../lib/visible-polling';
import {collectorState,dependentFeedState,validCollectorStatus,type CollectorStatus as Status} from '../lib/collector-status';

const dateTime=(ms?:number|null)=>ms?new Date(ms).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}):'—';
function ageLabel(ms: number|null, now: number) {
 if(!ms)return '—';
 const seconds=Math.max(0,Math.floor((now-ms)/1000));
 if(seconds<60)return seconds+' 秒';
 if(seconds<3600)return Math.floor(seconds/60)+' 分钟';
 if(seconds<86400)return Math.floor(seconds/3600)+' 小时 '+Math.floor(seconds%3600/60)+' 分';
 return Math.floor(seconds/86400)+' 天 '+Math.floor(seconds%86400/3600)+' 小时';
}

export default function DataSourcePolicy({now}:{now:number}){
 const [status,setStatus]=useState<Status|null>(null),[error,setError]=useState(''),[attempt,setAttempt]=useState(0);
 useEffect(()=>{let active=true;const controller=new AbortController();const read=async()=>{try{const r=await fetch('/api/data/status',{cache:'no-store',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(15000)])});if(!r.ok)throw Error('HTTP '+r.status);const d=await r.json();if(!validCollectorStatus(d))throw Error('采集状态接口格式异常');if(active){setStatus(d);setError('');}}catch(e){if(active){setError(e instanceof Error?e.message:'状态读取失败');}}};void read();const stop=startVisiblePolling(document,read,60000);return()=>{active=false;controller.abort();stop();};},[attempt]);

 const asOf=error&&status?status.at:Math.max(now,status?.at??0);
 const governors=[...(status?.localGovernors??[]).map(g=>({...g,location:'本机 · 最近成功上传'})),
  ...(status?.governors??[]).filter(g=>g&&g.provider!=='binance').map(g=>({...g!,location:'Worker'}))];
 return <section className="panel">
  <h2>采集链路 <span>{status?'北京 '+dateTime(status.at):error?'读取失败':'读取中'}</span></h2>
  {Object.values(status?.storage??{}).some(s=>s?.error)&&<div role="alert" className="error-banner">Cloudflare 持久化异常 · 临时缓存可能丢失</div>}
  {error&&<p role="alert">采集状态刷新失败（{error}）。{status?'显示上次诊断。':''}<button className="button" onClick={()=>setAttempt(n=>n+1)}>重试采集状态</button></p>}
  <div className="mi-collectors">
   {status?.collectors.map(c=>{
    const state=collectorState(c,asOf,!!error);
    const good=state==='上传正常';
    const age=c.lastUpload?Math.min(100,Math.max(0,(asOf-c.lastUpload)/DATA_POLICY.collectorTtlMs*100)):0;
    return <div className="mi-health-card" key={c.source}>
     <div className="mi-health-heading"><strong>{c.source}</strong><span className={good?'green':'mi-warn'}>{state}</span></div>
     <dl className="mi-health-times">
      <div><dt>最近成功上传</dt><dd>{dateTime(c.lastUpload)}</dd></div>
      <div><dt>快照年龄</dt><dd>{ageLabel(c.lastUpload,asOf)}</dd></div>
      {!!c.lastFailure&&<div><dt>最近故障上报</dt><dd>{dateTime(c.lastFailure)}</dd></div>}
      {!!c.retryAt&&<div><dt>计划重试</dt><dd>{dateTime(c.retryAt)}</dd></div>}
     </dl>
     <span className="mi-track" aria-hidden="true"><i style={{width:age+'%',background:good?'#20755e':'#d69d47'}}/></span>
     <p>{state==='访问受限 · HTTP 451'?'旧盘口已停用。':c.error??c.detail}</p>
    </div>;
   })}
  </div>
  {!!status?.dependentFeeds?.length&&<div className="mi-health-dependencies" aria-label="下游快照">
   {status.dependentFeeds.map(feed=>{
    const state=dependentFeedState(feed,asOf);
    return <div key={feed.source}><strong>{feed.source}</strong><span className={!error&&state==='快照已更新'?'green':'mi-warn'}>{error?'上次记录 · ':''}{state}</span><small>最近快照 {dateTime(feed.lastUpload)}</small></div>;
   })}
  </div>}
  <details className="mi-more">
   <summary>采集规则及历史请求统计</summary>
   <p>页面可见时每分钟刷新。超过 90 秒未上传则标为过期。历史请求统计以记录时间为准。</p>
  <div className="table-scroll"><table className="market-table"><thead><tr><th>来源</th><th>获取方式</th><th>价格</th><th>资金费／目录</th><th>调用约束</th></tr></thead><tbody>{SOURCE_POLICIES.map(p=><tr key={p.source}><td><strong>{p.source}</strong></td><td>{p.transport}</td><td>{p.quotes}</td><td>{p.funding}</td><td>{p.rules}</td></tr>)}</tbody></table></div>

   <div className="table-scroll"><table className="market-table">
    <thead><tr><th>治理器 / 位置</th><th>请求累计</th><th>缓存命中</th><th>最近记录</th></tr></thead>
    <tbody>{governors.map(g=><tr key={g.location+g.provider}><td>{g.provider} · {g.location}</td><td>{g.requests}</td><td>{g.cacheHits??0}</td><td>{dateTime(g.lastStart)}</td></tr>)}</tbody>
   </table></div>
  </details>
 </section>;
}
