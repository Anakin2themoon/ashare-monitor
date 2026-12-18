"use client";
import {memo,useEffect,useMemo,useRef,useState} from "react";
import {ChevronLeft,ChevronRight,Download,RefreshCw} from "lucide-react";
import {MONTHLY_BUDGET,monthlyRebalance,type RebalanceMonth,type SourceMonth,type Tape} from "../lib/monthly-rebalance";
import {loadRebalance} from "./rebalance-data.mjs";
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
  ["月份","信号日","建仓日","截至","计划清仓日","状态","上期现金","月初补入","月初转出","月初额度","买入额","买入费","建仓后现金","月末卖出额","卖出费","总交易费用","期末现金","期末余额","持有盈亏","定额月净盈亏","定额月收益(%)","滚仓月盈亏","定额累计净盈亏","滚仓累计净盈亏","累计补入","累计转出","额外备用金峰值","月初建仓配置(美元)"],
  ...rows.map(r=>[r.month,r.signal,r.execution,r.end,r.plannedExit,r.complete?"整月结算":"月内估值",...[r.opening,Math.max(0,r.flow),Math.max(0,-r.flow),r.budget,r.buy,r.buyFee,r.cash,r.sell,r.sellFee,r.fee,r.closingCash,r.balance,r.gross,r.pnl,r.ratio*100,r.rollingPnl,r.profit,r.rollingProfit,r.added,r.removed,r.reserve].map(n=>n.toFixed(6)),
   r.positions.map(p=>p.ticker+" "+p.amount.toFixed(2)).join(" / ")||"现金"])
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
 const price=(n:number)=>n>0?n.toFixed(n<1?4:2):"—";
 return <section className="panel rb-orders">
  <div className="rb-title"><h2>{r.month} 建仓与清仓明细</h2><small>{r.complete?"已结算 · 期末全现金":"截至 "+r.end+" · 月内估值"}</small></div>
  <div className="rb-facts"><span>买入额 <b>{money(r.buy)}</b></span><span>月末卖出额 <b>{r.complete?money(r.sell):"—"}</b></span>
   <span>建仓后现金 <b>{money(r.cash)}</b></span><span>期末现金 <b>{money(r.closingCash)}</b></span></div>
  <div className="rb-position rb-labels"><span>证券 / 状态</span><span>建仓金额</span><span>建仓价</span><span>{r.complete?"清仓价":"最新价"}</span><span>{r.complete?"清仓金额":"期末市值"}</span><span>持有涨跌</span><span>净盈亏</span></div>
  {r.positions.map(p=><div className="rb-position" key={p.ticker} data-symbol={p.ticker}>
   <span><b>{p.ticker}</b> <small>{p.event?p.event+" "+p.until.slice(5):r.complete?"已清仓":"持有中"}</small></span>
   <span data-label="建仓金额">{money(p.amount)}</span><span data-label="建仓价">{price(p.entry)}</span>
   <span data-label={r.complete?"清仓价":"最新价"}>{price(p.end)}</span>
   <span data-label={r.complete?"清仓金额":"期末市值"}>{money(p.value)}</span>
   <span data-label="持有涨跌" className={color(p.ret*100)}>{pct(p.ret)}</span>
   <span data-label="净盈亏" className={color(p.profit)}>{signed(p.profit)}</span>
  </div>)}
  {!r.positions.length&&<p>本月全额持有现金，无买卖费用。</p>}
  <small>使用复权收盘价。持有涨跌按价格计算，净盈亏扣除已发生的买卖费。提前现金结算或缺价减记的标的按事件日计值。</small>
 </section>;
}

function Report({rows,name}:{rows:RebalanceMonth[];name:string}){
 const [month,pick]=useState("");
 const section=useRef<HTMLDivElement>(null);
 const last=rows.at(-1)!;
 const index=month&&rows.some(r=>r.month===month)?rows.findIndex(r=>r.month===month):rows.length-1;
 const r=rows[index];
 const select=(id:string)=>pick(id===last.month?"":id);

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
   <small>{factor(r.factor)} · 信号 {r.signal} · {r.complete?"整月已结算":"月内估值截至 "+r.end}</small>
  </div>
  <div className="rb-cycle">
   <div><small>月初建仓</small><b>{r.execution}</b><span>额度 {money(r.budget)}</span></div>
   <div><small>{r.complete?"月末结算":"计划清仓"}</small><b>{r.plannedExit}</b><span>{r.complete?"期末现金 "+money(r.closingCash):"待最后交易日收盘"}</span></div>
   {r.nextExecution&&<div><small>下次建仓</small><b>{r.nextExecution}</b><span>额度 {money(r.budget)}</span></div>}
  </div>
  <div className="rb-grid">
   <section className="panel rb-flow" aria-live="polite">
    <div className="rb-title"><h2>{r.month} 定额盈亏</h2><strong className={color(r.pnl)}>{signed(r.pnl)}</strong></div>
    <dl>{[["月初划转前现金",money(r.opening)],["月初划转",transfer(r.flow)],["建仓额度",money(r.budget)],["持有盈亏",signed(r.gross)],["买入费",signed(-r.buyFee)],["卖出费",r.complete?signed(-r.sellFee):"尚未发生"],[r.complete?"清仓后现金":"当前总值",money(r.balance)]].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    <small>月收益 {pct(r.ratio)}　·　同期滚仓盈亏 {signed(r.rollingPnl)}</small>
   </section>
   <Comparison rows={rows} index={index} select={select}/>
  </div>
  <Positions row={r}/>
  <section className="panel rb-ledger">
   <div className="rb-title"><h2>逐月资金账本</h2><button className="button" onClick={()=>download(rows,name)}><Download size={14}/>导出 CSV</button></div>
   <div className="rb-scroll"><table><thead><tr>{["月份","建仓日","清仓日","月初划转","买入费","卖出费","定额净盈亏","月收益","滚仓盈亏","定额期末","定额累计盈亏"].map(h=><th key={h}>{h}</th>)}</tr></thead>
    <tbody>{rows.slice().reverse().map(m=><tr key={m.month} data-selected={r.month===m.month}>
     <td><button onClick={()=>{select(m.month);section.current?.scrollIntoView({block:"start"})}}>{m.month}{m.complete?"":" *"}</button></td>
     <td>{m.execution.slice(5)}</td><td>{m.complete?m.end.slice(5):"待清仓"}</td><td>{transfer(m.flow)}</td><td>{money(m.buyFee)}</td><td>{m.complete?money(m.sellFee):"—"}</td><td className={color(m.pnl)}>{signed(m.pnl)}</td>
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
 const amount=MONTHLY_BUDGET;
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
  try{return {rows:monthlyRebalance(source,data.tape,strategy,amount,10,first)}}
  catch(e){return {message:e instanceof Error?e.message:"资金核对失败"}}
 },[source,first,data,amount,strategy]);
 return <div className="rb">
  <section className="panel rb-controls">
   <div className="rb-title"><div className="rb-tabs">{["当前动量","因子库历史"].map((label,i)=><button key={label} aria-pressed={archive===!!i} onClick={()=>{
    if(archive!==!!i){set(undefined);setStrategy("momentum");setArchive(!!i)}
   }}>{label}</button>)}</div>
    <small>月初建仓 · 月末清仓 · 单边 10 bp　{source&&"数据截至 "+source.at(-1)!.end}</small>
    <button className="button" onClick={()=>retry(v=>v+1)}><RefreshCw size={14}/>刷新</button>
   </div>
   <div className="rb-inputs">
    <label>股票池<select value={pool} onChange={e=>{set(undefined);setPool(e.target.value)}}><option value="NDX100">Nasdaq-100 / QQQ</option><option value="SP500">标普 500 / SPY</option></select></label>
    <label>选股策略<select value={strategy} onChange={e=>setStrategy(e.target.value)}>{Object.entries(data?.strategies??{}).map(([id,s])=><option value={id} key={id}>{s.label}</option>)}</select></label>
    <label>起始调仓月<select value={first??""} onChange={e=>setStart(e.target.value)}>{source?.map(m=><option key={m.month}>{m.month}</option>)}</select></label>
    <label>每月固定额度（美元）<output>{money(amount)}</output></label>
   </div>
   <small>每月 1 日收盘建仓，休市顺延。最后一个交易日收盘清仓，次月重新分配 10,000 美元。仅回测。</small>
  </section>
  {(error||data?.warning||result.message)&&<p className="rb-warning" role="alert">{error||result.message||data?.warning}</p>}
  {!data&&!error&&<p role="status">正在读取调仓信号并核对月度账本…</p>}
  {result.rows&&<Report rows={result.rows} name={["rebalance",pool,archive?"archive":"current",strategy,first,amount].join("-")}/>}
  <details className="section-details"><summary>定额与滚仓怎么算</summary>
   <p>定额账户每月从现金建仓，10,000 美元包含买入费，策略预留的现金不买股票。月末全部卖出，下一月即使选中相同股票也重新买入。买卖各按成交额的 0.1% 计费。未结束的月份只计已发生费用。</p>
   <p>每月首次建仓前转出盈余或补足差额，资金划转不计入收益。月收益按扣费后盈亏除以 10,000 美元计算。假设能补足缺口且不计外部资金成本，额外备用金峰值为累计补入减累计转出的最大正值。</p>
   <p>滚仓对照沿用原策略。旧仓持有到次月首个交易日收盘，按净买卖额计费，盈亏留在账户。两组使用相同信号、权重和成本率，跨月持仓时间及换手不同。</p>
  </details>
 </div>;
});
