import {useState,useEffect} from 'react'
import {startVisiblePolling} from '../lib/visible-polling'
import {simulatePair, livePair, decemberWindow, type PairFeed, type Leg,decemberEx,decemberEnded} from '../lib/dividend-pair'

const pairs = [['SQQQ','TQQQ','ProShares','纳斯达克 100'],['SOXS','SOXL','Direxion','NYSE 半导体']]
const fields = {nav:'昨收 NAV · U',dividend:'预估派息 · U/份',premium:'入场溢价 · bp',compensation:'空头补偿比例 %',funding:'资金费 bp/h'}
const example = {nav:100,dividend:0.2,premium:-10,compensation:100,funding:-0.2}
const fmt = (n:number|null) => n === null ? '—' : n.toFixed(3)
const parse = (v:string) => v.split(/[,，]/).map(t=>t.trim()?Number(t):NaN)

type Market={quotes?:PairFeed,now:number}
const time=(t:number)=>new Date(t).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false})
function PairForm({pair,quotes,now}:{pair:string[]}&Market) {
  const [live,setLive]=useState(true)
  const keys=pair.slice(0,2)
  const market=livePair(quotes?.[pair[0]],quotes?.[pair[1]],now)
  const [shock,setShock]=useState(0)
  const [legs,setLegs] = useState<Leg[]>([example,{...example,dividend:0.1}])
  const [gross,setGross] = useState(10000)
  const [move,setMove] = useState(1)
  const [cost,setCost] = useState(2)
  const [path,setPath] = useState('2,-1')
  const [hours,setHours] = useState('3,24,17')
  const calendar=decemberWindow(pair[0],now)
  const [scenario,setScenario]=useState('')
  const livePath=scenario||calendar?.remaining.map((_,i)=>i?0:market.move??0).join(',')||''
  const eventError=live&&(!calendar||keys.some(k=>{
    const f=quotes?.[k]?.forecast
    return f?.record&&f.record.ex!==calendar.ex
  }))
  const active=live?market.legs?.map(l=>({...l,schedule:{...l.schedule,rate:l.schedule.rate-shock*l.schedule.interval}})):legs
  const s = {inverse:active?.[0]??legs[0],bull:active?.[1]??legs[1],gross,intraday:live?market.move??NaN:move,closes:parse(live?livePath:path),hours:live?calendar?.hours??[]:parse(hours),cost}
  const base = simulatePair(s,false)
  const adjusted = simulatePair(s,true)
  const numberField = (label:string,value:number,set:(n:number)=>void) =>
    <label key={label}>{label}<input type="number" step="any" value={Number.isFinite(value)?value:''} onChange={e=>set(e.target.valueAsNumber)}/></label>
  return <>
    <div className="dd-switch"><button aria-pressed={live} onClick={()=>setLive(true)}>Bitget 实时试算</button><button aria-pressed={!live} onClick={()=>setLive(false)}>手动情景</button></div>
    {live?<><div className="dd-scroll"><table><thead><tr><th>空头 · USDT</th><th>买一 / 份数</th><th>指数价</th><th>资金费 bp / 周期</th><th>下次结算 · 北京</th><th>派息依据</th><th>每份 U / bp</th><th>行情时间</th></tr></thead>
      <tbody>{keys.map((k,i)=>{
        const q=quotes?.[k],f=q?.forecast,l=market.legs?.[i]
        if(!q||now-q.at>=90000||q.at>now||q.next<=now)return <tr key={k}><td>{k}</td><td colSpan={7}>等待有效报价</td></tr>
        return <tr key={k}><td>{k}</td><td>{q.bid} / {q.size}</td><td>{fmt(q.index)}</td><td>{fmt(q.rate)} / {q.interval}h</td><td>{time(q.next)}</td><td>{l?(f?.record?f.record.ex+' 长桥记录':f?.sample.length+' 次历史中位数'):'—'}</td><td>{l?fmt(l.dividend)+' / '+fmt(l.dividend/q.index*10000):'—'}</td><td>{time(q.at)}</td></tr>
      })}</tbody></table></div>
      <small>{pair[2]} · {pair[3]}　{decemberEnded(pair[0],now)?decemberEx(pair[0])+' 除息已过，实时试算停止，可改用手动情景':pair[0]==='SQQQ'?'2026-12-23 除息，Bitget 预计北京时间 09:00 扣款':'2026-12-29 为发行商候选日，须确认基金名单与平台安排'}。长桥普通派息与 Yahoo 拆股、前收交叉核对，取最近至多四次非零派息率中位数，可能高估或漏掉特别分配。<br/>
      以两腿指数价相对美股前收的变化推算指数涨跌，按买一开空。假设按实际股息全额扣回，普通费率按当前周期延续，仅计持仓内结算。默认指数从现在持平至除息日美股开盘，清空涨跌路径可恢复默认。<br/>北京时间配平点　{calendar?.remaining.map(time).join(' · ')??'已过期'}</small>
      {keys.map(k=>{const f=quotes?.[k]?.forecast;return f&&<div key={k}><small>{k} · {time(f.at)} 更新 · {f.date} 收盘 {fmt(f.close)} · 历史 bp　{f.sample.map(r=>r.ex+' / '+fmt(r.bp)).join('　')}</small></div>})}
    </>:<><p><small>手动示例独立于实时数据，需自行核对净值、基差及股息扣回比例。</small></p>
    {legs.map((leg,i)=><div className="dd-fields" key={pair[i]}>
      <b>空 {pair[i]}</b>
      {(Object.keys(fields) as (keyof typeof fields)[]).map(k=>numberField(pair[i]+' '+fields[k],leg[k],n=>setLegs(legs.map((l,j)=>j===i?{...l,[k]:n}:l))))}
    </div>)}</>}
    <div className="dd-fields">
      {numberField('开仓总额 · U',gross,setGross)}
      {live?numberField('每腿资费下调 bp/h',shock,setShock):numberField('指数开仓时涨跌 %',move,setMove)}
      {numberField('单边费滑 · bp',cost,setCost)}
      <label>逐日收盘涨跌 %<input value={live?scenario:path} placeholder={live?parse(livePath).map(fmt).join(','):''} onChange={e=>live?setScenario(e.target.value):setPath(e.target.value)}/></label>
      <label>各段持仓小时<input readOnly={live} value={live?calendar?.hours.map(h=>h.toFixed(2)).join(',')??'':hours} onChange={e=>setHours(e.target.value)}/></label>
    </div>
    <small>涨跌均相对各自前收。用逗号分隔，从开仓当天填到除息前最后收盘，每个收盘配平一次。小时数多填一段至除息退出。正资费为空头收入。</small>
     {eventError?<p className="dd-neg">当前不在已核对的配平窗口内或记录日期不符，实时净额停算。</p>:live&&market.error?<p className="dd-neg">{market.error}</p>:!base||!adjusted?<p className="dd-neg">检查输入、时段数量及除息后净值是否为正。</p>:<>
      {live&&market.depth&&(base.entry.qa>market.depth[0]||base.entry.qb>market.depth[1])&&<p className="dd-neg">买一深度不足，以下仅为理论值，未计额外冲击。</p>}
      <div className="dd-kpis">
        <div>开仓空 {pair[0]} · U<strong>{fmt(base.entry.inverse)}</strong>{fmt(base.entry.qa)} 份</div>
        <div>开仓空 {pair[1]} · U<strong>{fmt(base.entry.bull)}</strong>{fmt(base.entry.qb)} 份</div>
        <div>等额双空时指数涨 1% · U<strong>{fmt(base.entry.equalDelta/100)}</strong>一阶损益</div>
        <div>除息幅度 · bp<strong>{base.bp.map(fmt).join(' / ')}</strong>{pair[0]} / {pair[1]}</div>
      </div>
      <div className="dd-scroll"><table><thead><tr><th>收盘配平</th><th>调前指数涨 1% · U</th><th>{pair[1]} 增空 + / 减空 − · U</th><th>调后空仓 · 份</th></tr></thead>
      <tbody>{[base,adjusted].map((v,j)=>v.steps.map((t,i)=>j&&i<v.steps.length-1?null:
        <tr key={j+'-'+i}><td>第 {i+1} 次 {i===v.steps.length-1?(j?'扣息后重置':'含息重置'):''}</td><td>{fmt(t.delta/100)}</td><td>{fmt(t.trade)}</td><td>{fmt(t.target)}</td></tr>))}</tbody></table></div>
      <div className="dd-scroll"><table><thead><tr><th>末次重置 / 派息</th><th>基差 U</th><th>除息 U</th><th>补偿 U</th><th>费滑 U</th><th>资费前 U</th><th>资金费 U</th><th>净额 U</th><th>保本资费 bp/h</th></tr></thead>
      <tbody>{[false,true].map(d=>[0,0.5,1,1.5].map(scale=>{
        const v=simulatePair(s,d,scale)
        return <tr key={Number(d)+'-'+scale}><td>{d?'扣息后':'含息'} / {scale*100}%</td>{v?[v.basis,v.distribution,-v.compensation,-v.fees,v.budget,v.funding,v.net,v.breakEven].map((n,i)=><td key={i} className={i===6?(v.net<0?'dd-neg':'dd-pos'):''}>{fmt(n)}</td>):<td colSpan={8}>超出模型范围</td>}</tr>
      }))}</tbody></table></div>
      <small>两种末次敞口假设均待核实。固定反向腿份数，按每日 ±3 倍目标匹配指数敞口。假设线性合约、调仓与退出按净值成交、基差完全收敛，忽略跟踪误差和强平。资费按分段期初净值估算，保本线为两腿加权平均。不假设存在 5% 封板或资费保护。</small>
    </>}
  </>
}

export default function DividendPair({now,standalone=false}:{now:number,standalone?:boolean}){
  const [quotes,setQuotes]=useState<PairFeed>()
  useEffect(()=>{
    let active=true
    async function update(){
      if(document.hidden)return
      try{
        const r=await fetch('/api/dividend-pairs',{cache:'no-store',signal:AbortSignal.timeout(9000)})
        const data=await r.json() as PairFeed
        if(active)setQuotes(r.ok?data:undefined)
      }catch{if(active)setQuotes(undefined)}
    }
    void update()
    const stop=startVisiblePolling(document,update,15000)
    return ()=>{active=false;stop()}
  },[])
  // Open on a pair whose ex-date is still ahead.
  const [picked,setIndex]=useState<number>()
  const index=picked??Math.max(0,pairs.findIndex(pair=>!decemberEnded(pair[0],now)))
  return <details open={standalone}><summary>杠杆 ETF 双空试算　SQQQ / TQQQ · SOXS / SOXL</summary>
    <div className="dd-fields">{pairs.map((pair,i)=><button className="dd-lite" key={pair[0]} aria-pressed={index===i} onClick={()=>setIndex(i)}>{index===i?'✓ ':''}{pair[0]} / {pair[1]}{decemberEnded(pair[0],now)?' · 已除息':''}</button>)}</div>
    {pairs.map((pair,i)=><div hidden={index!==i} key={pair[0]}><PairForm pair={pair} quotes={quotes} now={now}/></div>)}
  </details>
}
