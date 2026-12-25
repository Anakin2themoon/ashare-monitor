"use client";
import { useState } from "react";
import audit from "../docs/quant-diagnostic-v1.json";
import modules from "../docs/quant-modules-v1.json";
import { factors } from "../public/ndx-research.mjs";
import type { Backtest } from "./momentum-report";

const pct=(v:number)=>(v*100).toFixed(2)+"%";
const label=(k:string)=>factors[k as keyof typeof factors]?.label??k;
const steps=[
 ["预占预算","待成交","每腿预留 10 份。尚未成交，持仓为零。",[]],
 ["重复成交","待对冲","两次收到 F1，只记一次，待对冲 4 份。",[["F1",4],["F1",4]]],
 ["断线","冻结","只对冲了 3 份，暂停增加敞口。",[["F2",-3]]],
 ["迟到回报","核对中","重连后发现多单又成交 2 份，重新核对待对冲数量。",[["F3",2]]],
 ["补齐对冲","核对中","补空 3 份并确认其余撤单，多空持仓仍然存在。",[["F4",-3]]],
 ["再次重放","演练一致","重放四笔成交，净敞口为零，毛敞口仍为 12 份。",[["F1",4],["F2",-3],["F3",2],["F4",-3]]]
] as const;

function Drill(){
 const [index,step]=useState(0);
 let long=0,short=0;
 const seen=new Set<string>();
 const log=[];
 for(const s of steps.slice(0,index+1)){
  for(const [id,q] of s[3]){
   const duplicate=seen.has(id);
   if(!duplicate){seen.add(id);if(q>0)long+=q;else short-=q}
   log.push(<tr key={log.length}><td>{id}</td><td>{q}</td><td>{duplicate?"忽略重复":"记入"}</td><td>{long-short}</td></tr>);
  }
 }
 return <>
  <div className="mr-heading"><h2>双腿成交与断线恢复</h2><small>虚构成交 · 不连接账户</small></div>
  <div className="mr-switch">{steps.map(([name],i)=><button key={name} aria-pressed={index===i} onClick={()=>step(i)}>{i+1} {name}</button>)}</div>
  <div className="mr-study">
   <div><h2>{steps[index][1]} · 净敞口 {long-short} / 毛敞口 {long+short}</h2>
    <div className="mr-positions">{[long,short,Math.abs(long-short)].map((n,i)=><div key={i}><b>{["多头","空头","待对冲"][i]}</b><span><i style={{width:n*10+"%"}}/></span>{n} 份</div>)}</div>
    <p>{steps[index][2]}</p>
   </div>
   <table><thead><tr><th>成交</th><th>数量</th><th>处理</th><th>净量</th></tr></thead><tbody>{log}</tbody></table>
  </div>
 </>;
}

type Props={tab:number;pool:Backtest["pool"];show:(tab:number)=>void};
export default function Study({tab,pool,show}:Props){
 const [selected,select]=useState(1);
 const [cost,change]=useState<10|30>(10);
 const [num,name,state,io,design,test,priority]=modules[selected];
 if(tab===3)return <Drill/>;
 if(tab===2)return <>
  <div className="mr-heading"><h2>量化系统 · 17 个模块</h2><small>V1 设计评审 · 状态为设计时评估</small></div>
  <div className="mr-study">
   <div className="mr-modules">{modules.map(([id,title,status],i)=>
    <button key={id} aria-pressed={selected===i} onClick={()=>select(i)}>{id}　{title}<small>{status}</small></button>)}</div>
   <div aria-live="polite"><small>{priority} · {state}</small><h2>{num}　{name}</h2><p>{io}</p><p>{design}</p><h3>验收场景</h3><p>{test}</p>
    <button className="mr-link" onClick={()=>show([10,13,14,15,16,17].includes(+num)?3:1)}>查看{[10,13,14,15,16,17].includes(+num)?"断线演练":"研究诊断"} →</button>
   </div>
  </div>
 </>;
 const p=audit.pools[pool==="SP500"?"sp500":"ndx100"];
 const c=p.cases[cost],a=c.primary;
 return <>
  <div className="mr-heading"><h2>固定策略验证 · {audit.source}</h2><div className="mr-switch">{([10,30] as const).map(n=>
   <button key={n} aria-pressed={cost===n} onClick={()=>change(n)}>单边 {n} bp</button>)}</div></div>
  <small>{audit.from} 至 {audit.through} · {audit.candidates.length} 个配置 · 独立历史样本，不随下方回测参数变化</small>
  <p className="mr-caution">本诊断按 V0010 的旧数据口径计算，退市持仓曾按归零处理，标普结果受影响较大。新口径重算前不宜据此取舍策略。</p>
  <div className="mr-study">
   <div><h2>训练冠军在验证集的排名</h2>
    <div className="mr-ranks">{a.ranks.map((n,i)=><i key={i} title={"从低到高第 "+(i+1)+" 位 · "+n+" 次"} style={{height:pct(n/Math.max(...a.ranks))}}/>)}</div>
    <div className="mr-end"><span className="loss">后半区 {a.failures} 次</span><span className="gain">前半区 {a.splits-a.failures} 次</span></div>
    <p>过拟合概率 PBO　<b>{pct(a.pbo)}</b>（12 块） · {pct(c.sensitivity.pbo)}（8 块）</p>
    <small>PBO 衡量训练冠军落入验证后半区的频率，不能推算未来亏损概率。</small>
   </div>
   <div><h2>回撤惩罚因子 · {p.status}</h2><p>Rank IC　{p.ic.toFixed(4)}　·　标签覆盖 {pct(p.coverage)}</p>
    <h3>月收益最相似的两个策略</h3><p>{label(c.closest.a)} × {label(c.closest.b)}　{c.closest.r.toFixed(3)}</p>
    <a className="mr-link" href="/factor-lab.html">因子研究与月报 ↗</a>
   </div>
  </div>
  <details><summary>滚动验证 · {c.rolling.folds.length} 期中 {c.rolling.wins} 期跑赢 12−1</summary>
   <p>训练 60 个月，验证 12 个月。未另扣跨策略切换成本。</p>
   <div className="table-scroll"><table className="market-table"><thead><tr><th>验证期</th><th>训练截至</th><th>入选配置</th><th>净收益</th><th>固定 12−1</th></tr></thead>
    <tbody>{c.rolling.folds.map(f=><tr key={f.from}><td>{f.from} 至 {f.through}</td><td>{f.trainEnd}</td><td>{label(f.winner)}</td><td>{pct(f.ret)}</td><td>{pct(f.control)}</td></tr>)}</tbody>
   </table></div>
  </details>
 </>;
}
