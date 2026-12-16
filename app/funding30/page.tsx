'use client';
import {useEffect, useState} from 'react';
import {ResponsiveContainer, LineChart, Line, CartesianGrid, XAxis, YAxis, Tooltip, ReferenceLine} from 'recharts';
import {tickerMonth} from '../../scripts/funding-history/ticker-month.mjs';
import FundingCumulativeCurve from '../../components/funding-cumulative-curve';

type Series = {asset:string; venue:string; symbol:string; mapping:string; unitVerified:boolean; updatedAt:number; events:{at:number;rate:number;kind:string}[]; coverage:{start:number;end:number;verified:boolean}[]};
type Market = {series:Series; month:ReturnType<typeof tickerMonth>};
const pct = (n:number|null) => n===null?'待核':(100*n).toLocaleString('zh-CN',{maximumFractionDigits:5})+'%';
const day = (n:number) => new Date(n).toISOString().slice(0,10);

function Detail({markets}:{markets:Market[]}) {
  const [venue,setVenue]=useState(''), [other,setOther]=useState('');
  const current=markets.find(m=>m.series.venue===venue)??markets[0];
  if (!current) return <p>该标的尚无平台结算历史。</p>;
  const {series,month}=current;
  const peers=markets.filter(m=>m.series.venue!==series.venue && m.series.mapping==='verified' && m.series.unitVerified);
  const peer=peers.find(m=>m.series.venue===other);
  return <>
    <p>{day(month.start)} 至 {month.days[29].date} · 最近 30 个已结束的 UTC 自然日</p>
    <div className="history-controls"><label>查看平台 <select value={series.venue} onChange={e=>{setVenue(e.target.value);setOther('');}}>{markets.map(m=><option key={m.series.venue}>{m.series.venue}</option>)}</select></label></div>
    <h2>{series.venue} · {series.symbol}</h2>
    <div className="roi-facts"><span>完整日<b>{month.complete} / 30</b></span><span>累计费率<b>{pct(month.total)}</b></span><span>单利 APR<b>{pct(month.apr)}</b></span></div>
    <p>正值为空头收款 · 缺失日留空，暂停年化</p>
    <div style={{height:280}} aria-label="每日已结算资金费率"><ResponsiveContainer width="100%" height="100%"><LineChart data={month.days} margin={{left:14,right:20,top:12}}><CartesianGrid strokeDasharray="3 3"/><XAxis dataKey="date" tickFormatter={s=>s.slice(5)} minTickGap={25}/><YAxis width={84} tickFormatter={pct}/><Tooltip formatter={v=>[pct(Number(v)),'当日费率']}/><ReferenceLine y={0} stroke="#869482"/><Line dataKey="rate" name="每日资金费率" stroke="#28765b" strokeWidth={2} dot={{r:2}} connectNulls={false} isAnimationActive={false}/></LineChart></ResponsiveContainer></div>
    <details><summary>查看逐日结算明细</summary><div className="table-scroll"><table className="market-table"><thead><tr><th>日期 UTC</th><th>普通结算笔数</th><th>当日费率</th></tr></thead><tbody>{month.days.map(d=><tr key={d.date}><td>{d.date}</td><td>{d.count??'待核'}</td><td>{pct(d.rate)}</td></tr>)}</tbody></table></div></details>
    {series.mapping==='verified' && series.unitVerified && peers.length>0 && <div className="history-controls"><label>跨所累计费差 · 多 {series.venue}，空 <select value={peer?.series.venue??''} onChange={e=>setOther(e.target.value)}><option value="">选择对照平台</option>{peers.map(m=><option key={m.series.venue}>{m.series.venue}</option>)}</select></label></div>}
    {peer && <FundingCumulativeCurve long={series} short={peer.series} start={month.start} end={month.end} offset={0}/>}
  </>;
}

export default function FundingMonthPage(){
  const [asset,setAsset]=useState<string|null>(null),[tickers,setTickers]=useState<string[]>([]),[markets,setMarkets]=useState<Market[]>([]);
  const [search,setSearch]=useState(''),[error,setError]=useState(''),[loading,setLoading]=useState(true),[attempt,retry]=useState(0);
  useEffect(()=>setAsset(new URLSearchParams(location.search).get('asset')?.trim().toUpperCase()??''),[]);
  useEffect(()=>{
    if(asset===null)return;
    const controller=new AbortController();
    async function read(){
      setLoading(true);setError('');
      try{
        const r=await fetch('/api/funding/history'+(asset?'?asset='+encodeURIComponent(asset):''),{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(30000)]),cache:'no-store'});
        if(!r.ok)throw Error('HTTP '+r.status);
        const data=await r.json() as {version?:number; asset?:string; series?:Series[]; assets?:Record<string,unknown>};
        if(data.version!==1)throw Error('历史数据版本异常');
        if(asset){
          if(data.asset!==asset || !Array.isArray(data.series))throw Error('标的历史数据异常');
          const now=Date.now();
          const rows=(data.series as Series[]).filter(s=>s.asset===asset).map(series=>({series,month:tickerMonth(series,now)})).sort((a,b)=>b.month.complete-a.month.complete||a.series.venue.localeCompare(b.series.venue));
          if(!controller.signal.aborted)setMarkets(rows);
        }else{
          if(!data.assets||typeof data.assets!=='object')throw Error('目录格式异常');
          if(!controller.signal.aborted)setTickers(Object.keys(data.assets).sort());
        }
      }catch(e){if(!controller.signal.aborted)setError(String(e));}
      finally{if(!controller.signal.aborted)setLoading(false);}
    }
    void read();
    return ()=>controller.abort();
  },[asset,attempt]);
  const matches=tickers.filter(t=>t.toUpperCase().includes(search.trim().toUpperCase()));
  return <main style={{maxWidth:1060,margin:'24px auto',padding:'0 16px'}}><nav><a href="/#funding">← 资金费套利</a>{asset && <>　/　<a href="/funding30">全部标的</a></>}</nav><section className="panel" style={{padding:'clamp(16px,3vw,32px)',marginTop:16}}><h1>{asset?asset+' · 30日资金费率':'30日资金费率 · 标的目录'}</h1>
    {loading?<p role="status">正在读取历史结算…</p>:error?<p role="alert">读取失败 · {error} <button className="button" onClick={()=>retry(attempt+1)}>重试</button></p>:asset?<Detail markets={markets}/>:<><div className="history-controls"><label>搜索 ticker <input type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="例如 NVDA"/></label><span>{matches.length} / {tickers.length} 个历史标的</span></div><div style={{display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(100px,1fr))',gap:8}}>{matches.map(t=><a className="button" key={t} href={'/funding30?asset='+encodeURIComponent(t)}>{t}</a>)}</div>{!matches.length&&<p>没有匹配的历史标的。</p>}</>}
    </section></main>;
}
