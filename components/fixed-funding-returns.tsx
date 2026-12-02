'use client';
import SectionDetails from './section-details';
import {useEffect,useMemo,useState} from 'react';
import {ResponsiveContainer,LineChart,Line,XAxis,YAxis,Tooltip,CartesianGrid,ReferenceLine,Legend} from 'recharts';
import {fixedFundingReturns} from '../scripts/funding-history/fixed-returns.mjs';
import {fundingRateOverview,currentPairRates} from '../scripts/funding-history/rate-overview.mjs';
import {startVisiblePolling} from '../lib/visible-polling';
import {fundingDirectory,selectedCommonAsset} from '../scripts/funding-history/common-return-assets.mjs';
import {SECURITIES,US_SECURITIES} from '../lib/registry';
const names:Record<string,string>=Object.fromEntries([...SECURITIES,...US_SECURITIES].map(a=>[a.id,a.name]));
const n=(v:number|null|undefined)=>v==null||!Number.isFinite(v)?'待核':v.toLocaleString('zh-CN',{maximumFractionDigits:4});
const pct=(v:number|null|undefined)=>v==null?'待核':n(v*100)+'%';
const stamp=(t:number|null|undefined)=>t?new Date(t).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}):'待核';
function Rate({r}:{r:any}){return <>{pct(r.rate)} / {r.hours?n(r.hours)+'h':'周期待核'}{!r.fresh&&<small className="red">缺失／过期</small>}<details><summary>时效</summary><small>{r.kind}</small><small>采集 {stamp(r.observedAt)}</small><small>下一时刻 {stamp(r.nextAt)}</small></details></>;}
function HistoryDetail({r}:{r:any}){return <>{r.apr==null?'覆盖不足／归档截止不同':pct(r.apr)}<details><summary>费率构成</summary><small>Binance历史单平台年化 {pct(r.binanceApr)}</small><small>trade.xyz历史单平台年化 {pct(r.xyzApr)}</small><small>累计差额（trade.xyz−Binance）{r.difference==null?'待核':n(r.difference*100)+' 个百分点'}</small><small>{r.difference==null?'历史待核':r.difference>0?'trade.xyz累计费率较高':r.difference<0?'Binance累计费率较高':'两平台累计费率持平'}</small><small>窗口 {stamp(r.raw?.start)} 至 {stamp(r.raw?.end)}</small></details></>;}
export default function FixedFundingReturns(){
 const [matches,setMatches]=useState<any[]>([]),[matchingError,setMatchingError]=useState(''),[search,setSearch]=useState(''),[requested,setRequested]=useState('CXMT'),[history,setHistory]=useState<any>(null),[historyError,setHistoryError]=useState(''),[loading,setLoading]=useState(false),[days,setDays]=useState(30),[fetchedAt,setFetchedAt]=useState(0);
 const [catalog,setCatalog]=useState<any>(null),[sources,setSources]=useState<any>({}),[rankDays,setRankDays]=useState(7),[rankDesc,setRankDesc]=useState(true),[positiveOnly,setPositiveOnly]=useState(false);
 const [page,setPage]=useState(0),[detailOpen,setDetailOpen]=useState(false);
 const asset=selectedCommonAsset(matches,requested);
 useEffect(()=>{
  let active=true;
  async function read(){
   const paths=['/api/binance/snapshot','/api/venues/snapshot','/api/funding/history'];
   const [binance,venues,archive]=await Promise.all(paths.map(async path=>{
    try{const r=await fetch(path,{cache:'no-store',signal:AbortSignal.timeout(20000)});return r.ok?await r.json():null;}catch{return null;}
   }));
   if(!active)return;
   const catalog=(archive as {version?:number}|null)?.version===1?archive:null;
   const {rows,archived}=fundingDirectory(binance,venues,catalog,names);
   setMatches(rows);setSources({binance,venues});setCatalog(catalog);
   setMatchingError(!catalog?'历史目录读取失败，等待刷新。':archived?'显示双平台历史归档标的。实时上市状态待核，当前费率按平台分别校验。':'');
  }
  void read();const stop=startVisiblePolling(document,read,60000);
  return()=>{active=false;stop();};
 },[]);
 useEffect(()=>{if(!asset||!detailOpen){setHistory(null);return;}let active=true;setHistory(null);setHistoryError('');setLoading(true);const read=async()=>{try{const r=await fetch('/api/funding/history?asset='+encodeURIComponent(asset),{cache:'no-store',signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error('历史HTTP '+r.status);const d:any=await r.json();if(d.version!==1||d.asset!==asset||!Array.isArray(d.series))throw Error('历史身份不匹配');fixedFundingReturns(d.series,asset);if(active){setHistory(d);setHistoryError('');setFetchedAt(Date.now());}}catch(e){if(active)setHistoryError(String(e));}finally{if(active)setLoading(false);}};void read();const stop=startVisiblePolling(document,read,60000);return()=>{active=false;stop();};},[asset,detailOpen]);
 const rows=useMemo(()=>!asset||history?.asset!==asset?[]:fixedFundingReturns(history.series,asset,null,[7,30,60,90]),[history,asset]);
 const chosen=rows.find(r=>r.days===days);
 const filtered=matches.filter(m=>(m.asset+' '+m.name).toLowerCase().includes(search.toLowerCase()));
 const overview=fundingRateOverview(matches,catalog,sources.binance,sources.venues,{days:rankDays,desc:rankDesc,positiveOnly});
 const tableRows=overview.rows.filter((m:any)=>(m.asset+' '+m.name).toLowerCase().includes(search.toLowerCase())),pages=Math.max(1,Math.ceil(tableRows.length/10)),currentPage=Math.min(page,pages-1);
 const rates=currentPairRates(asset,sources.binance,sources.venues);
 const focus=rows.filter(r=>r.days===7||r.days===30).map(r=>r.direction);
 const reversed=focus.length===2&&focus.every(r=>r?.bestLong)&&focus[0]?.bestLong!==focus[1]?.bestLong;
 const points=chosen?.points.map(p=>({...p,differencePercent:p.value==null?null:p.value*100,reversePercent:p.value==null?null:-p.value*100}))??[];
 return <section className="panel standalone"><div className="panel-heading"><h2>Binance × trade.xyz 共有标的 · 资金费率与年化</h2><span>每分钟读取</span></div>
 <p className="compact-note">7日／30日单利年化APR · 当前费率保留原生周期 · 费前参考</p>
 <SectionDetails title="计算口径与数据时效"> <p>每个标的直接比较7日、30日历史年化费差与两平台当前原生资金费率。按不复投口径展示单利年化 APR，非复利APY；年化不是该窗口实际收益，也不是未来收益预测。</p>
 <p>年化费差＝|trade.xyz累计普通结算费率−Binance累计普通结算费率|÷2×365÷窗口天数。÷2表示两平台等权归一，不依赖任何开仓金额或数量；属于费前年化差异，不是成交净收益。各平台自身年化及带正负号的累计差额可展开查看。</p>
</SectionDetails>
 <div className="history-controls"><input aria-label="搜索共有标的" placeholder="Ticker / 公司名称" value={search} onChange={e=>{setSearch(e.target.value);setPage(0);}}/>{[7,30].map(d=><button key={d} className={'button '+(rankDays===d?'primary':'')} onClick={()=>{setRankDays(d);setPage(0);}}>按{d}日年化排序</button>)}<button className="button" onClick={()=>{setRankDesc(x=>!x);setPage(0);}}>{rankDesc?'降序 ↓':'升序 ↑'}</button><label><input type="checkbox" checked={positiveOnly} onChange={e=>{setPositiveOnly(e.target.checked);setPage(0);}}/>仅看所选窗口年化差异大于0</label></div>
 {matchingError&&<p className="red">{matchingError}</p>}
 <p className="compact-note">{matches.length}只共有标的 · 历史截止 {stamp(overview.cutoff)} · 缺口／不同截止标为待核</p>
 <div className="table-scroll"><table className="market-table"><thead><tr><th>标的</th><th>7日历史年化费差 APR</th><th>30日历史年化费差 APR</th><th>Binance当前资金费率／周期</th><th>trade.xyz当前资金费率／周期</th></tr></thead><tbody>{tableRows.slice(currentPage*10,(currentPage+1)*10).map((m:any)=><tr key={m.asset}><td><button className={'button '+(asset===m.asset?'primary':'')}  onClick={()=>{setRequested(m.asset);setDetailOpen(true);}}>{m.asset} · {m.name}</button></td><td><HistoryDetail r={m.week}/></td><td><HistoryDetail r={m.month}/></td><td><Rate r={m.rates.binance}/></td><td><Rate r={m.rates.xyz}/></td></tr>)}</tbody></table>{!tableRows.length&&<p>暂无符合搜索与筛选条件的记录，未将缺失数据当作0。</p>}</div>
 <div className="compact-pagination"><span>{tableRows.length}只 · 每页10只</span><button className="button" disabled={currentPage===0} onClick={()=>setPage(currentPage-1)}>上一页</button><span>{currentPage+1} / {pages}</span><button className="button" disabled={currentPage>=pages-1} onClick={()=>setPage(currentPage+1)}>下一页</button></div>
 <details className="section-details" open={detailOpen} onToggle={e=>setDetailOpen(e.currentTarget.open)}><summary>{asset} · 历史构成与费差曲线</summary><div className="section-details-body">
 <div className="panel-heading"><h3>{names[asset]??asset} {asset} · 年化与当前费率详情</h3></div>
 <div className="funding-examples">{focus.map(r=>r&&<article key={r.days}><h4>{r.days}日历史年化费差 APR</h4><strong>{pct(r.bestApr)}</strong><p>Binance历史年化 {pct(r.binanceRate==null?null:r.binanceRate*365/r.days)}</p><p>trade.xyz历史年化 {pct(r.xyzRate==null?null:r.xyzRate*365/r.days)}</p><small>累计差额 {r.difference==null?'待核':n(r.difference*100)+' 个百分点（trade.xyz−Binance）'}</small><small>{!r.complete?'历史覆盖不足':r.difference===0?'累计费率持平':(r.difference??0)>0?'trade.xyz累计费率较高':'Binance累计费率较高'}</small><small>{stamp(r.start)} 至 {stamp(r.end)}（结束不含）</small><button className="button" onClick={()=>setDays(r.days)}>查看{r.days}日费差曲线</button></article>)}</div>
 {reversed&&<p>7日与30日累计费率较高的平台不同，短期与月度费差结构相反；正的绝对年化差异不代表同一结构持续成立。</p>}
 <div className="table-scroll"><table className="market-table"><thead><tr><th>平台</th><th>当前原生资金费率</th><th>周期／时刻／状态</th></tr></thead><tbody>{[{name:'Binance',r:rates.binance},{name:'trade.xyz',r:rates.xyz}].map(({name,r})=><tr key={name}><td>{name}</td><td>{pct(r.rate)}</td><td>{r.hours?n(r.hours)+'h':'周期待核'} · 下一时刻 {stamp(r.nextAt)}<small>{r.kind}；{r.fresh?'时间有效':'缺失／过期'}</small><small>采集 {stamp(r.observedAt)}</small></td></tr>)}</tbody></table></div>
 <p>当前原生费率保留正负号和结算周期；1小时值与8小时值不能直接相减。trade.xyz当前值为运行估计，下一时刻按规则推导；预估不等于最终结算费率。</p>
 <div className="history-controls">{[7,30,60,90].map(d=><button key={d} className={'button '+(days===d?'primary':'')} onClick={()=>setDays(d)}>{d}日曲线</button>)}</div>
 {loading&&<p>{asset}：正在读取归档。</p>}{historyError&&<p className="red">{historyError}；历史未就绪，不生成虚构曲线。</p>}
 {chosen&&<><p>累计原生费率差曲线（百分点），窗口 {stamp(chosen.start)} 至 {stamp(chosen.end)}；归档更新 {stamp(chosen.updatedAt)}，最近读取 {stamp(fetchedAt)}。{chosen.complete?'整窗覆盖已核。':'覆盖不足，缺口断线，各核实区段独立归零，不拼成整窗收益。'}</p>
 {!points.length?<p>暂无共同核实区段，无法绘图。</p>:<div style={{height:340,minWidth:0}} role="img" aria-label={`${asset}${days}日累计费率差百分点曲线`}><ResponsiveContainer width="100%" height="100%"><LineChart data={points} margin={{top:12,left:18,right:25,bottom:8}}><CartesianGrid strokeDasharray="3 3"/><XAxis type="number" dataKey="at" domain={[chosen.start,chosen.end]} tickFormatter={t=>new Date(Number(t)+8*3600000).toISOString().slice(5,10)} minTickGap={50}/><YAxis tickFormatter={v=>n(Number(v))+'pp'} width={90}/><Tooltip formatter={(v:any,name:any)=>[v==null?'缺失':n(Number(v))+' 个百分点',name]} labelFormatter={(t:any)=>stamp(Number(t))}/><Legend/><ReferenceLine y={0} stroke="#999"/><Line type="stepAfter" dataKey="differencePercent" name="trade.xyz − Binance" stroke="#23836d" dot={false} connectNulls={false} isAnimationActive={false}/><Line type="stepAfter" dataKey="reversePercent" name="Binance − trade.xyz" stroke="#9363ae" dot={false} connectNulls={false} isAnimationActive={false}/></LineChart></ResponsiveContainer></div>}</>}
 </div></details>
 </section>;
}
