'use client';
import {useEffect,useState} from 'react';
import {SOURCE_POLICIES} from '../scripts/data-policy.mjs';
import {startVisiblePolling} from '../lib/visible-polling';
type Status={at:number;collectors:{source:string;ageSeconds:number|null;online:boolean;detail:string;error:string|null}[];localGovernors:({provider:string;requests:number;cacheHits?:number;cooling:boolean;reason?:string;retryAt?:number})[];governors:({provider:string;requests:number;cacheHits:number;cooling:boolean;reason?:string;retryAt?:number}|null)[]};
export default function DataSourcePolicy(){
 const [status,setStatus]=useState<Status|null>(null),[error,setError]=useState('');
 useEffect(()=>{let active=true;const read=async()=>{try{const r=await fetch('/api/data/status',{cache:'no-store',signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error('HTTP '+r.status);const d=await r.json() as Status;if(active){setStatus(d);setError('');}}catch(e){if(active)setError(e instanceof Error?e.message:'状态读取失败');}};void read();const stop=startVisiblePolling(document,read,60000);return()=>{active=false;stop();};},[]);
 return <div className="explainer"><h3>采集与刷新策略</h3><p>页面每30秒读取共享快照；后台标签暂停自动采样，回到页面补读一次。手动刷新仍遵守共享缓存与上游冷却，不会强行重试交易所。各价格、资金费和汇率保留自己的源时间，过期时停止作为有效组合。正股休市保留最近成交参考。</p>
 <div className="table-scroll"><table className="market-table"><thead><tr><th>来源</th><th>获取方式</th><th>价格</th><th>资金费／目录</th><th>调用约束</th></tr></thead><tbody>{SOURCE_POLICIES.map(p=><tr key={p.source}><td><strong>{p.source}</strong></td><td>{p.transport}</td><td>{p.quotes}</td><td>{p.funding}</td><td>{p.rules}</td></tr>)}</tbody></table></div>
 <h3>采集器最近状态</h3><p>此表只读存储和诊断计数，不调用行情上游。上传在线不代表所有证券、目录或资金费均有效；请同时检查下方逐市场源时间。</p>{error&&<p role="alert">状态暂不可用：{error}；未将历史状态当作当前正常。</p>}
 <div className="table-scroll"><table className="market-table"><thead><tr><th>采集器</th><th>在线情况</th><th>年龄</th><th>说明</th></tr></thead><tbody>{status?.collectors.map(c=><tr key={c.source}><td>{c.source}</td><td>{c.online?'上传在线':'待恢复 / 过期'}</td><td>{c.ageSeconds===null?'缺失':c.ageSeconds+'秒'}</td><td>{c.error??c.detail}</td></tr>)}</tbody></table></div>
 <p>{status?'诊断采样：'+new Date(status.at).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}):'正在读取采集器状态'}。Binance／Bitget 的实际上游请求由本机采集器发起；本机诊断随采集批次上传，Worker计数单独列出。</p>
 <div className="table-scroll"><table className="market-table"><thead><tr><th>治理器／运行位置</th><th>上游请求累计</th><th>内存缓存命中</th><th>冷却</th></tr></thead><tbody>{[...(status?.localGovernors??[]).map(g=>({...g,location:'本机'})),...(status?.governors??[]).filter(Boolean).map(g=>({...g!,location:'Worker'}))].map(g=><tr key={g.location+g.provider}><td>{g.provider} · {g.location}</td><td>{g.requests}</td><td>{g.cacheHits??0}</td><td>{g.cooling?g.reason+'，至 '+new Date(g.retryAt!).toLocaleTimeString('zh-CN',{timeZone:'Asia/Shanghai'}):'未冷却'}</td></tr>)}</tbody></table></div></div>;
}
