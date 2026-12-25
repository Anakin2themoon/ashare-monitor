export type Leg = {
  nav: number
  dividend: number
  premium: number
  compensation: number
  funding: number
  schedule?: {nextHours:number, interval:number, rate:number}
}
export type Scenario = {
  inverse: Leg
  bull: Leg
  gross: number
  intraday: number
  closes: number[]
  hours: number[]
  cost: number
}

// Returns are percentages. Premium is an additive entry basis in bp of NAV.
// Funding is signed bp/hour received by shorts. Each interval uses starting NAV.
export function simulatePair(s: Scenario, deduct: boolean, payoutScale = 1) {
  const {inverse: a, bull: b, gross, intraday, closes, hours, cost} = s
  if (!closes.length || hours.length !== closes.length + 1 ||
      ![gross,intraday,cost,payoutScale,...hours,...closes].every(Number.isFinite) ||
      gross <= 0 || cost < 0 || payoutScale < 0 || hours.some(h => h < 0) ||
      [a,b].some(l => ![l.nav,l.dividend,l.premium,l.compensation,l.funding].every(Number.isFinite) ||
        l.nav <= 0 || l.dividend < 0 || l.compensation < 0 || l.premium <= -10000)) return null

  let x = a.nav * (1 - .03 * intraday)
  let y = b.nav * (1 + .03 * intraday)
  if (Math.min(x,y) <= 0) return null
  const px = x * (1 + a.premium / 10000)
  const py = y * (1 + b.premium / 10000)
  // One unit of index return moves each share by ±3 times prior NAV.
  const ratio = a.nav / b.nav
  const qa = gross / (px + ratio * py)
  let qb = qa * ratio
  const entry = {inverse: qa*px, bull: qb*py, qa, qb,
    equalDelta: 3*(1+intraday/100)*gross/2*(a.nav/px-b.nav/py)}
  const basis = qa*(px-x) + qb*(py-y)
  let turnover = gross, funding = 0, weightedHours = 0
  const steps = []
  const da = a.dividend*payoutScale, db = b.dividend*payoutScale
  let elapsed = 0
  function payment(leg: Leg, h: number) {
    if (!leg.schedule) return h*leg.funding
    const {nextHours,interval,rate}=leg.schedule
    if (!(interval>0 && nextHours>0)) return NaN
    const count=(t:number)=>t<nextHours?0:1+Math.floor((t-nextHours)/interval)
    return rate*(count(elapsed+h)-count(elapsed))
  }
  function accrue(h: number) {
    weightedHours += h*(qa*x+qb*y)
    funding += (qa*x*payment(a,h)+qb*y*payment(b,h))/10000
    elapsed += h
  }
  for (const [i,r] of closes.entries()) {
    accrue(hours[i])
    // First close is measured from yesterday's close, subsequent closes from the preceding one.
    x = (i ? x : a.nav)*(1-.03*r)
    y = (i ? y : b.nav)*(1+.03*r)
    const last = i === closes.length-1
    if (x <= (last ? da : 0) || y <= (last ? db : 0)) return null
    const ax = x - (last && deduct ? da : 0)
    const by = y - (last && deduct ? db : 0)
    const target = qa*ax/by
    const trade = (target-qb)*y
    turnover += Math.abs(trade)
    steps.push({trade, delta: 3*(qa*ax-qb*by), target})
    qb = target
  }
  accrue(hours[closes.length])
  const distribution = qa*da + qb*db
  const compensation = qa*da*a.compensation/100 + qb*db*b.compensation/100
  turnover += qa*(x-da)+qb*(y-db)
  const fees = turnover*cost/10000
  const budget = basis+distribution-compensation-fees
  const net = budget+funding
  if (![net,weightedHours,entry.equalDelta,...steps.flatMap(t=>[t.delta,t.target,t.trade])].every(Number.isFinite)) return null
  return {entry,steps,basis,distribution,compensation,fees,funding,budget,net,
    bp:[da/x*10000,db/y*10000], breakEven: weightedHours ? -budget*10000/weightedHours : null}
}

export type PairQuote = {
  at:number, rate:number, interval:number, next:number, bid:number, size:number, index:number, normal:boolean,
  forecast:null|{at:number, close:number,date:string,median:number|null,sample:{ex:string,bp:number}[],record:null|{ex:string,amount:number}}
}
export type PairFeed = Record<string,PairQuote>

export function livePair(a:PairQuote|undefined,b:PairQuote|undefined,now:number){
  if(!a||!b||[a,b].some(q=>!(q.at<=now && now-q.at<90000 && q.next>now &&
      Number.isFinite(q.rate) && [q.bid,q.size,q.index,q.interval,q.next].every(n=>Number.isFinite(n)&&n>0))) ||
      Math.abs(a.at-b.at)>5000)return {error:'双腿盘口或资费缺失、过期或不同步'}
  if(!a.normal||!b.normal)return {error:'合约状态异常，暂停试算'}
  const x=a.forecast,y=b.forecast
  if(!x||!y||x.date!==y.date||[x,y].some(f=>!(f.at<=now && now-f.at<1800000 && f.close>0 &&
      (f.record ? f.record.amount>0 : f.median!==null && f.median>0))))return {error:'派息样本或同日收盘价不足，等待刷新'}
  if(x.record&&y.record&&x.record.ex!==y.record.ex)return {error:'两腿除息日不一致'}
  const move=(b.index/y.close-a.index/x.close)/.06
  const legs=[a,b].map((q,i)=>{
    const f=i?y:x
    const fair=f.close*(1+(i?1:-1)*.03*move)
    return {nav:f.close,dividend:f.record?.amount??q.index*Number(f.median)/10000,
      premium:10000*(q.bid/fair-1),compensation:100,funding:q.rate/q.interval,
      schedule:{nextHours:(q.next-now)/3600000,interval:q.interval,rate:q.rate}}
  })
  return {move,legs,depth:[a.size,b.size]}
}

// December 2026 only. US cash close and ex-date opening auction in UTC.
export const decemberEx=(k:string)=>k==='SQQQ'||k==='TQQQ'?'2026-12-23':'2026-12-29'
export const decemberEnded=(k:string,now:number)=>now>=Date.parse(decemberEx(k)+'T14:30Z')
export function decemberWindow(k:string,now:number){
  const pro=k==='SQQQ'
  const ex=decemberEx(k)
  const end=Date.parse(ex+'T14:30Z')
  const times=(pro?[21,22]:[21,22,23,24,28]).map(day=>Date.UTC(2026,11,day,day===24?18:21))
  const remaining=times.filter(t=>t>now)
  if(now<Date.parse('2026-12-18T21:00Z')||!remaining.length)return null
  const points=[now,...remaining,end]
  return {ex,remaining,hours:points.slice(1).map((t,i)=>(t-points[i])/3600000)}
}

const pairSymbols = new Set(['SQQQ','TQQQ','SOXS','SOXL'])
const isoDay = /^\d{4}-\d{2}-\d{2}$/
const positive = (value:unknown):value is number => typeof value==='number' && Number.isFinite(value) && value>0
const timestamp = (value:unknown):value is number => positive(value) && Number.isSafeInteger(value)
const object = (value:unknown):value is Record<string,unknown> => !!value && typeof value==='object' && !Array.isArray(value)
const dateString = (value:unknown):value is string => typeof value==='string' && isoDay.test(value)

function validForecast(value:unknown, now:number) {
  if(value===null)return true
  if(!object(value) || !timestamp(value.at) || value.at>now || !positive(value.close) || !dateString(value.date))return false
  if(value.median!==null && !positive(value.median))return false
  if(!Array.isArray(value.sample) || value.sample.length>4 ||
    !value.sample.every(row=>object(row) && dateString(row.ex) && positive(row.bp)))return false
  const record=value.record
  return record===null || (object(record) && dateString(record.ex) && positive(record.amount))
}

export function validPairFeed(value:unknown, now:number):value is PairFeed {
  if(!object(value) || !Object.keys(value).length)return false
  return Object.entries(value).every(([symbol,q])=>
    pairSymbols.has(symbol) && object(q) && timestamp(q.at) && q.at<=now && now-q.at<90000 &&
    typeof q.normal==='boolean' && typeof q.rate==='number' && Number.isFinite(q.rate) &&
    positive(q.interval) && timestamp(q.next) && positive(q.bid) && positive(q.size) &&
    positive(q.index) && validForecast(q.forecast,now))
}
