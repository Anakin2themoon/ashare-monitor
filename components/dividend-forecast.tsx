'use client';
import {useState} from 'react';
import {CartesianGrid,Line,LineChart,ReferenceLine,ReferenceDot,ResponsiveContainer,Tooltip,XAxis,YAxis} from 'recharts';
import {ArrowDownRight,ArrowUpRight,CalendarDays} from 'lucide-react';
import {calendarList,compare,sources} from '../lib/dividend-forecast.mjs';
import {DAY,settlement} from '../lib/dividend-calendar.mjs';
import {defaults,MIN} from '../lib/dividend.mjs';

const num=(v=NaN,d=3)=>Number.isFinite(v)?v.toFixed(d):'—';
const money=(v=NaN)=>(v>0?'+':'')+num(v);
const color=(v=NaN)=>v>0?'dd-pos':v<0?'dd-neg':'';
const time=(t:number,i=11,j=16)=>new Date(t+480*MIN).toISOString().slice(i,j).replace('T',' ');
const direction=(d:number)=>d===1?'多币安 · 空 XYZ':'空币安 · 多 XYZ';
const sideName=(d:number)=>d===1?'做多 Binance，做空 XYZ':'做空 Binance，做多 XYZ';
const value=(s:string)=>s.trim()===''?NaN:Number(s);
type Props={feed:any,now:number,o:typeof defaults};

type Side={unit:number,entry:number,trigger:number,slope:number,worst:number,dir:number};
const triggerLabel=(s:Side)=>(s.dir===1?'≤ ':'≥ ')+num((s.dir===1?Math.floor:Math.ceil)(s.trigger*1000)/1000);
function ThresholdChart({sides,threshold}:{sides:Side[],threshold:number}){
 const points=sides.flatMap(s=>[s.entry,s.trigger]);
 const low=Math.min(...points),high=Math.max(...points),margin=Math.max(.05,(high-low)*.15);
 const data=Array.from({length:41},(_,i)=>{
  const x=low-margin+i*(high-low+2*margin)/40;
  return {x,...Object.fromEntries(sides.map(s=>[s.dir===1?'long':'short',s.worst-(x-s.entry)*s.slope]))};
 });
 return <div className="df-chart">
 <div className="dd-row"><b>开仓基差与净额 <small>区间较低净额 · U/份</small></b><small><span className="dd-pos">━ 多币安</span>　<span style={{color:'#70629f'}}>━ 空币安</span>　● 当前两侧基差</small></div>
 <div style={{height:185}}><ResponsiveContainer width="100%" height="100%">
 <LineChart data={data} margin={{top:10,bottom:0,right:24}}>
 <CartesianGrid vertical={false} stroke="#ebefe9"/>
 <XAxis type="number" dataKey="x" tickFormatter={n=>num(n,2)} domain={['dataMin','dataMax']} minTickGap={25} tickLine={false} axisLine={false}/>
 <YAxis width={52} tickLine={false} axisLine={false} tickFormatter={n=>num(n,2)}/>
 <Tooltip labelFormatter={x=>'入场基差 '+num(Number(x))} formatter={v=>num(Number(v))+' U'}/>
 <ReferenceLine y={0} stroke="#a4b3aa"/>
 <ReferenceLine y={threshold} stroke="#b68641" strokeDasharray="5 4" label={{value:'净目标 '+num(threshold),position:'insideTopLeft',fill:'#916425'}}/>
 {sides.map((s,i)=><Line key={s.dir} type="linear" name={direction(s.dir)} dataKey={i?'short':'long'} stroke={i?'#70629f':'#11846c'} dot={false} isAnimationActive={false} strokeWidth={2}/>)}
 {sides.map((s,i)=><ReferenceDot key={s.dir} x={s.entry} y={s.worst} r={4.5} fill={i?'#70629f':'#11846c'} stroke="white"/>)}
 </LineChart></ResponsiveContainer></div>
 <small>横轴为假设开仓基差。固定 XYZ 价格和退出条件，仅改变币安入场价。门槛按不利分红情景向内取整至 0.001 U。</small>
 </div>;
}
export default function DividendForecast({feed,now,o}:Props){
 const [ticker,setTicker]=useState(''),[gap,setGap]=useState('0'),[carry,setCarry]=useState('0'),[cash,setCash]=useState('');
 const list=calendarList(feed?.calendar,now);
 const selected=list.find(e=>e.k===ticker)??list[0];
 const pick=(k:string)=>{setTicker(k);setGap('0');setCarry('0');setCash('');};
 const manual=cash!=='';
 const event=manual?{...selected,amounts:[+cash,+cash,+cash],reason:+cash>0?null:'金额需大于零'}:selected;
 const book=feed?.rows?.[selected.k];
 const result=compare(event,book,now,o,value(gap),value(carry));
 const {best,sides}=result;
 const {T,k}=selected;
 const upcoming=list.filter(e=>Number.isFinite(e.T));
 const summary=(e:typeof selected)=>compare(e,feed?.rows?.[e.k],now,o,0,0);
 const optional=['2026-12-30','2027-12-30'].find(d=>settlement(d)>now);
 if(!feed?.calendar||!Object.keys(feed.calendar).length)return <section className="dd-empty">{feed?.error||(!feed?'正在同步派息日历…':'暂无有效派息日历，等待更新')}</section>;
 return <>
 <div className="dd-row"><h2><CalendarDays size={16} style={{display:'inline'}}/> 未来除息日 <small>北京时间 · {upcoming.length} 个有日期 · {list.length-upcoming.length} 个待核</small></h2>
 <select className="df-select" aria-label="选择预测标的" value={k} onChange={e=>pick(e.target.value)}>
 {list.map(e=><option key={e.k} value={e.k}>{e.k}　{e.ex??e.reason}</option>)}</select></div>
 <div className="dd-strip df-strip">{list.map(e=><button key={e.k} aria-pressed={k===e.k} onClick={()=>pick(e.k)}>
 <b>{e.k}</b><small>{e.ex?.slice(5)??'待核'} · {e.amounts?'$'+num(e.amounts[1]):'—'}</small></button>)}</div>
 {Number.isFinite(T)?<>
 <div className="dd-grid df-head">
 <section>
 <div className="dd-row"><h2>{k}　{selected.ex} <small>{selected.kind} · {selected.known?'正股 / 基金金额':'金额估算'}</small></h2>
 <small>{selected.source&&<a href={selected.source}>核对来源 ↗　</a>}币安特殊费待核</small></div>
 <div className="df-headline"><div><small>每份分红 · USD</small><strong>{num(selected.amounts?.[1])}</strong>
 <small>{selected.known?'按已收录派息记录':selected.amounts?(selected.stepped?'沿用最近一次 · 近五次区间　':'历史中间 50%　')+num(selected.amounts[0])+' – '+num(selected.amounts[2]):selected.reason}</small></div>
 <div><small>参考结算时间 T</small><strong>{time(T)}</strong><small>{T>now+DAY?'约 '+Math.ceil((T-now)/DAY)+' 天后':'距结算 '+Math.ceil((T-now)/MIN)+' 分钟'}</small></div>
 <div><small>双边数据</small><strong>{best?time(Math.min(book.b.at,book.x.at),11,19):'—'}</strong><small>{best?o.qty+' 份 · 深度加权':result.reason}</small></div></div>
 <div className="df-clock">{['观察','入场试算','只减仓','结算','复查','退出试算'].map((l,i)=><div key={l}><strong>{time(T+[-46,-45,-30,0,1,5][i]*MIN)}</strong><small>{l}</small></div>)}</div>
 </section>
 <section className="df-focus"><div className="dd-row"><span>{manual?'手动情景':'条件试算'} · {result.reason}</span><b>{result.passes?'待核实':'观望'}</b></div>
 <h2>{best&&result.passes?sideName(best.dir):best?'双向均未达到净目标':'方向待核'}</h2>
 {best&&sides?<>{sides.map(s=><div key={s.dir} className="df-level"><span>{direction(s.dir)}</span><b>基差 {triggerLabel(s)}</b><span>{money(s.unit)} U</span></div>)}
 <small>右列为当前深度试算净额 / 份。净目标 {num(o.threshold)} U/份，临近 T 须复核。未到观察期或币安未确认时不开仓。</small></>:<p>{result.reason}，暂停收益试算</p>}</section>
 </div>
 <section>
 <div className="dd-row"><h2>双向收益点 <small>按当前深度模拟 T−45 至 T+5 · U/份</small></h2>
 <small>基差 = 币安 − XYZ × {o.fx}　·　<a href="https://www.binance.com/en/support/announcement/list/00000000000000000049">核实公告 ↗</a></small></div>
 <div className="dd-fields df-sim">
 <label>币安特殊费假设 U/份<input type="number" min="0" step="any" placeholder={num(selected.amounts?.[1],4)} value={cash} onChange={e=>setCash(e.target.value)}/></label>
 <label>目标退出基差 U<input type="number" step="any" value={gap} onChange={e=>setGap(e.target.value)}/></label>
 <label>普通费净收 U/份 · 多币安<input type="number" step="any" value={carry} onChange={e=>setCarry(e.target.value)}/></label>
 <button className="dd-lite" onClick={()=>pick(k)}>还原假设</button></div>
 {sides?<div className="df-pair">{sides.map(s=><div key={s.dir} className={s===best?'df-better':''}>
 <div className="dd-row"><h2>{s.dir===1?<ArrowUpRight size={18}/>:<ArrowDownRight size={18}/>} {direction(s.dir)}</h2><b className={color(s.unit)}>{money(s.unit)} U/份</b></div>
 <dl>{([
 ['币安 / XYZ 入场均价',num(s.B)+' / '+num(s.X)],
 ['当前 → 基准入场基差',num(s.entry)+' → '+(s.dir===1?'≤ ':'≥ ')+num(s.maxGap)],
 ['币安入场价门槛 · 基准',(s.dir===1?'≤ ':'≥ ')+num(s.limit)],
 ['保本退出基差',num(s.breakEven)],
 ['达到净目标的退出基差',(s.dir===1?'≥ ':'≤ ')+num(s.target)],
 ['假设退出价 · 币安 / XYZ',num(s.price)+' / '+num(s.exitX)]
 ]).map(([label,n])=><div key={label}><dt>{label}</dt><dd>{n}</dd></div>)}</dl>
 <div className="df-mini">{[['特殊费',s.cash],['基差变化',s.change],['普通费',s.funding],['费及滑点',-s.cost]].map(([name,n])=><div key={name}><small>{name}</small><b className={color(Number(n))}>{money(Number(n))}</b></div>)}</div>
 <div className="dd-row dd-sum"><small>无特殊费时 {money(s.without)} U</small><b className={color(s.unit)}>{money(s.unit*o.qty)} U 合计</b></div>
 {!manual&&!selected.known&&<small>按历史金额区间试算　{money(s.worst)} 至 {money(Math.max(...s.nets))} U/份</small>}
 </div>)}</div>:<div className="dd-alert">{result.reason} · 不输出方向或收益点</div>}
 {sides&&<ThresholdChart sides={sides} threshold={o.threshold}/>}
 <small>假设 1 USD ≈ 1 USDT，退出时 XYZ 仍取当前反向均价。多币安收特殊费，空币安支付。普通费默认 0，实际可能大幅改变净额。未计单腿失败、保证金与强平风险。</small>
 </section>
 <details><summary>派息依据 · 长桥采集 {time(selected.at,0)} · {selected.sample.length} 个历史样本</summary>
 <div className="df-history">{selected.sample.slice().reverse().map((p:{ex:string,value:number})=><div key={p.ex}><small>{p.ex}</small><i style={{width:(p.value/Math.max(...selected.sample.map((h:{value:number})=>h.value))*100)+'%'}}/><b>{num(p.value,4)}</b></div>)}</div>
 <p>优先使用已收录的未来派息记录。缺金额时取最近 3–5 次常规分配的中位数及四分位区间，iShares 取同月样本。排除同日多笔、零金额和单独标注的特别股息，BX 按其连续季度记录处理。周期日期按近期除息间隔中位数推算，未修正节假日。</p>
 <p>日历与预测不保证派发。币安可能另定 ETF 特殊费；XYZ 假定无直接分红。倒计时按美东除息前一日 20:00 换算，交易时段以最新公告为准。</p></details>
 </>:<section className="dd-alert">{k} · {selected.reason}，不推算金额和开仓点。</section>}
 <section><div className="dd-row"><h2>分红观察清单 <small>按预计除息日 · 默认退出基差与普通费为 0</small></h2><small>仅条件对比 · 不自动开仓</small></div>
 <div className="dd-scroll"><table><thead><tr>{['标的','除息日','依据','USD/份','多币安净额','空币安净额','条件方向','状态'].map(v=><th key={v}>{v}</th>)}</tr></thead>
 <tbody>{list.map(e=>{const r=summary(e);return <tr key={e.k} className={e.k===k?'dd-selected':''} onClick={()=>{pick(e.k);document.querySelector('.df-select')?.scrollIntoView({block:'center'});}}>
 <td><button>{e.k}</button></td><td>{e.ex??'—'}</td><td>{e.kind??'—'}</td><td>{num(e.amounts?.[1])}</td>
 {[0,1].map(i=><td key={i} className={color(r.sides?.[i].unit)}>{money(r.sides?.[i].unit)}</td>)}
 <td>{r.passes?direction(r.best!.dir):'观望'}</td><td>{r.reason}</td></tr>;})}</tbody></table></div>
 {optional&&<small><a href={sources.ishares}>{optional} · iShares 可能追加分配 ↗</a>　EWY、EWT、EWZ、ARTY 金额未核实，未计入预测。</small>}</section>
 </>;
}
