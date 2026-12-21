'use client';
import {memo,useEffect,useMemo,useState} from 'react';
import {CartesianGrid,Line,LineChart,ReferenceArea,ReferenceLine,ResponsiveContainer,Tooltip,XAxis,YAxis} from 'recharts';
import {defaults,symbols,series,MIN,windows,replay,decision,projection,plan,estimates,bookIssue,valid} from '../lib/dividend.mjs';
import {startVisiblePolling} from '../lib/visible-polling';
import './dividend-desk.css';
import DividendPair from './dividend-pair';
import DividendForecast from './dividend-forecast';

type Options=typeof defaults;
type Point={at:number,gap:number|null};
const fmt=(n?:number|null,d=3)=>n==null||!Number.isFinite(n)?'—':n.toFixed(d);
const signed=(n=NaN)=>(n>0?'+':'')+fmt(n);
const tone=(n=NaN)=>n>0?'dd-pos':n<0?'dd-neg':'';
const time=(t:number,start=11,end=16)=>new Date(t+480*MIN).toISOString().slice(start,end).replace('T',' ');
const direction=(d:number)=>d===1?'多币安 / 空 XYZ':'空币安 / 多 XYZ';
const special=(d:any)=>d.bf.find((v:any)=>v[3]==='Special');
const amount=(d:any)=>{const [,rate,mark]=special(d);return -rate*mark;};
const fields={qty:'每腿份数',bFee:'币安费 bp',xFee:'XYZ 费 bp',slip:'单腿滑点 bp',fx:'USDC → U',threshold:'门槛 U/份'};

function withGaps(points:Point[]){
 return points.flatMap((p,i)=>i>0&&points[i-1].at+MIN<p.at?[{at:p.at-MIN,gap:null},p]:[p]);
}
function Curve({points,T,a,b}:{points:Point[],T?:number,a?:number,b?:number}){
 const lo=points[0]?.at,hi=points.at(-1)?.at??0;
 if(!points.some(p=>p.gap!=null))return <div className="dd-empty">无双边成交数据，暂停计算</div>;
 return <div className="dd-plot"><ResponsiveContainer width="100%" height="100%">
 <LineChart data={points} margin={{left:0,right:19,top:16,bottom:0}}>
  <CartesianGrid stroke="#eaf0e8" vertical={false}/>
  <XAxis dataKey="at" type="number" domain={['dataMin','dataMax']} tickFormatter={t=>time(t)} minTickGap={21} tickCount={7} tickLine={false} axisLine={false}/>
  <YAxis width={51} tickLine={false} axisLine={false} domain={['auto','auto']} tickFormatter={v=>fmt(v,2)}/>
  <Tooltip labelFormatter={v=>time(Number(v),5)} formatter={v=>[fmt(Number(v),4),'基差 U']}/>
  {T&&<ReferenceArea x1={T-30*MIN} x2={T+MIN} fill="#edb66a" fillOpacity={0.18}/>}
  {T&&<ReferenceLine x={T} stroke="#b17831" label={{value:'T',position:'insideTopRight',fill:'#9e6920'}}/>}
  <ReferenceLine y={0} stroke="#a9b5ac" strokeDasharray="4 3"/>
  {[a,b].map((t,i)=>t&&t>=lo&&t<=hi?<ReferenceLine key={i} x={t} stroke={i?'#606ca0':'#15816c'} strokeDasharray="4 3"/>:null)}
  <Line dataKey="gap" type="linear" stroke="#137966" strokeWidth={1.8} dot={points.length<100?{r:1.9}:false} isAnimationActive={false}/>
 </LineChart></ResponsiveContainer></div>;
}
function Bars({items}:{items:[string,number][]}){
 const max=Math.max(0.001,...items.map(v=>Math.abs(v[1])));
 return <div>{items.map(([k,v])=><div className="dd-bar" key={k}><span>{k}</span><i><em style={{width:Math.abs(v)/max*50+'%',left:(v>=0?50:50+v/max*50)+'%',background:v<0?'#c16d53':'#218775'}}/></i><b className={tone(v)}>{signed(v)}</b></div>)}</div>;
}
function Historical({ticker,d,o,dir}:{ticker:string,d:any,o:Options,dir:number}){
 const T=d.special,rows=windows(d,ticker);
 const [range,setRange]=useState([rows[0].entry,rows[0].exit]),[a,b]=range;
 const [zoom,setZoom]=useState(false);
 const points=useMemo(()=>series(d,o.fx),[d,o.fx]);
 const r=replay(d,points,a,b,o);
 const net=(dir===1?r.up:r.down)??NaN;
 const values=estimates[ticker as keyof typeof estimates];
 const pick=(i:number)=><select aria-label={i?'退出时间':'入场时间'} value={range[i]} onChange={e=>{const t=+e.target.value;setRange(i?[a,t]:[t,b]);setZoom(false);}}>
 {points.map((p:Point)=><option key={p.at} value={p.at}>{time(p.at,5)} {p.gap===null?'· 缺价':''}</option>)}</select>;
 return <>
 <div className="dd-kpis">
 <div>结算 T · 北京时间<strong>{time(T,5)}</strong><small>{d.step} 分钟 K 线 · {new Date(T).getUTCFullYear()}</small></div>
 <div>公告估算 · U/份<strong>{values?fmt(values[1],4):'—'}</strong><small>{values?'初值 '+fmt(values[0],4)+' → 修订':'未收录事前估算'}</small></div>
 <div>特殊费实结 · 币安多头<strong>{signed(amount(d))}</strong><small>费率 {fmt(special(d)[1]*100,4)}%</small></div>
 <div>所选窗口 · 扣费后 U/份<strong className={r.reason||r.thin?'':tone(net)}>{r.reason?'—':signed(net)}</strong><small>{r.reason||(r.thin?'量不足 · 仅理论值':fmt(o.qty,2)+' 份约 '+signed(net*o.qty)+' U')}</small></div>
 </div>
 <div className="dd-grid">
 <section><div className="dd-row"><h2>双边基差 <small>币安 − XYZ 折算 · U</small></h2>{d.step===1&&<button className="dd-lite" onClick={()=>setZoom(!zoom)}>{zoom?'查看全段':'放大结算段'}</button>}</div>
 <Curve points={zoom?points.filter((p:Point)=>Math.abs(p.at-T)<=75*MIN):points} T={T} a={a} b={b}/>
 <div className="dd-row"><small><i className="dd-key"/> 只减仓 {time(T-30*MIN)} – {time(T+MIN)}</small><small><span className="dd-pos">┊ 入场 {time(a)}</span>　<span style={{color:'#606ca0'}}>┊ 退出 {time(b)}</span></small></div></section>
 <section><h2>损益拆分 <small>每份 · {direction(dir)}</small></h2>
 <div className="dd-range">{pick(0)} → {pick(1)}</div>
 {r.reason?<div className="dd-empty">{r.reason}</div>:<>
 <Bars items={[[ '基差变化',dir*r.change!],['特殊费',dir*r.sp],['普通费',dir*r.ordinary],['费及滑点',-r.cost!]]}/>
 <div className="dd-row dd-sum"><span>基差 {fmt(r.entry)} → {fmt(r.exit)}</span><b className={tone(net)}>{signed(net)} U</b></div>
 <small className={r.thin?'dd-neg':''}>双边最小柱成交量 {fmt(r.volume)} 份 {r.thin?'· 不足目标数量':''}</small></>}
 </section></div>
 <section><div className="dd-row"><h2>开平仓窗口 <small>事后推演 · 点击时段切换</small></h2><small>北京时间 · 柱起点标记，取末笔价　<a href="/dividend-replay-v1.md" download>默认参数全表 ↓</a></small></div>
 <div className="dd-scroll"><table><thead><tr>{['时段','入 → 出','入场基差','退出基差','多币安 U/份','空币安 U/份','最小量 / 份','状态'].map(v=><th key={v}>{v}</th>)}</tr></thead>
 <tbody>{rows.map(w=>{
  const v=replay(d,points,w.entry,w.exit,o);
  return <tr key={w.entry} onClick={()=>{setRange([w.entry,w.exit]);setZoom(false);}} className={a===w.entry&&b===w.exit?'dd-selected':''}>
  <td><button>{w.label}</button></td><td>{time(w.entry)} → {time(w.exit)}</td><td>{fmt(v.entry)}</td><td>{fmt(v.exit)}</td>
  {[v.up,v.down].map((n,i)=><td key={i} className={v.thin?'':tone(n)}>{v.reason?'—':signed(n)}</td>)}<td>{fmt(v.volume)}</td>
  <td className={v.thin?'dd-neg':''}>{v.reason||(v.thin?'量不足':'末笔模拟')}</td></tr>;
 })}</tbody></table></div>
 <small>结算后新开仓不计特殊费。无历史盘口，成交量达标也不能证明能按末笔价成交。</small></section>
 {d.step===1&&d.x.length>0&&<section><h2>按当时信息筛选 <small>信号柱收盘判断 · 下一柱末笔模拟入场 · T+5 柱退出</small></h2>
 <div className="dd-signals">{[-716,-46,1].map(offset=>{
  const v=decision(ticker,d,points,offset,o);
  return <div key={offset}><small>{time(T+offset*MIN,5)} → {time(T+(offset+1)*MIN)} 入场观察</small>
  <b>{v.dir?direction(v.dir):'跳过'} · 预期 {v.expected==null?'—':signed(v.expected)}</b>
  <span>{v.reason||('模拟净额 '+signed(v.dir===1?v.result?.up:v.result?.down)+' U/份')}</span></div>;
 })}</div><small>假设退出基差和普通费为 0。跨结算只用信号时已公布金额，恢复后仅看基差。规则为事后设计，尚无样本外验证。</small></section>}
 </>;
}
const MemoHistorical=memo(Historical);
function Live({row,o,dir,now}:{row:any,o:Options,dir:number,now:number}){
 const raw=projection(row,now,o,dir);
 const v='points' in raw ? raw : {...raw,points:undefined,B:null,X:null,entry:null,boundary:null,n:0,scenarios:undefined,exitX:null};
 const [date,setDate]=useState(''),[cash,setCash]=useState(''),[target,setTarget]=useState('0'),[carry,setCarry]=useState('0');
 const T=Date.parse(date+':00+08:00');
 const sim=plan(v,o,dir,T,now,+cash,target===''?NaN:+target,carry===''?NaN:+carry);
 return <>
 <section><div className="dd-row"><h2>双边深度 <small>每分钟采集 · 15 档内按量加权</small></h2><small>未来分红需核实 · 无自动开仓</small></div>
 {!bookIssue(row,now)&&<div className="dd-kpis">
 {[row.b,row.x].map((s,i)=><div key={i}>{i?'XYZ · USDC':'币安 · USDT'}<strong>{fmt(s.bids[0][0])} / {fmt(s.asks[0][0])}</strong><small>买一 / 卖一 · {time(s.at,11,19)}</small></div>)}
 <div>入场基差 · U<strong>{fmt(v.entry)}</strong><small>{fmt(v.B)} − {fmt(v.X)} × {o.fx}</small></div>
 <div>达到门槛所需中间基差<strong>{dir===1?'≥':'≤'} {fmt(v.boundary)}</strong><small>净目标 {fmt(o.threshold)} U/份</small></div>
 </div>}
 {v.reason&&<div className="dd-alert">{v.reason} · 暂停 10 分钟预测</div>}
 </section>
 {v.points&&<div className="dd-grid"><section><h2>近 3 小时成交基差 <small>仅完整分钟</small></h2><Curve points={withGaps(v.points)}/></section>
 <section><h2>未来 10 分钟 <small>{v.n} 段 · {direction(dir)}</small></h2>
 {v.scenarios?<><Bars items={v.scenarios.map((s:any,i:number)=>[['P10','P50','P90'][i],s.net])}/>
 <table><thead><tr><th>分位</th><th>中间基差</th><th>币安退出</th><th>净额 U/份</th></tr></thead><tbody>{v.scenarios.map((s:any,i:number)=><tr key={i}><td>{['P10','P50','P90'][i]}</td><td>{fmt(s.gap)}</td><td>{fmt(s.price)}</td><td className={tone(s.net)}>{signed(s.net)}</td></tr>)}</tbody></table>
 <small>固定 XYZ 退出 {fmt(v.exitX)} 与盘口宽度，假设无资金费或分红。跨整点须另核费用。分位为近期变化情景，未经预测验证。</small></>:<div className="dd-empty">样本不足</div>}</section></div>}
 <section><h2>下次分红试算 <small>手动假设 · 不沿用上次实结　<a href="https://www.binance.com/en/support/announcement/list/00000000000000000049">查询公告 ↗</a></small></h2>
 <div className="dd-fields">
 <label>结算时间 T · 北京<input type="datetime-local" value={date} onChange={e=>setDate(e.target.value)}/></label>
 <label>预估分红 U/份<input type="number" step="any" value={cash} onChange={e=>setCash(e.target.value)}/></label>
 <label>退出基差 U<input type="number" step="any" value={target} onChange={e=>setTarget(e.target.value)}/></label>
 <label>多币安普通费净收 U/份<input type="number" step="any" value={carry} onChange={e=>setCarry(e.target.value)}/></label>
 </div>
 <div className="dd-signals">{['观察 −46m','入场模拟 −45m','仅减仓 −30m','结算 T','复查 +1m','退出模拟 +5m'].map((k,i)=><div key={k}>{k}<b>{sim.clock?time(sim.clock[i],5):'—'}</b></div>)}</div>
 {sim.reason?<small>{sim.reason}</small>:<><div className="dd-kpis">
 <div>币安入场门槛<strong>{dir===1?'≤':'≥'} {fmt(sim.limit)}</strong></div><div>保本退出基差<strong>{fmt(sim.breakEven)}</strong></div>
 <div>币安假设退出价<strong>{fmt(sim.price)}</strong></div><div>当前入场 → 净额 U/份<strong>{signed(sim.unit)}</strong><small>合计 {signed(sim.unit!*o.qty)} U</small></div></div>
 <small>以当前 XYZ 两侧深度为假设锚点。分红、时间与普通费均须另行核实，临近 T 时需重估双边价格和可开仓状态。</small></>}
 </section></>;
}
function Desk(){
 const [archive,setArchive]=useState<any>(),[feed,setFeed]=useState<any>(),[now,setNow]=useState(Date.now);
 const [future,setFuture]=useState(true);
 const [ticker,setTicker]=useState('EWY'),[live,setLive]=useState(false),[dir,setDir]=useState(1),[o,setOptions]=useState(defaults);
 useEffect(()=>{
  fetch('/dividend-archive.json').then(r=>r.json()).then(setArchive).catch(()=>setArchive({}));
  let active=true,loading=false;
  const load=async()=>{
   if(loading||!active||document.hidden)return;
   loading=true;
   try{const r=await fetch('/api/dividends',{cache:'no-store',signal:AbortSignal.timeout(9000)});const data=r.ok?await r.json() as {rows?:Record<string,unknown>}:null;
    if(active)setFeed(data?.rows?data:{error:'行情服务不可用'});
   }catch{if(active)setFeed({error:'快照请求失败'});}
   loading=false;
   if(active)setNow(Date.now());
  };
  void load();
  const stop=startVisiblePolling(document,load,15000);
  const id=setInterval(()=>setNow(Date.now()),1000);
  return ()=>{active=false;stop();clearInterval(id);};
 },[]);
 const row=feed?.rows?.[ticker]??(feed?.error?{error:feed.error}:undefined),d=archive?.[ticker];
 return <div className="dd">
 <div className="dd-row"><div className="dd-switch"><button aria-pressed={!live&&!future} onClick={()=>{setLive(false);setFuture(false);}}>历史回放</button><button aria-pressed={live&&!future} onClick={()=>{setLive(true);setFuture(false);}}>实时基差</button><button aria-pressed={future} onClick={()=>setFuture(true)}>未来分红</button></div>
 <small>{future?'派息日历 · 双向净额':<>{ticker} · {bookIssue(row,now)??'双边盘口 '+time(Math.min(row.b.at,row.x.at),11,19)}</>} · 北京时间</small></div>
 {future&&<DividendPair now={now}/>}
 {!future&&<><div className="dd-strip">{symbols.map(k=>{
 const data=archive?.[k],book=feed?.rows?.[k];
 const forecast=live?projection(book,now,o,dir):null;
 const status=forecast&&'scenarios' in forecast&&Array.isArray(forecast.scenarios)?'P50 '+signed(forecast.scenarios[1].net)+' U':feed?.error??forecast?.reason;
 return <button key={k} aria-pressed={k===ticker} onClick={()=>setTicker(k)}><b>{k}</b><small>{live?status:data?time(data.special,5,10)+' · '+fmt(-special(data)[1]*100,2)+'%':'—'}</small></button>;
 })}</div>
 <div className="dd-row"><div className="dd-switch">{[1,-1].map(s=><button key={s} aria-pressed={s===dir} onClick={()=>setDir(s)}>{direction(s)}</button>)}</div>
 <small>等份对冲 · {live?'10 分钟净额 / 份':'历史特殊费绝对值 ≥ 1%'} · 仅研究</small></div></>}
 <details><summary>参数　{fmt(o.qty,2)} 份 · 手续费 {o.bFee} / {o.xFee} bp · 滑点 {o.slip} bp · 汇率 {o.fx} · 门槛 {o.threshold} U/份</summary>
 <div className="dd-fields">{(Object.keys(fields) as (keyof Options)[]).map(k=><label key={k}>{fields[k]}<input type="number" min="0" step="any" value={Number.isFinite(o[k])?o[k]:''} onChange={e=>setOptions({...o,[k]:e.target.valueAsNumber})}/></label>)}<button className="dd-lite" onClick={()=>setOptions(defaults)}>恢复默认</button></div>
 <small>费用为假设，每腿开平各扣一次。USDC 以手动固定汇率折为 USDT，1 bp = 0.01%。</small></details>
 {!valid(o)?<div className="dd-alert">请检查数量、汇率和费用</div>:future?<DividendForecast feed={feed} now={now} o={o}/>:live?<Live key={ticker} row={row} now={now} o={o} dir={dir}/>:d?<MemoHistorical key={ticker} ticker={ticker} d={d} o={o} dir={dir}/>:<div className="dd-empty">{archive?'历史文件不可用':'读取历史…'}</div>}
 <details><summary>数据范围、计算方式与风险</summary>
 <p>截至 2026-12-16，筛查 90 个同代码合约，各取最近至多 500 条币安资金费记录，另含附件 ARTY。合约存续与数据长度不同，覆盖有限。缺分钟历史的事件按原有粒度展示。</p>
 <p>多币安净额 = 退出基差 − 入场基差 + 特殊费 + 普通费 − 双边开平成本。反向时成本仍扣除。XYZ 普通费使用前一分钟币安指数作预言机代理。特殊费按实结费率和标记价核算。</p>
 <p>实时盘口超过 90 秒或双边时差超过 5 秒即停算。分位来自不重叠的 10 分钟基差变化。未检查账户限额、强平或单腿失败。实际只减仓及恢复时间以交易所公告为准。</p>
 <a href="https://www.binance.com/en/support/faq/detail/7ced719b5e9a4859a1864c2fe657309f">币安规则 ↗</a>　<a href="https://docs.trade.xyz/perpetuals/corporate-actions/">XYZ 公司行动 ↗</a>　<a href="/dividend-archive.json" download>下载事件数据 ↓</a>　<a href="/dividend-screen.json" download>筛选记录 ↓</a></details>
 </div>;
}
export default memo(Desk);
