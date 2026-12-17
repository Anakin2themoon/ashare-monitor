'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {ArrowLeftRight,Download,RefreshCw,Search,SlidersHorizontal} from 'lucide-react';
import {CartesianGrid,Line,LineChart,ReferenceLine,ResponsiveContainer,Tooltip,XAxis,YAxis} from 'recharts';
import {analyze,cryptoDefaults,HOUR} from '../lib/crypto-funding.mjs';
import {startVisiblePolling} from '../lib/visible-polling';
import './crypto-funding.css';

type Raw={coin:string,bMark:number,bVol:number,hVol:number,bRate:number,hRate:number,hours:number,next:number,bAt:number,hAt:number,b:{at:number},h:{at:number},history?:[number,number|null,number|null][]};
type Feed={at:number,shared:number,rows:Raw[],fx:{bid:number,ask:number,at:number}|null};
type Quote=Extract<ReturnType<typeof analyze>,{best:unknown}>;
type Item={r:Raw,v:Partial<Omit<Quote,'reason'>> & {reason:string|null}};
const n=(v:number,d=2)=>Number.isFinite(v)?v.toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d}):'—';
const pct=(v:number,d=4)=>Number.isFinite(v)?n(100*v,d)+'%':'—';
const vol=(v:number)=>v>=1e8?n(v/1e8,2)+'亿':n(v/1e4,0)+'万';
const money=(v:number)=>(v>0?'+':'')+n(v);
const tone=(v:number)=>v>0?'cp-up':v<0?'cp-down':'';
const price=(v:number)=>n(v,v>100?2:v>=1?4:7);
const clock=(v:number,date=false)=>new Date(v+8*HOUR).toISOString().slice(date?5:11,date?16:19).replace('T',' ');
const pair=(d:number)=>d===1?'多 HL / 空币安':'多币安 / 空 HL';
const configs={bFee:'币安费率',hFee:'HL 费率',slip:'额外滑点'};
function History({r,d}:{r:Raw,d?:number}){
 const [spread,setSpread]=useState(false);
 const count=(r.history??[]).filter(([,b,h])=>b!=null&&h!=null);
 const aligned=count.filter(([,b,h])=>d&&(b!-h!)*d>0).length;
 const data=r.history?.map(([t,b,h])=>({t:clock(t,true),diff:b==null||h==null?null:(b-h)*100,b:b==null?null:b*100,h:h==null?null:h*100}))??[];
 return <div className="cp-chart">
 <div className="cp-row"><h3>{r.coin} · 已结算费率</h3><button className="cp-mode" onClick={()=>setSpread(!spread)} aria-pressed={spread}>{spread?'查看双边费率':'查看费率差'}</button></div>
 <div className="cp-row cp-legend">{spread?<small>币安 − HL · 正值有利于空币安</small>:<div className="cp-key"><span>Binance</span><span>Hyperliquid</span></div>}{d&&count.length>0&&<small>{pair(d)} 毛费差为正 {aligned}/{count.length} 期</small>}</div>
 <div className="cp-lines">{data.some(p=>spread?p.diff!=null:p.b!=null||p.h!=null)?<ResponsiveContainer width="100%" height="100%">
 <LineChart data={data} margin={{left:0,right:16,bottom:0,top:10}}>
 <CartesianGrid stroke="#e6ece6" vertical={false}/><ReferenceLine y={0} stroke="#9bac9d"/>
 <XAxis dataKey="t" minTickGap={17} tickFormatter={t=>t.slice(0,8)+'时'} axisLine={false} tickLine={false}/>
 <YAxis width={66} tickFormatter={v=>n(v,3)+'%'} domain={['auto','auto']} axisLine={false} tickLine={false}/>
 <Tooltip formatter={v=>n(Number(v),5)+'%'}/>
 {spread?<Line type="linear" dataKey="diff" name="币安 − HL" stroke="#51629c" strokeWidth={2} dot={{r:2}} isAnimationActive={false}/>:<><Line type="linear" dataKey="b" name="Binance" stroke="#c48a27" strokeWidth={2} dot={{r:2}} isAnimationActive={false}/>
 <Line type="linear" dataKey="h" name="Hyperliquid" stroke="#138269" strokeWidth={2} dot={{r:2}} isAnimationActive={false}/>
 </>}</LineChart></ResponsiveContainer>:<div className="cp-empty">等待完整结算记录</div>}</div>
 <small>近 72 小时 · 每 8 小时合计 · 缺失留空 {data.length?' · 截至 '+data[data.length-1].t:''}</small>
 </div>;
}
function Detail({item,hours}:{item:Item,hours:number}){
 const {v,r}=item;
 if(!v.best)return <div className="cp-empty">{r.coin} · {v.reason}，暂停试算</div>;
 const {best}=v;
 const items:[string,number][]=[['币安 × '+v.countB,best.b],['HL × '+v.countH,best.h],['开平手续费',-v.fees!],['盘口及滑点',-v.spread!-v.slip!]];
 const max=Math.max(.001,...items.map(x=>Math.abs(x[1])));
 return <div className="cp-detail">
 <div className="cp-row"><h3>{hours}h · {best.net>0?pair(best.d):'观望'}</h3><b className={tone(best.net)}>{money(best.net)} U</b></div>
 <div className="cp-sides">{v.sides?.map(s=><div key={s.d} className={s.net>0?'cp-positive':''}><small>{pair(s.d)}</small><b>{money(s.net)} U</b></div>)}</div>
 {items.map(([k,v])=><div className="cp-profit" key={k}><span>{k}</span><i><em style={{left:50+Math.min(v,0)/max*50+'%',width:Math.abs(v)/max*50+'%',background:v<0?'#ba705b':'#218775'}}/></i><b>{money(v)}</b></div>)}
 <small>{pair(best.d)} · 试算回本 {v.breakeven==null?'—':n(v.breakeven,1)+' h'}</small>
 <small className="cp-buffer">{best.net>0?'可承受不利基差变化 ':'回本仍需有利基差变化 '}{n(Math.abs(v.adverse!)/r.bMark*10000,2)} bp</small>
 </div>;
}
export default function CryptoFunding({now}:{now:number}){
 const [feed,setFeed]=useState<Feed|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[auto,setAuto]=useState(true);
 const [sort,setSort]=useState('volume'),[q,setQ]=useState(''),[only,setOnly]=useState(false),[choice,setChoice]=useState(''),[opts,setOpts]=useState(cryptoDefaults);
 const lock=useRef(false);
 const refresh=useCallback(async()=>{
  if(lock.current)return;
  lock.current=true;setBusy(true);
  try{
   const res=await fetch('/api/crypto-funding',{cache:'no-store',signal:AbortSignal.timeout(10000)});
   if(!res.ok)throw Error();
   const data=await res.json() as Feed;
   if(!Array.isArray(data.rows)||!Number.isSafeInteger(data.at))throw Error();
   setFeed(data);setError('');
  }catch{setError('行情请求失败，暂停收益试算');setFeed(null);}
  finally{setBusy(false);lock.current=false;}
 },[]);
 useEffect(()=>{void refresh();},[refresh]);
 useEffect(()=>{if(auto)return startVisiblePolling(document,refresh,20000);},[auto,refresh]);
 const stale=!!feed&&(now<feed.at||now-feed.at>100000);
 const all:Item[]=!feed||stale?[]:feed.rows.map(r=>({r,v:analyze(r,feed.fx,now,opts)}));
 const score=({r,v}:Item)=>sort==='net'?v.best?.net??-Infinity:sort==='edge'?v.edge??-Infinity:Math.min(r.bVol,r.hVol);
 const list=all.filter(({r,v})=>r.coin.includes(q.trim().toUpperCase())&&(!only||(v.best?.net??0)>0)).sort((a,b)=>score(b)-score(a));
 const valid=all.filter(x=>x.v.best),positive=valid.filter(x=>x.v.best!.net>0);
 const selected=list.find(x=>x.r.coin===choice)??list.find(x=>x.v.best)??list[0];
 const top=valid.sort((a,b)=>b.v.best!.net-a.v.best!.net)[0];
 const changeSort=(k:string)=>{setSort(k);setChoice('');};
 function download(){
  const rows=[['币种','快照北京时间','币安24h USDT','HL 24h USD','币安周期h','币安8h%','HL8h%','持有h','多币安净U','空币安净U','方向或状态','每腿上限U','币安bp','HLbp','滑点bp'],...list.map(({r,v})=>[r.coin,clock(feed!.at,true),r.bVol,r.hVol,r.hours,v.best?pct(v.b8!,6):'',v.best?pct(v.h8!,6):'',opts.hours,v.sides?.[1].net,v.sides?.[0].net,v.reason||(v.best!.net>0?pair(v.best!.d):'观望'),opts.perLeg,opts.bFee,opts.hFee,opts.slip])];
  const link=document.createElement('a');link.href=URL.createObjectURL(new Blob(['\ufeff'+rows.map(a=>a.join(',')).join('\n')],{type:'text/csv;charset=utf-8'}));link.download='crypto-funding-'+feed!.at+'.csv';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);
 }
 return <div className="cp">
 <div className="cp-row cp-heading"><h2><ArrowLeftRight size={17}/>Binance × Hyperliquid <small>原生永续 · HL</small></h2>
 <div className="cp-actions"><small>{feed?'快照 '+clock(feed.at):'等待快照'} · 北京时间</small>
 <button onClick={()=>setAuto(!auto)} aria-pressed={auto}>{auto?'自动刷新':'已暂停'}</button>
 <button aria-label="刷新加密行情" disabled={busy} onClick={refresh}><RefreshCw size={14} className={busy?'spinning':''}/></button>
 <button aria-label="导出加密行情" disabled={!list.length} onClick={download}><Download size={14}/></button></div></div>
 <div className="cp-kpis">
 <div><small>双平台同币合约</small><strong>{stale?'—':feed?.shared??'—'}</strong><small>筛选两边日成交均 ≥ 500 万</small></div>
 <div><small>通过盘口校验</small><strong>{valid.length} <span>/ {all.length}</span></strong><small>按较低成交额取前 20</small></div>
 <div><small>{opts.hours}h 扣费后为正</small><strong>{positive.length} <span>组</span></strong><small>每腿上限 {n(opts.perLeg,0)} U · 等币量</small></div>
 <div><small>{top?top.r.coin+' · ':''}最高试算净额</small><strong>{top?money(top.v.best!.net):'—'} <span>U</span></strong><small>{top&&top.v.best!.net>0?pair(top.v.best!.d):'观望'}</small></div></div>
 <div className="cp-row">
 <div className="cp-switch">{[8,24,72,168].map(h=><button key={h} aria-pressed={h===opts.hours} onClick={()=>setOpts({...opts,hours:h})}>{h<48?h+' 小时':h/24+' 天'}</button>)}</div>
 <details className="cp-settings"><summary><SlidersHorizontal size={14}/> 每腿 {n(opts.perLeg,0)} U · 费率 {n(opts.bFee,1)} / {n(opts.hFee,1)} bp · 滑点 {n(opts.slip,1)} bp</summary>
 <div><label>每腿上限 U<input type="number" min="1" step="100" value={Number.isFinite(opts.perLeg)?opts.perLeg:''} onChange={e=>setOpts({...opts,perLeg:e.target.valueAsNumber})}/></label>{(Object.keys(configs) as (keyof typeof configs)[]).map(k=><label key={k}>{configs[k]} bp<input type="number" min="0" max="100" step="0.1" value={Number.isFinite(opts[k])?opts[k]:''} onChange={e=>setOpts({...opts,[k]:e.target.valueAsNumber})}/></label>)}<button onClick={()=>setOpts(cryptoDefaults)}>重置</button></div></details></div>
 {(error||stale||!all.length)&&<div className="cp-empty" role="status">{error||(stale?'快照已过期，暂停试算':feed?'当前无符合流动性门槛的配对':'正在读取双边行情…')}</div>}
 {selected&&<><div className="cp-grid"><History r={selected.r} d={selected.v.best?.d}/><Detail item={selected} hours={opts.hours}/></div>
 {selected.v.best&&<div className="cp-exec">{([['每腿币量',Number(selected.v.qty!.toPrecision(10))+' '+selected.r.coin],['币安均价 / 下次结算',price(selected.v.best.bEntry)+' · '+clock(selected.r.next).slice(0,5)],['HL 均价 / 下次结算',price(selected.v.best.hEntry)+' · '+clock(selected.v.nextH!).slice(0,5)],['净额 / 总预算',pct(selected.v.best.roi,3)],['盘口时间 · 币安 / HL',clock(selected.r.b.at)+' / '+clock(selected.r.h.at)]]).map(([k,v])=><div key={k}><small>{k}</small><b>{v}</b></div>)}</div>}</>}
 <section><div className="cp-row"><div className="cp-search"><Search size={14}/><input type="search" value={q} placeholder="搜索币种" aria-label="搜索币种" onChange={e=>setQ(e.target.value)}/></div>
 <div className="cp-actions"><label><input type="checkbox" checked={only} onChange={()=>setOnly(!only)}/> 仅正净额</label>
 <select aria-label="加密合约排序" value={sort} onChange={e=>changeSort(e.target.value)}><option value="volume">双边成交额 ↓</option><option value="edge">费率差 ↓</option><option value="net">试算净额 ↓</option></select></div></div>
 <div className="cp-scroll"><table><thead><tr><th>币种</th><th>24h 成交额 · 币安 / HL</th><th>币安 / 8h</th><th>HL / 8h</th><th>绝对差 bp</th><th>方向</th><th>资金费 U</th><th>成本 U</th><th>{opts.hours}h 净额 U</th></tr></thead>
 <tbody>{list.map(({r,v})=><tr key={r.coin} className={r.coin===selected?.r.coin?'cp-current':''} onClick={()=>{setChoice(r.coin);document.querySelector('.cp-grid')?.scrollIntoView({block:'nearest'});}}>
 <td><button aria-pressed={r.coin===selected?.r.coin}>{r.coin}</button></td>
 <td>{vol(r.bVol)} / {vol(r.hVol)}<i className="cp-vol"><em style={{width:100*r.bVol/(r.bVol+r.hVol)+'%'}}/></i></td>
 {v.best?<><td title={pct(r.bRate,6)+' / '+r.hours+'h'}>{pct(v.b8!)}<small>{r.hours}h 一次</small></td>
 <td title={pct(r.hRate,6)+' / 1h'}>{pct(v.h8!)}<small>1h 一次</small></td>
 <td>{n(v.edge!*1e4)}</td><td>{v.best.net>0?pair(v.best.d):'观望'}</td>
 <td>{money(v.best.gross)}</td><td>{n(v.cost!)}</td><td className={tone(v.best.net)}><b>{money(v.best.net)}</b></td></>:<td colSpan={7}>{v.reason}</td>}</tr>)}</tbody></table></div>
 {!list.length&&<p>暂无符合条件的配对</p>}
 <small>点击币种查看双向测算 · 成交额按 USDT / USD 近似比较 · 不是下单信号</small>
 </section>
 <details className="cp-notes"><summary>计算口径与风险</summary>
 <p>仅匹配同代码、相同计量单位的 USDT 永续与 Hyperliquid 原生币永续，排除暂停、倍率及指数价偏离超过 5% 的合约。采集器每分钟更新，HL 费率和日成交额按收到时间标记。盘口相差超过 5 秒、快照或行情超过 100 秒时暂停试算。</p>
 <p>8h 费率仅用于对比。资金费按未来结算次数乘当前费率估值，币安使用标记价，HL 使用预言机价，USDC 收支按现货买卖价折算。正费率由多头付给空头。回本时间按平均速率折算。基差变化按净额除以每腿币安标记名义估算，假设其他成本不变。</p>
 <p>假设价格、费率和深度不变，按两边前 20 档等币量买卖，扣双边开平手续费、价差和额外滑点。费率参数为假设，未计基差变化、转账、保证金及强平风险。缺少完整结算或周期变化时曲线留空。</p></details>
 </div>;
}
