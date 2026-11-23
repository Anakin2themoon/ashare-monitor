// Bounded, read-only dashboard load. Set MARKET_ORIGIN to a local Worker for replay.
import {performance} from 'node:perf_hooks';
const origin=new URL(process.env.MARKET_ORIGIN??'https://ashare.date');
if(!['ashare.date','localhost','127.0.0.1'].includes(origin.hostname))throw Error('Use the canonical monitor or local Worker');
const routes=[
 ['/api/data/status',d=>d.collectors?.length===6&&d.collectors.every(c=>c.online&&c.lastUpload>0&&Date.now()-c.lastUpload<=90000)],
 ['/api/markets?region=CN',d=>freshBook(d,'Binance')&&freshBook(d,'Bitget')&&recent(d.hkdFx?.hkdObservedAt)&&recent(d.hkdFx?.usdtObservedAt)],
 ...['reference','cex','dex'].map(s=>['/api/markets?region=US&segment='+s,d=>s==='reference'?Object.keys(d.aquotes??{}).length>0&&recent(d.usdFx?.observedAt):s==='cex'?['Binance','Bitget','Gate'].every(v=>freshBook(d,v)):['trade.xyz','Lighter'].every(v=>freshBook(d,v))]),
 ['/api/funding/history',d=>Object.values(d.assets??{}).some(asset=>Object.values(asset).some(series=>series?.count>0&&recent(series.updatedAt,7200000)))],
];
function recent(t,limit=150000){return Number.isFinite(t)&&t>0&&t<=Date.now()+5000&&Date.now()-t<=limit;}
function freshBook(snapshot,venue){
 return snapshot.markets?.some(m=>m.venue===venue&&recent(m.sourceTime)&&m.bids?.[0]?.price>0&&m.asks?.[0]?.price>=m.bids?.[0]?.price);
}
const viewers=Number(process.env.MARKET_CLIENTS??1);
if(!Number.isInteger(viewers)||viewers<1||viewers>4)throw Error('Use 1 to 4 concurrent dashboards');
const wave=Array.from({length:viewers},()=>routes).flat();
const results=[];
async function read(route){
 const [path,valid]=route,t=performance.now();
 try{
  const r=await fetch(new URL(path,origin),{signal:AbortSignal.timeout(16000)});
  const data=await r.json();
  results.push({path,ms:Math.round(performance.now()-t),ok:r.ok&&valid(data),status:r.status,cache:r.headers.get('x-market-read'),at:data.at});
 }catch(e){results.push({path,ok:false,ms:Math.round(performance.now()-t),error:e.message});}
}
for(let round=0;round<3;round++)await Promise.all(wave.map(read));
const times=results.map(r=>r.ms).sort((a,b)=>a-b);
const report={origin:origin.origin,at:new Date().toISOString(),viewers,concurrency:wave.length,requests:results.length,success:results.filter(r=>r.ok).length,p50Ms:times[Math.ceil(times.length*.5)-1],p95Ms:times[Math.ceil(times.length*.95)-1],maxMs:times.at(-1),results};
console.log(JSON.stringify(report,null,2));
if(report.success!==report.requests||report.p95Ms>8000)process.exitCode=1;
