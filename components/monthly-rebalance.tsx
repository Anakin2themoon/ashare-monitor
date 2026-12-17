"use client";
import {memo,useEffect,useMemo,useRef,useState} from "react";
import {ChevronLeft,ChevronRight,Download,RefreshCw} from "lucide-react";
import {monthlyRebalance,type RebalanceMonth,type SourceMonth,type Tape} from "../lib/monthly-rebalance";
import {loadRebalance} from "./rebalance-data.mjs";
import {isPartialMonth} from "../public/momentum-prices.mjs";
import {factors} from "../public/ndx-research.mjs";
import "./monthly-rebalance.css";

type Dataset={strategies:Record<string,{label:string;months:SourceMonth[]}>;tape:Tape;warning:string};
const usd=new Intl.NumberFormat("en-US",{minimumFractionDigits:2,maximumFractionDigits:2});
const money=(n:number)=>usd.format(Math.abs(n)<.005?0:n);
const signed=(n:number)=>(n>=.005?"+":"")+money(n);
const pct=(n:number)=>(100*n).toFixed(2)+"%";
const color=(n:number)=>n>=.005?"rb-up":n<=-.005?"rb-down":"";
const transfer=(n:number)=>Math.abs(n)<.005?"无需划转":(n>0?"补入 ":"转出 ")+money(Math.abs(n));
const factor=(key:string)=>factors[key as keyof typeof factors]?.label??key;

function download(rows:RebalanceMonth[],name:string){
 const data=[
  ["月份","信号日","调仓日","截至","期初余额","调仓前余额","补入","转出","费用前定额","买入额","卖出额","交易费用","调仓后现金","期末余额","旧仓盈亏","调仓后盈亏","定额月盈亏","盈亏/定额(%)","滚仓月盈亏","定额累计盈亏","滚仓累计盈亏","累计补入","累计转出","额外备用金峰值","调仓后配置(美元)"],
  ...rows.map(r=>[r.month,r.signal,r.execution,r.end,...[r.opening,r.before,Math.max(0,r.flow),Math.max(0,-r.flow),r.budget,r.buy,r.sell,r.fee,r.cash,r.balance,r.carry,r.after,r.pnl,r.ratio*100,r.rollingPnl,r.profit,r.rollingProfit,r.added,r.removed,r.reserve].map(n=>n.toFixed(6)),
   r.positions.filter(p=>p.amount>0).map(p=>p.ticker+" "+p.amount.toFixed(2)).join(" / ")||"现金"])
 ];
 const link=document.createElement("a");
 link.href=URL.createObjectURL(new Blob(["\uFEFF",data.map(line=>line.join(",")).join("\r\n")],{type:"text/csv;charset=utf-8"}));
 link.download=name+".csv";link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);
}

function Comparison({rows,index,select}:{rows:RebalanceMonth[];index:number;select:(month:string)=>void}){
 const r=rows[index];
 const values=rows.flatMap(m=>[m.profit,m.rollingProfit]);
 const min=Math.min(0,...values),max=Math.max(0,...values);
 const x=(i:number)=>80+700*(i+1)/rows.length;
 const y=(n:number)=>195-170*(n-min)/(max-min||1);
 return <section className="panel rb-compare">
  <div className="rb-title"><h2>累计净盈亏</h2><small>美元 · 已剔除资金进出</small></div>
  <div className="rb-legend"><b>{r.month}</b><span>定额 {signed(r.profit)}</span><span>滚仓 {signed(r.rollingProfit)}</span></div>
  <svg viewBox="0 0 805 225" role="img" aria-label="逐月累计净盈亏对比，绿色为定额，蓝色为滚仓"
   onClick={e=>{
    const rect=e.currentTarget.getBoundingClientRect();
    const i=Math.round((((e.clientX-rect.left)/rect.width)*805-80)/700*rows.length)-1;
    select(rows[Math.max(0,Math.min(rows.length-1,i))].month);
   }}>
   {[0,.25,.5,.75,1].map(t=>{
    const v=min+t*(max-min);
    return <g key={t}><line x1="80" x2="780" y1={y(v)} y2={y(v)} stroke="#e3e9df"/>
     <text x="70" y={y(v)+5} textAnchor="end">{Intl.NumberFormat("en",{notation:"compact",maximumFractionDigits:1}).format(v)}</text></g>;
   })}
   <line x1="80" x2="780" y1={y(0)} y2={y(0)} stroke="#b4c1b2"/>
   <line x1={x(index)} x2={x(index)} y1={20} y2={198} stroke="#67796b" strokeDasharray="4 4"/>
   {(["rollingProfit","profit"] as const).map((field,k)=><g key={field} fill={k?"#147761":"#5578b6"}>
    <polyline points={"80,"+y(0)+" "+rows.map((m,i)=>x(i)+","+y(m[field])).join(" ")}
     fill="none" stroke={k?"#147761":"#5578b6"} strokeWidth={k?2.8:2.1} strokeLinejoin="round"/>
    <circle cx={x(index)} cy={y(r[field])} r="5" stroke="white" strokeWidth="2"/>
   </g>)}
   <text x="80" y="219">{rows[0].month}</text>
   {rows.length>3&&<text x="430" y="219" textAnchor="middle">{rows[Math.floor(rows.length/2)].month}</text>}
   {rows.length>1&&<text x="780" y="219" textAnchor="end">{rows.at(-1)!.month}</text>}
  </svg>
  <input aria-label="回看调仓月份" type="range" min="0" max={rows.length-1} value={index} aria-valuetext={r.month} onChange={e=>select(rows[+e.target.value].month)}/>
 </section>;
}

function Positions({row:r}:{row:RebalanceMonth}){
 const [filter,setFilter]=useState("全部");
 const shown=r.positions.filter(p=>filter==="全部"||(filter==="买入"?p.trade>.000001:p.trade<-.000001));
 return <section className="panel rb-orders">
  <div className="rb-title"><h2>{r.month} 调仓明细</h2><div className="rb-tabs">{["全部","买入","卖出"].map(t=>
   <button key={t} aria-pressed={t===filter} onClick={()=>setFilter(t)}>{t}</button>)}</div></div>
  <div className="rb-facts"><span>买入 <b>{money(r.buy)}</b></span><span>卖出 <b>{money(r.sell)}</b></span>
   <span>调仓后现金 <b>{money(r.cash)}</b></span><span>期末现金 <b>{money(r.closingCash)}</b></span></div>
  <div className="rb-position rb-labels"><span>证券 / 操作</span><span>调仓前市值</span><span>买卖金额</span><span>调仓后市值</span><span>目标占比</span><span>调仓后收益</span><span>本月盈亏¹</span></div>
  {shown.map(p=><div className="rb-position" key={p.ticker} data-symbol={p.ticker}>
   <span><b>{p.ticker}</b> <small>{p.action}</small>{p.event&&p.event!==p.action&&<small> · {p.event} {p.until.slice(5)}</small>}</span>
   <span data-label="调仓前">{money(p.market)}</span><span data-label="买卖" className={color(p.trade)}>{signed(p.trade)}</span>
   <span data-label="调仓后">{money(p.amount)}</span><span data-label="占比">{pct(p.weight)}</span>
   <span data-label="调仓后收益" className={color((p.ret??0)*100)}>{p.ret==null?"—":pct(p.ret)}</span>
   <span data-label="月盈亏" className={color(p.profit)}>{signed(p.profit)}</span>
  </div>)}
  {!shown.length&&<p>{filter==="全部"?"本月全额持有现金。":"本月没有相应交易。"}</p>}
  <small>¹ 含旧仓至调仓日收盘的盈亏，交易费在组合层扣除。买卖金额按净差额计算，正数为买入，负数为卖出。</small>
 </section>;
}

function Report({rows,name}:{rows:RebalanceMonth[];name:string}){
 const [month,pick]=useState("");
 const section=useRef<HTMLDivElement>(null);
 const last=rows.at(-1)!;
 const index=month&&rows.some(r=>r.month===month)?rows.findIndex(r=>r.month===month):rows.length-1;
 const r=rows[index];
 const select=(id:string)=>pick(id===last.month?"":id);
 const period=isPartialMonth(r.end)?"月内累计":"整月";
 return <>
  <section className="rb-metrics">
   <div><small>定额累计净盈亏</small><strong className={color(last.profit)}>{signed(last.profit)}</strong><small>{rows[0].month} 至 {last.month} · {rows.length} 个月</small></div>
   <div><small>滚仓累计净盈亏</small><strong className={color(last.rollingProfit)}>{signed(last.rollingProfit)}</strong><small>同一起点 · 收益留在账户</small></div>
   <div><small>额外备用金峰值</small><strong>{money(last.reserve)}</strong><small>假设转出资金可留作补款</small></div>
   <div><small>定额期末余额</small><strong>{money(last.balance)}</strong><small>累计费用 {money(last.fees)}</small></div>
  </section>
  <div className="rb-reconcile"><span>定额账户</span><span>初始 {money(last.budget)}</span><span>＋ 补入 {money(last.added)}</span><span>− 转出 {money(last.removed)}</span><span>{last.profit<0?"− 净亏损 ":"＋ 净盈利 "}{money(Math.abs(last.profit))}</span><b>＝ 余额 {money(last.balance)}</b></div>
  <div className="rb-title rb-pager" ref={section}>
   <div className="rb-month"><button disabled={!index} aria-label="上个月" onClick={()=>select(rows[index-1].month)}><ChevronLeft size={17}/></button>
   <select aria-label="查看调仓月份" value={r.month} onChange={e=>select(e.target.value)}>{rows.slice().reverse().map(m=><option key={m.month}>{m.month}</option>)}</select>
   <button disabled={index===rows.length-1} aria-label="下个月" onClick={()=>select(rows[index+1].month)}><ChevronRight size={17}/></button>
   <button onClick={()=>pick("")}>最新</button></div>
   <small>{factor(r.factor)} · 信号 {r.signal} → 调仓 {r.execution} · 截至 {r.end}（{period}）</small>
  </div>
  <div className="rb-grid">
   <section className="panel rb-flow" aria-live="polite">
    <div className="rb-title"><h2>{r.month} 定额盈亏</h2><strong className={color(r.pnl)}>{signed(r.pnl)}</strong></div>
    <dl>{[["调仓前余额",money(r.before)],["资金划转",transfer(r.flow)],["定额本金",money(r.budget)],["旧仓至调仓盈亏",signed(r.carry)],["调仓后盈亏",signed(r.after)],["交易费",signed(-r.fee)],["期末余额",money(r.balance)]].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    <small>盈亏 / 定额 {pct(r.ratio)}　·　同期滚仓盈亏 {signed(r.rollingPnl)}</small>
   </section>
   <Comparison rows={rows} index={index} select={select}/>
  </div>
  <Positions row={r}/>
  <section className="panel rb-ledger">
   <div className="rb-title"><h2>逐月资金账本</h2><button className="button" onClick={()=>download(rows,name)}><Download size={14}/>导出 CSV</button></div>
   <div className="rb-scroll"><table><thead><tr>{["调仓月","调仓前","资金划转","费用","定额盈亏","盈亏 / 定额","滚仓盈亏","定额期末","定额累计盈亏"].map(h=><th key={h}>{h}</th>)}</tr></thead>
    <tbody>{rows.slice().reverse().map(m=><tr key={m.month} data-selected={r.month===m.month}>
     <td><button onClick={()=>{select(m.month);section.current?.scrollIntoView({block:"start"})}}>{m.month}{isPartialMonth(m.end)?" *":""}</button></td>
     <td>{money(m.before)}</td><td>{transfer(m.flow)}</td><td>{money(m.fee)}</td><td className={color(m.pnl)}>{signed(m.pnl)}</td>
     <td>{pct(m.ratio)}</td><td className={color(m.rollingPnl)}>{signed(m.rollingPnl)}</td><td>{money(m.balance)}</td><td>{signed(m.profit)}</td>
    </tr>)}</tbody>
   </table></div>
   <small>* 未结束月份只计算到最后可用收盘。点击月份查看当次调仓。</small>
  </section>
 </>;
}

export default memo(function MonthlyRebalance(){
 const [pool,setPool]=useState("NDX100");
 const [archive,setArchive]=useState(false);
 const [strategy,setStrategy]=useState("momentum");
 const [amount,setAmount]=useState("10000");
 const [start,setStart]=useState("2020-01");
 const [refresh,retry]=useState(0);
 const [data,set]=useState<Dataset>();
 const [error,fail]=useState("");
 useEffect(()=>{
  set(undefined);fail("");
  return loadRebalance(pool,archive,(value:Dataset)=>{set(value);fail("")},fail);
 },[pool,archive,refresh]);
 const source=data?.strategies[strategy]?.months;
 const first=source?.find(m=>m.month>=start)?.month??source?.[0].month;
 const result=useMemo(()=>{
  if(!data||!source||!first)return {};
  try{return {rows:monthlyRebalance(source,data.tape,strategy,Number(amount),10,first)}}
  catch(e){return {message:e instanceof Error?e.message:"资金核对失败"}}
 },[source,first,data,amount,strategy]);
 return <div className="rb">
  <section className="panel rb-controls">
   <div className="rb-title"><div className="rb-tabs">{["当前动量","因子库历史"].map((label,i)=><button key={label} aria-pressed={archive===!!i} onClick={()=>{
    if(archive!==!!i){set(undefined);setStrategy("momentum");setArchive(!!i)}
   }}>{label}</button>)}</div>
    <small>每月首个交易日收盘调仓 · 单边 10 bp　{source&&"数据截至 "+source.at(-1)!.end}</small>
    <button className="button" onClick={()=>retry(v=>v+1)}><RefreshCw size={14}/>刷新</button>
   </div>
   <div className="rb-inputs">
    <label>股票池<select value={pool} onChange={e=>{set(undefined);setPool(e.target.value)}}><option value="NDX100">Nasdaq-100 / QQQ</option><option value="SP500">标普 500 / SPY</option></select></label>
    <label>选股策略<select value={strategy} onChange={e=>setStrategy(e.target.value)}>{Object.entries(data?.strategies??{}).map(([id,s])=><option value={id} key={id}>{s.label}</option>)}</select></label>
    <label>起始调仓月<select value={first??""} onChange={e=>setStart(e.target.value)}>{source?.map(m=><option key={m.month}>{m.month}</option>)}</select></label>
    <label>每月目标本金（美元）<input min="0.01" step="0.01" type="number" value={amount} onChange={e=>setAmount(e.target.value)}/></label>
   </div>
   <small>调仓时将费用前余额恢复到目标本金，盈余转出、缺口补入。补入和转出均不计入盈亏。仅回测，不连接交易账户。</small>
  </section>
  {(error||data?.warning||result.message)&&<p className="rb-warning" role="alert">{error||result.message||data?.warning}</p>}
  {!data&&!error&&<p role="status">正在读取调仓信号并核对月度账本…</p>}
  {result.rows&&<Report rows={result.rows} name={["rebalance",pool,archive?"archive":"current",strategy,first,amount].join("-")}/>}
  <details className="section-details"><summary>定额与滚仓怎么算</summary>
   <p>首月以现金开始，从调仓日收盘建仓。此后旧仓持有至下一次调仓，按实际买卖差额计费。月盈亏等于期末余额减期初余额，再减补入、加回转出。定额模式假设能够补足缺口，未计外部资金成本。额外备用金峰值取历次累计补入减累计转出的最大正值，仅统计历史资金缺口。盈亏除以定额只用于比较当月金额。</p>
   <p>滚仓对照使用相同起点、信号、仓位比例和成本率，盈亏全部保留。当前动量沿用原页面默认信号，固定策略最多十只股票。因子库使用独立历史快照。比较区间以所选起始月为准。</p>
  </details>
 </div>;
});
