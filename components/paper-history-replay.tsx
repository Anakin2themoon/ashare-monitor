'use client';
import {useEffect,useState} from 'react';

import {archivedReplayCandidates,replayFundingThirtyDays} from '../scripts/funding-history/paper-cohort.mjs';
import {startVisiblePolling} from '../lib/visible-polling';
const n=(v:number|null|undefined,d=3)=>v==null?'未知':v.toLocaleString('zh-CN',{maximumFractionDigits:d});
const time=(t:number)=>new Date(t).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false});
const key=(c:{asset:string;long:string;short:string})=>c.asset+'|'+c.long+'|'+c.short;
type Candidate={asset:string;long:string;short:string;asOf:number;sources:{days:number;rank:number}[]};
export default function PaperHistoryReplay(){
 const [pool,setPool]=useState<Candidate[]>([]),[catalogStatus,setCatalogStatus]=useState('正在读取历史榜单…');
 useEffect(()=>{
  let active=true;
  async function read(){
   try{
    const r=await fetch('/api/funding/history',{cache:'no-store',signal:AbortSignal.timeout(20000)});
    if(!r.ok)throw Error('历史榜单 HTTP '+r.status);
    const catalog=await r.json() as {version:number; assets:Record<string,unknown>};
    if(catalog.version!==1||!catalog.assets)throw Error('历史榜单格式异常');
    const candidates=archivedReplayCandidates(catalog);
    if(active){setPool(candidates);setCatalogStatus(candidates.length?'':'本期归档没有符合排名条件的组合。');}
   }catch(e){if(active)setCatalogStatus('历史榜单读取失败，稍后自动重试。'+String(e));}
  }
  void read();const stop=startVisiblePolling(document,read,60000);
  return()=>{active=false;stop();};
 },[]);
 const [selected,setSelected]=useState(''),[result,setResult]=useState<any>(null),[error,setError]=useState(''),[loading,setLoading]=useState(false),chosen=pool.find(c=>key(c)===selected)??pool[0];
 useEffect(()=>{if(!chosen){setResult(null);return;}let active=true;setResult(null);setError('');const read=async()=>{setLoading(true);try{const r=await fetch('/api/funding/history?asset='+encodeURIComponent(chosen.asset),{cache:'no-store',signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error('历史接口 HTTP '+r.status);const d:any=await r.json();if(d.version!==1||d.asset!==chosen.asset||!Array.isArray(d.series))throw Error('历史响应身份异常');const replay=replayFundingThirtyDays(d.series,chosen);if(active){setResult(replay);setError('');}}catch(e){if(active)setError(e instanceof Error?e.message:'历史回放失败');}finally{if(active)setLoading(false);}};void read();const stop=startVisiblePolling(document,read,60000);return()=>{active=false;stop();};},[chosen?.asset,chosen?.long,chosen?.short,chosen?.asOf]);
 function download(){if(!result)return;const rows=[['date_utc','verified','long_rate','short_rate','rate_difference','funding_benchmark_u','cumulative_benchmark_u','net_pnl_u'],...result.daily.map((d:any)=>[new Date(d.start).toISOString(),d.verified,d.verified?d.longRate:'',d.verified?d.shortRate:'',d.difference??'',d.benchmarkU??'',d.cumulativeBenchmarkU??'',''])];const url=URL.createObjectURL(new Blob(['\uFEFF'+rows.map(r=>r.map((v:any)=>'"'+String(v).replaceAll('"','""')+'"').join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download=result.asset+'-30d-funding-review.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 return <section className="panel standalone"><div className="panel-heading"><h2>历史资金费 · 30日回放</h2><span>30日／90日各前十，按组合去重 {pool.length}组</span></div>
 {catalogStatus&&<p role="status">{catalogStatus}</p>}
 {chosen&&<><div className="history-controls"><label>回放组合 <select value={key(chosen)} onChange={e=>setSelected(e.target.value)}>{pool.map(c=><option key={key(c)} value={key(c)}>{c.asset} · 多 {c.long} / 空 {c.short} · {c.sources.map(s=>s.days+'日榜 #'+s.rank).join(' / ')}</option>)}</select></label></div>
 <h3>{chosen.asset} · 多 {chosen.long} / 空 {chosen.short} · 往前30天</h3><p>这是按当前入榜组合固定方向的<strong>事后费率基准回看</strong>，存在选样偏差。并非30天前已选中并限价成交，也不是无前视回测。各组合是独立的1万U情景，不能把它们相加当作单一账户收益。每腿固定5,000原币等值，跨USDC/USDT采用1:1情景，不复投；不等于固定股数的实际资金费现金流。</p><p>缺少同期订单簿、实际排队成交、历史费用及部分结算价格/换汇证据，因此开平仓费用、价格PnL和净PnL均为未知；不拿今天的盘口替代历史，也不向现金账本补记回放收益。</p>
 {loading&&<p>读取历史结算…</p>}{error&&<p className="red">{error}</p>}{result&&<><p>窗口 {time(result.start)} 至 {time(result.end)}（结束不含）。30日资金费名义基准 {n(result.fundingBenchmarkU)} U；固定总名义收益率 {result.simpleReturn==null?'未知':n(result.simpleReturn*100)+'%'}；成交净PnL：未知。{!result.covered&&'历史有缺口，整窗金额不能确认。'}</p><button className="button" onClick={download}>导出30日逐日核对CSV</button><div className="table-scroll"><table className="market-table"><thead><tr><th>日期（UTC）</th><th>多 / 空结算笔数</th><th>当日费率差</th><th>当日 / 累计名义基准 U</th><th>证据</th></tr></thead><tbody>{result.daily.map((d:any)=><tr key={d.at}><td>{new Date(d.start).toISOString().slice(0,10)}</td><td>{d.longCount} / {d.shortCount}</td><td>{d.difference==null?'未知':n(d.difference*100,6)+'%'}</td><td>{n(d.benchmarkU)} / {n(d.cumulativeBenchmarkU)}</td><td>{d.verified?'已核覆盖':'缺失'} · {d.fullDay?'完整日':'部分日'}</td></tr>)}</tbody></table></div></>}
 </>}
 </section>;
}
