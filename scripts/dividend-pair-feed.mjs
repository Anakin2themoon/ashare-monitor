import {execFile} from 'node:child_process'
import {promisify} from 'node:util'

const run=promisify(execFile)
const symbols=['SQQQ','TQQQ','SOXS','SOXL']
const day=t=>new Date(t*1000).toISOString().slice(0,10)
const cache={}
async function json(url){
  const r=await fetch(url,{signal:AbortSignal.timeout(6000),headers:{'User-Agent':'Mozilla/5.0'}})
  if(!r.ok)throw Error('HTTP '+r.status)
  return r.json()
}

// Match the raw distribution to a split-adjusted price series on the same share basis.
export function estimate(k,list,chart,now){
  if(chart.meta.symbol!==k||chart.meta.currency!=='USD')throw Error('symbol')
  const dates=chart.timestamp.map(day),prices=chart.indicators.quote[0].close
  const splits=Object.values(chart.events?.splits??{})
  const dividends=Object.values(chart.events?.dividends??{})
  const observations=[],future=[]
  for(const e of list){
    const m=/^每股派息 ([\d.]+) USD$/.exec(e.desc)
    if(e.symbol!==k+'.US'||!m||!(+m[1]>0))continue
    const ex=e.ex_date.replaceAll('.','-')
    if(list.filter(r=>r.ex_date===e.ex_date).length!==1)continue
    if(ex>new Date(now).toLocaleDateString('sv-SE',{timeZone:'America/New_York'})){
      future.push({ex,amount:+m[1]})
      continue
    }
    const i=dates.indexOf(ex),event=dividends.find(d=>day(d.date)===ex)
    if(i<1||!event||!(prices[i-1]>0)||splits.some(d=>day(d.date)===ex))continue
    const factor=splits.filter(d=>day(d.date)>ex).reduce((v,d)=>v*d.denominator/d.numerator,1)
    const amount=+m[1]*factor
    if(Math.abs(amount-event.amount)>Math.max(.001,amount*.02))continue
    observations.push({ex,bp:10000*amount/prices[i-1]})
  }
  const sample=observations.sort((a,b)=>b.ex.localeCompare(a.ex)).slice(0,4)
  const values=sample.map(v=>v.bp).sort((a,b)=>a-b)
  const median=values.length>=3?(values[Math.floor(values.length/2)]+values[Math.floor((values.length-1)/2)])/2:null
  const last=chart.timestamp.findLastIndex(t=>t*1000+23400000<=now)
  if(last<0||now-chart.timestamp[last]*1000>5*86400000||!(prices[last]>0))throw Error('stale close')
  return {at:now,close:prices[last],date:dates[last],sample,median,record:future.sort((a,b)=>a.ex.localeCompare(b.ex))[0]??null}
}
async function update(k){
  const [r,y]=await Promise.all([
    run('longbridge',['dividend',k+'.US','--lang','zh-CN','--format','json'],{windowsHide:true,timeout:10000,env:{...process.env,LONGBRIDGE_REGION:'global'}}),
    json('https://query1.finance.yahoo.com/v8/finance/chart/'+k+'?range=2y&interval=1d&events=div,splits')
  ])
  cache[k]=estimate(k,JSON.parse(r.stdout).list,y.chart.result[0],Date.now())
}
let pending=false
export async function refreshPairs(){
  if(pending)return
  pending=true
  try{
    for(const k of symbols)if(!cache[k]||Date.now()-cache[k].at>=900000){
      try{await update(k)}catch{console.warn('Pair distribution unavailable '+k)}
    }
  }finally{pending=false}
}
export async function pairSnapshot(){
  const [rates,tickers,contracts]=await Promise.all(['current-fund-rate','tickers','contracts'].map(p=>json('https://api.bitget.com/api/v2/mix/market/'+p+'?productType=USDT-FUTURES')))
  const rows={}
  for(const k of symbols){
    const find=r=>r.data.find(v=>v.symbol===k+'USDT')
    const f=find(rates),t=find(tickers),c=find(contracts)
    if(!f||!t||!c)continue
    const q={at:Math.min(+rates.requestTime,+t.ts,+contracts.requestTime),rate:+f.fundingRate*10000,
      interval:+f.fundingRateInterval,next:+f.nextUpdate,bid:+t.bidPr,size:+t.bidSz,index:+t.indexPrice,
      normal:c.symbolStatus==='normal',forecast:cache[k]??null}
    if(f.fundingRate==null||f.fundingRate===''||!Number.isFinite(q.rate)||![q.at,q.interval,q.next,q.bid,q.size,q.index].every(n=>Number.isFinite(n)&&n>0))continue
    rows[k]=q
  }
  return rows
}
