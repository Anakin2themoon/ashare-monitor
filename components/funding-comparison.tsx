'use client';
import {memo,useEffect,useMemo,useState} from 'react';
import {Search,ChartNoAxesCombined,ArrowDown,ArrowUp,CalendarDays} from 'lucide-react';
import {liveRate,lastSettlement,archiveEnd,archivePair,comparable,comparisonSeries,type Catalog,type Series} from '../lib/funding-comparison';
import {fundingAssets,inFundingScope,type FundingScope} from '../lib/funding-snapshot';
import type {Snapshot,Settings} from '../lib/market-types';
import {DAY} from '../scripts/funding-history/core.mjs';
import type {Market} from '../lib/market-types';
import FundingLines,{display,stamp} from './funding-lines';

const green='#087e68',blue='#486ac0',amber='#b4751c';
const tone=(value?:number|null)=>value==null||!value?'':value>0?'fc-up':'fc-down';
type Props={
  scope:FundingScope; snapshot:Snapshot|null; settings:Settings; now:number;
  asset:string; days:number; setDays:(d:number)=>void; setAsset:(a:string)=>void;
};
function useArchive<T>(asset:string,refresh:number){
  const [record,setRecord]=useState<{asset:string;value?:T;failed?:boolean}>();
  useEffect(()=>{
    const controller=new AbortController();
    const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(20000)]);
    async function read(){
      const r=await fetch('/api/funding/history'+(asset?'?asset='+encodeURIComponent(asset):''),{cache:'no-store',signal});
      if(!r.ok)throw Error('历史请求失败');
      const body=await r.json() as {asset?:string; version:number; series:T; assets:T};
      if(body.version!==1||(asset?body.asset!==asset||!Array.isArray(body.series):!body.assets||typeof body.assets!=='object'))throw Error('归档不匹配');
      if(asset && (body.series as Series[]).some(s=>s.asset!==asset||!s.end||!s.updatedAt||s.end>s.updatedAt||
        s.updatedAt>Date.now()||!Array.isArray(s.events)||s.events.some(e=>e.at>=s.end!||!Number.isFinite(e.rate))))throw Error('归档时间异常');
      if(!controller.signal.aborted)setRecord({asset,value:asset?body.series:body.assets});
    }
    void read().catch(()=>{
      if(!controller.signal.aborted)setRecord(old=>({asset,failed:true,value:old?.asset===asset?old.value:undefined}));
    });
    return ()=>controller.abort();
  },[asset,refresh]);
  return record?.asset===asset?record:undefined;
}

export default function FundingComparison({scope,snapshot,settings,now,asset,days,setDays,setAsset}:Props){
  const market=(venue:string)=>snapshot?.markets.find(m=>m.asset===asset&&m.venue===venue);
  const verified=(venue:string)=>{const m=market(venue);return liveRate(m,now)?m:undefined;};
  return <Board {...{scope,asset,days,setDays,setAsset}} updated={snapshot?.at??0} today={archiveEnd(now)}
    binance={verified('Binance')} xyz={verified('trade.xyz')}/>;
}
const local=(at:number)=>new Date(at+8*3600000).toISOString().slice(5,16).replace('T',' ');
const Board=memo(function Board({scope,asset,days,setDays,setAsset,today,updated,binance,xyz}:
  Omit<Props,'snapshot'|'settings'|'now'> & {today:number; updated:number; binance?:Market; xyz?:Market}){
  const [reverse,setReverse]=useState(false);

  const [mode,setMode]=useState('total');
  const [query,setQuery]=useState('');
  const [sort,setSort]=useState<{key:'sampleApr'|'validationDifference';asc:boolean}>({key:'sampleApr',asc:false});
  const [retry,setRetry]=useState(0);
  const [input,setInput]=useState('');
  const refresh=updated+retry;
  const index=useArchive<Catalog>('',refresh), history=useArchive<Series[]>(asset,refresh);

  const end=today;
  const rows=useMemo(()=>fundingAssets.filter(a=>inFundingScope(a,scope)).map(a=>({
    ...a,p:archivePair(index?.value??{},a.id,days,end,reverse)
  })).sort((a,b)=>{
    if(!a.p||!b.p)return Number(!!b.p)-Number(!!a.p)||a.id.localeCompare(b.id);
    return (a.p[sort.key]-b.p[sort.key])*(sort.asc?1:-1);
  }),[index?.value,days,end,scope,sort,reverse]);
  const selected=rows.find(r=>r.id===asset);
  const search=query.trim().toLowerCase();
  // Searching still reaches every security. The default list keeps those with two venues.
  const listed=index?.value?rows.filter(a=>a.id===asset||comparable(index.value,a.id)):rows;
  const filtered=search?rows.filter(a=>(a.id+' '+a.name+' '+a.code).toLowerCase().includes(search)):listed;
  useEffect(()=>{setQuery('');},[scope]);
  const result=useMemo(()=>{
    if(!history?.value||!end)return;
    try{return comparisonSeries(history.value,asset,days,end,reverse);}catch{return null;}
  },[history?.value,asset,days,end,reverse]);
  const pair=result?.pair;
  const cost=input===''?null:Number.isFinite(+input)&&+input>=0?+input:null;
  const points=useMemo(()=>result?.data.map(d=>({...d,net:d.gross==null||cost==null?null:d.gross-cost}))??[],[result,cost]);
  const net=points.at(-1)?.net;
  const daily=mode==='daily'||!pair?.monthlyCovered;
  const error=history?.failed||index?.failed||result===null;
  const stats=[
    ['累计费差',display(pair?.rateDifference,false,3),tone(pair?.rateDifference)],
    ['样本年化',display(result?.apr),tone(result?.apr)],
    ['末 7 日费差',display(pair?.recentRate,false,3),tone(pair?.recentRate)],
    ['正费差天数',pair?.completeDays?pair.positiveDays+' / '+pair.completeDays:'—','']
  ];
  return <section className="fc" aria-label="资金费率对比">
    {error&&<div className="fc-alert" role="alert">归档读取失败{result?'，保留上次数据':''}<button onClick={()=>setRetry(x=>x+1)}>重试</button></div>}
    <div className="fc-grid">
      <article className="fc-card fc-main">
        <div className="fc-row">
          <div className="fc-asset"><h2>{asset}</h2><span>{selected?.name}</span>
            <select aria-label="切换标的" value={asset} onChange={e=>setAsset(e.target.value)}>
              {rows.map(r=><option key={r.id} value={r.id}>{r.id} · {r.name}</option>)}
            </select>
          </div>
          <div className="fc-switch" role="group" aria-label="对比窗口">
            {[30,60,90].map(d=><button key={d} aria-pressed={days===d} onClick={()=>setDays(d)}>{d}日</button>)}
          </div>
        </div>
        <div className="fc-live" aria-label="实时与最近结算 · 北京时间">
          <span>北京时间</span><span>本期预估</span><span>采集时间</span><span>最近结算</span><span>结算时间</span>
          {(['Binance','trade.xyz'] as const).map((venue,i)=>{
            const m=i?xyz:binance;
            const series=history?.value?.find(s=>s.venue===venue);
            const last=lastSettlement(series,Date.now());
            const delayed=!!series?.end && (Date.now()-series.end>75*60000 ||
              !!last && !!m?.fundingHours && Date.now()-last.at>m.fundingHours*3600000+15*60000);
            return <div key={venue}>
              <b>{venue}</b>
              <strong data-time={m?.fundingObservedAt?local(m.fundingObservedAt).slice(-5):undefined} className={m?tone(m.funding):'fc-warn'}>{m?display(m.funding,false,5)+' / '+m.fundingHours+'h':'暂无有效值'}</strong>
              <span>{m?.fundingObservedAt?local(m.fundingObservedAt).slice(-5):'—'}</span>
              <b>{display(last?.rate,false,5)}</b>
              <span className={delayed?'fc-warn':''}>{last?local(last.at):'—'}{delayed?' · 延迟':''}</span>
            </div>;
          })}
        </div>
        <div className="fc-dates"><CalendarDays size={13}/>{end?stamp(end-days*DAY)+' — '+stamp(end-DAY)+' UTC':'读取归档…'}
          {pair&&<span className={pair.monthlyCovered?'':'fc-warn'}>覆盖 {pair.completeDays}/{days} 日</span>}
        </div>
        <div className="fc-stats">{stats.map(([label,value,color])=><div key={label}><span>{label}</span><strong className={color}>{value}</strong></div>)}</div>
        <div className="fc-row">
          <h3>平台费率</h3>
          <div className="fc-switch" aria-label="费率显示" role="group">
            <button disabled={!pair?.monthlyCovered} aria-pressed={!daily} onClick={()=>setMode('total')}>累计</button>
            <button aria-pressed={daily} onClick={()=>setMode('daily')}>每日</button>
          </div>
        </div>
        {result?<FundingLines data={points} title="平台费率" large traces={[
          {key:daily?'binance':'binanceTotal',label:'Binance',color:green},
          {key:daily?'xyz':'xyzTotal',label:'trade.xyz',color:blue}
        ]}/>:<div className="fc-plot fc-large fc-empty" role="status">{error?'归档不可用':'正在读取结算记录…'}</div>}
        <div className="fc-caption">
          <span>多 <b>{reverse?'trade.xyz':'Binance'}</b></span><span>空 <b>{reverse?'Binance':'trade.xyz'}</b></span>
          <button className="fc-reverse" onClick={()=>setReverse(x=>!x)}>⇄ 反转方向</button>
          <span className="fc-shade">末 7 日</span>
        </div>
      </article>
      <aside className="fc-card fc-rank">
        <div className="fc-row"><h3><ChartNoAxesCombined size={17}/>标的对比</h3><span>完整 {rows.filter(a=>a.p).length} / {listed.length}</span></div>
        <label className="fc-search"><Search size={15}/><input aria-label="搜索标的" type="search" placeholder="代码 / 名称" value={query} onChange={e=>setQuery(e.target.value)}/></label>
        <div className="fc-columns"><span>标的</span>
          {(['sampleApr','validationDifference'] as const).map(k=><button key={k} onClick={()=>setSort({key:k,asc:k===sort.key&&!sort.asc})}>
            {k==='sampleApr'?'样本年化':'末 7 日差'}{k===sort.key&&(sort.asc?<ArrowUp size={12}/>:<ArrowDown size={12}/>)}</button>)}
        </div>
        <div className="fc-list" key={scope+days+sort.key+sort.asc+query}>
          {filtered.map(a=><button className="fc-columns" key={a.id} aria-pressed={asset===a.id} onClick={()=>setAsset(a.id)}>
            <span><strong>{a.id}</strong><small>{a.name}</small></span>
            <b className={tone(a.p?.sampleApr)}>{display(a.p?.sampleApr)}</b>
            <span className={tone(a.p?.validationDifference)}>{display(a.p?.validationDifference,false,3)}</span>
          </button>)}
          {!search&&listed.length<rows.length&&<div className="fc-empty">另有 {rows.length-listed.length} 只缺少双平台结算记录，可搜索查看</div>}
          {!filtered.length&&<div className="fc-empty">未找到标的</div>}
        </div>
      </aside>
      <div className="fc-lower">
        <article className="fc-card">
          <div className="fc-row"><h3>每日费差</h3><span>空方 − 多方</span></div>
          <FundingLines data={points} title="每日费差" traces={[
            {key:'difference',label:'单日',color:green},{key:'mean',label:'7 日均线',color:amber,dashed:true}
          ]}/>
        </article>
        <article className="fc-card">
          <div className="fc-row"><h3>累计资金费</h3>
            <label className="fc-cost">开平成本
              <input type="number" aria-label="开平成本情景 U" min={0} step="any" placeholder="自设" value={input} onChange={e=>setInput(e.target.value)}/> U
            </label>
          </div>
          <FundingLines data={points} cash title="累计资金费" traces={[
            {key:'gross',label:'扣费前',color:green},{key:'net',label:input?'扣费后 · 自设':'扣费后',color:blue,dashed:true}
          ]}/>
          <div className="fc-foot">每腿 5,000 U · {cost==null?(input?'请输入非负成本':'填入成本可比较扣费后曲线'):net==null?'整窗覆盖不足':'自设成本情景'}</div>
        </article>
      </div>
    </div>
    <details className="fc-notes"><summary>计算口径与缺口说明</summary>
      <p>按 UTC 完整日汇总结算费率。排行只比较截至昨日的完整双平台记录，未覆盖的标的记为 —。每日图在缺口断开，累计值在缺口后停止。图例显示最后一天的数值。</p>
      <p>多空方向在整窗固定，反转同步应用于排行与曲线。本期预估最多保留 150 秒，过结算点即失效，不计入已结算历史。样本年化为累计费差 × 365 ÷ {days} ÷ 2，未扣成本。</p>
      <p>每腿固定 5,000 U，按 USDT 与 USDC 等值估算。扣费后曲线一次扣除双腿开平总成本，仅使用手填情景值。未计币价、汇兑及成交影响，仅作历史比较。</p>
    </details>
  </section>;
});
