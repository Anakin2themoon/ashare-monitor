"use client";
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { compound } from "../public/momentum-ledger.mjs";
import { isPartialMonth } from "../public/momentum-prices.mjs";
import { factors } from "../public/ndx-research.mjs";

const Study = lazy(()=>import("./momentum-study"));
type Weights = Record<string,number>;
type Month = {
 month:string; signal:string; execution:string; end:string; ret:number; benchmark:number;
 drawdown:number; opening:Weights; closing:Weights; factor:string; nav:number;
};
type Strategies = Record<string,{label:string; months:Month[]}>;
export type Backtest = {
 pool:"NDX100"|"SP500"; strategies?:Strategies; cost?:number; warning?:string; error?:string; local?:boolean;
};
const tabs=["月度收益","研究诊断","系统设计","断线演练"];
const fmt=(v:number,d=2)=> (Math.abs(v)<1e-10?0:v*100).toFixed(d);
const pct=(v:number)=>fmt(v)+"%";
const signed=(v:number)=> (v>1e-10?"+":"")+fmt(v);
const tone=(v:number)=>v>1e-10?"gain":v< -1e-10?"loss":"";
const factorName=(key:string)=>factors[key as keyof typeof factors]?.label??key;
const stock=(weights:Weights)=>1-weights.CASH;
const metrics=["ret","benchmark","excess","drawdown"] as const;
type Metric=typeof metrics[number];
function value(row:Month,key:Metric){
 if(key==="excess")return row.ret-row.benchmark;
 return key==="drawdown"?-row.drawdown:row[key];
}

function download(rows:Month[],name:string,benchmark:string){
 const fields=["月份","截至","区间","扣费收益%",benchmark+"收益%","超额(百分点)","月内最大回撤%","期末净值","期末股票%","期末现金%","信号日","调仓日","因子","期末持仓(%)"];
 const csv=[fields,...rows.map(r=>[r.month,r.end,isPartialMonth(r.end)?"截至当日":"整月",
  fmt(r.ret,6),fmt(r.benchmark,6),fmt(r.ret-r.benchmark,6),fmt(-r.drawdown,6),r.nav.toFixed(8),
  fmt(stock(r.closing),4),fmt(r.closing.CASH,4),r.signal,r.execution,factorName(r.factor),
  Object.entries(r.closing).map(([k,v])=>k+" "+fmt(v,4)).join(" / ")
 ])].map(line=>line.map(v=>'"'+v.replaceAll('"','""')+'"').join(",")).join("\r\n");
 const a=document.createElement("a");
 a.href=URL.createObjectURL(new Blob(["\uFEFF",csv],{type:"text/csv;charset=utf-8"}));
 a.download=name+"-"+rows.at(-1)!.end+".csv";
 a.click();
 setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}

function Portfolio({row,details}:{row:Month;details:React.RefObject<HTMLDetailsElement|null>}){
 const [open,setOpen]=useState(false);
 const weights=open?row.opening:row.closing;
 return <details ref={details} className="mr-holdings">
  <summary>{row.month} 持仓　股票 {pct(stock(weights))}　现金 {pct(weights.CASH)}</summary>
  <div className="mr-tools"><div className="mr-switch">
   <button aria-pressed={!open} onClick={()=>setOpen(false)}>期末</button>
   <button aria-pressed={open} onClick={()=>setOpen(true)}>调仓后</button>
  </div><small>信号 {row.signal} → 执行 {row.execution} · {factorName(row.factor)}</small></div>
  <div className="mr-positions">{Object.entries(weights).sort((a,b)=>b[1]-a[1]).map(([ticker,w])=>
   <div key={ticker}><b>{ticker==="CASH"?"现金":ticker}</b><span><i style={{width:pct(w),background:ticker==="CASH"?"#b98643":undefined}}/></span>{pct(w)}</div>)}</div>
 </details>;
}

function Calendar({strategies,run,archived}:{strategies:Strategies;run:Backtest;archived:boolean}){
 const [key,setKey]=useState(archived?"stockCash":"momentum");
 const [mode,setMode]=useState<Metric>("ret");
 const [selection,select]=useState("");
 const [all,expand]=useState(false);
 const benchmark=run.pool==="SP500"?"SPY":"QQQ";
 const labels={ret:"扣费收益",benchmark,excess:"超额",drawdown:"月内回撤"};
 const strategy=strategies[key]??strategies.momentum;
 const rows=strategy.months;
 const last=rows.at(-1)!;
 const partial=isPartialMonth(last.end);
 const current=rows.find(r=>r.month===selection)??last;
 const index=rows.indexOf(current);
 const stats=useRef<HTMLDivElement>(null);
 const details=useRef<HTMLDetailsElement>(null);
 function inspect(date:string){
  select(date);
  if(details.current)details.current.open=true;
  requestAnimationFrame(()=>{
   if(stats.current && stats.current.getBoundingClientRect().top<80)
    stats.current.scrollIntoView({block:"start"});
  });
 }
 const years=Array.from(new Set(rows.map(r=>r.month.slice(0,4)))).reverse();
 const number=(v:number)=>signed(v)+(mode==="excess"?" pp":"%");
 const detail=(r:Month)=>r.month+"　扣费 "+pct(r.ret)+"　"+benchmark+" "+pct(r.benchmark)+"　超额 "+signed(r.ret-r.benchmark)+" pp　回撤 "+pct(-r.drawdown);
 return <>
  <div className="mr-tools">
   <select aria-label="月报策略" value={strategies[key]?key:"momentum"} onChange={e=>setKey(e.target.value)}>
    {Object.entries(strategies).map(([id,s])=><option key={id} value={id}>{s.label}</option>)}
   </select>
   <div className="mr-switch">{metrics.map(m=><button key={m} aria-pressed={mode===m} onClick={()=>setMode(m)}>{labels[m]}</button>)}</div>
   <button className="mr-link" onClick={()=>download(rows,[run.pool,archived?"archive":"replay",key].join("-"),benchmark)}>导出月报 ↓</button>
  </div>
  <div className="mr-sub">{archived?"因子库历史回测":run.local?"离线回测":"当前回测"} · {rows[0].execution} 至 {last.end} · {rows.length} 个月 · 单边 {archived?10:run.cost} bp
   {partial&&<em>末月未结束</em>}{!archived&&run.warning&&<em>{run.warning}</em>}</div>
  <div ref={stats} className="mr-stats" aria-live="polite">
   <div><div className="mr-step">
    <button aria-label="上个月" disabled={!index} onClick={()=>select(rows[index-1].month)}>‹</button>
    <strong>{current.month}</strong>
    <button aria-label="下个月" disabled={index===rows.length-1} onClick={()=>select(rows[index+1].month)}>›</button></div><small>截至 {current.end.slice(5)} · {partial&&current===last?"月内累计":"月末"}</small></div>
   {metrics.map(m=><div key={m}><small>{m==="benchmark"?benchmark+" 收益":m==="drawdown"?"月内最大回撤":labels[m]}</small>
    <strong className={tone(value(current,m))}>{signed(value(current,m))}{m==="excess"?" pp":"%"}</strong></div>)}
  </div>
  <Portfolio row={current} details={details}/>
  <div className="mr-key"><span>{labels[mode]} · {mode==="excess"?"百分点":"%"}　点选月份查看持仓</span>
   <span>负 <i/> 正　* 区间累计</span></div>
  <div className="mr-grid">
   <div className="mr-head"><span>年份</span>{Array.from({length:12},(_,i)=><span key={i}>{i+1}月</span>)}<span>{mode==="drawdown"?"最深月":"累计"}</span></div>
   {(all?years:years.slice(0,7)).map(year=>{
    const months=rows.filter(r=>r.month.startsWith(year));
    const ret=compound(months,"ret"),base=compound(months,"benchmark");
    const total=mode==="ret"?ret:mode==="benchmark"?base:mode==="excess"?ret-base:-Math.max(...months.map(m=>m.drawdown));
    const incomplete=months.length!==12||(year===years[0]&&partial);
    return <div className="mr-year" key={year}>
     <b>{year}</b>
     {Array.from({length:12},(_,i)=>{
      const date=year+"-"+String(i+1).padStart(2,"0");
      const r=months.find(m=>m.month===date);
      if(!r)return <span key={date} className="mr-empty"><small>{i+1}月</small>—</span>;
      const v=value(r,mode);
      const color=v>=0?"15,117,88":"202,84,50";
      return <button key={date} title={detail(r)} data-month={date} aria-label={detail(r)} aria-pressed={current===r}
       className={tone(v)} style={{backgroundColor:"rgba("+color+","+(0.045+Math.min(0.32,Math.abs(v)*2.8))+")"}}
       onClick={()=>inspect(date)}><small>{i+1}月</small>{fmt(v)}{partial&&r===last&&<sup>*</sup>}</button>;
     })}
     <b className={tone(total)} title={number(total)}><small>{mode==="drawdown"?"最深月":"累计"} </small>{fmt(total)}{incomplete&&"*"}</b>
    </div>;
   })}
  </div>
  <div className="mr-end">{years.length>7&&<button className="mr-link" aria-expanded={all} onClick={()=>expand(!all)}>{all?"收起早期年份":"展开全部 "+years.length+" 年 ↓"}</button>}
   <small>{mode==="drawdown"?"最深月取当年各月最大回撤的最低值":mode==="excess"?"累计超额为策略与基准的复合收益之差":"累计按月复利计算"} · — 未覆盖</small>
  </div>
 </>;
}

function Archive({run}:{run:Backtest}){
 const [data,setData]=useState<Strategies>();
 const [failed,fail]=useState(false);
 useEffect(()=>{
  const controller=new AbortController();
  fetch("/factor-lab/monthly/"+run.pool.toLowerCase()+".json",{signal:controller.signal,cache:"no-cache"})
   .then(res=>{if(!res.ok)throw Error();return res.json() as Promise<Strategies>})
   .then(rows=>{
    if(!rows.stockCash?.months?.length||!rows.momentum?.months?.length)throw Error();
    if(!controller.signal.aborted)setData(rows);
   }).catch(()=>{if(!controller.signal.aborted)fail(true)});
  return ()=>controller.abort();
 },[run.pool]);
 return data?<Calendar strategies={data} run={run} archived/>:<p role="status">{failed?"历史月报暂不可用，请切回当前回测。":"正在载入历史组合…"}</p>;
}

export function MomentumReport({run,children}:{run:Backtest;children:ReactNode}){
 const [tab,show]=useState(0);
 const [archive,setArchive]=useState(false);
 return <section className="panel mr" aria-label="动量研究">
  <div className="mr-top"><div className="mr-tabs">{tabs.map((name,i)=><button key={i} aria-pressed={tab===i} onClick={()=>show(i)}>{name}</button>)}</div>{children}</div>
  <div hidden={tab!==0}>
   <div className="mr-heading"><h2>组合月报</h2><div className="mr-switch">
    <button aria-pressed={!archive} onClick={()=>setArchive(false)}>当前回测</button>
    <button aria-pressed={archive} onClick={()=>setArchive(true)}>因子库月报</button>
   </div></div>
   {archive?<Archive run={run} key={run.pool}/>:run.strategies?<Calendar strategies={run.strategies} run={run} archived={false}/>:<p role="status">{run.error?"回测暂不可用 · "+run.error+"。可切换至因子库月报。":"正在核对收盘价与月度账本…"}</p>}
  </div>
  {tab>0&&<Suspense fallback={<p>载入研究资料…</p>}><Study tab={tab} pool={run.pool} show={show}/></Suspense>}
 </section>;
}
