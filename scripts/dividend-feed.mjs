import {calendarSnapshot,refreshCalendar} from './dividend-calendar.mjs';
import {watch} from '../lib/dividend-calendar.mjs';
import {MIN, validateFeed} from '../lib/dividend.mjs';
import {waitForSourceTime} from './source-time.mjs';
import {createHyperliquidReader} from './hyperliquid-requests.mjs';
let reader;
const post=body=>(reader??=createHyperliquidReader('dividends')).read(body);
const sides=levels=>levels.slice(0,15).map(l=>[Number(l.px??l[0]),Number(l.sz??l[1])]);
export function joinCloses(bars,xyz,coin,asOf){
 const right=new Map(xyz.filter(c=>c.s===coin&&c.i==='1m'&&+c.v>0&&c.n>0&&+c.c>0).map(c=>[c.t,+c.c]));
 return bars.filter(r=>r[0]+MIN<=asOf&&r[0]>=asOf-182*MIN&&+r[5]>0&&r[8]>0&&+r[4]>0&&right.has(r[0]))
  .map(r=>[r[0],+r[4],right.get(r[0])]);
}
const pairedMinutes=new Map();
export async function dividendFeed(read,specs,available,ingestKey){
 if(!available())return;
 void refreshCalendar().catch(()=>console.warn('Calendar refresh failed'));
 const meta=await post({type:'meta',dex:'xyz'});
 const rows={};
 for(const ticker of watch){
  if(!available())break;
  const symbol=ticker+'USDT',coin='xyz:'+ticker;
  const x=meta.universe.find(v=>v.name===coin),b=specs.find(v=>v.symbol===symbol);
  if(!x||!b||x.isDelisted){rows[ticker]={error:'缺少对应合约'};continue;}
  const lot=b.filters.find(f=>f.filterType==='MARKET_LOT_SIZE');
  const endTime=Date.now();
  try{
   let paired=pairedMinutes.get(ticker);
   if(!paired||Math.floor(endTime/MIN)-Math.floor(paired.at/MIN)>=2){
    try{
     const [bars,xyz]=await Promise.all([read('/fapi/v1/klines?symbol='+symbol+'&interval=1m&limit=181'),
      post({type:'candleSnapshot',req:{coin,interval:'1m',startTime:endTime-182*MIN,endTime}})]);
     paired={at:endTime,minutes:joinCloses(bars,xyz,coin,endTime)};
     pairedMinutes.set(ticker,paired);
    }catch(error){console.warn('Dividend candles '+ticker+' '+error.message);}
   }
   if(!available())break;
   const [left,right]=await Promise.all([read('/fapi/v1/depth?symbol='+symbol+'&limit=50'),post({type:'l2Book',coin})]);
   if(right.coin!==coin||!lot||!Number.isInteger(x.szDecimals))throw Error('spec');
   await waitForSourceTime([left.T,right.time]);
   rows[ticker]={trading:b.status==='TRADING'&&!x.onlyClose,
    min:+lot.minQty,max:+lot.maxQty,step:+lot.stepSize,xyzStep:10**(-x.szDecimals),
    notional:Number(b.filters.find(f=>f.filterType==='MIN_NOTIONAL')?.notional),
    b:{at:left.T,bids:sides(left.bids),asks:sides(left.asks)},
    x:{at:right.time,bids:sides(right.levels[0]),asks:sides(right.levels[1])},
    minutes:(paired?.minutes??[]).filter(([t])=>t>=endTime-182*MIN)};
   if(!validateFeed({at:Date.now(),rows:{[ticker]:rows[ticker]}}))throw Error('invalid timestamp or specifications');
  }catch(e){rows[ticker]={error:'行情或规格缺失'};console.warn('Dividend '+ticker+' '+e.message);if(/429|403/.test(e.message))break;}
 }
 if(!Object.keys(rows).length)return;
 const r=await fetch('https://ashare.date/api/dividends',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+ingestKey},
   body:JSON.stringify({at:Date.now(),rows,calendar:calendarSnapshot()}),signal:AbortSignal.timeout(6000)});
 if(!r.ok)throw Error('Dividend upload HTTP '+r.status);
 console.log('Dividend books '+Object.values(rows).filter(r=>r.trading).length);
}
