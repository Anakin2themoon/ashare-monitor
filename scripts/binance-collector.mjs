import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {MarketRequestGovernor} from './market-request-governor.mjs';
const root=fileURLToPath(new URL('../',import.meta.url)),runtime=path.join(root,'.sites-runtime');
const config=JSON.parse(fs.readFileSync(path.join(runtime,'binance-collector.json'),'utf8'));
if(config.endpoint!=='https://ashare.date/api/binance/snapshot'||typeof config.ingestKey!=='string'||config.ingestKey.length<32)throw Error('Invalid Binance collector configuration');
const lock=path.join(runtime,'binance-collector.pid');
if(fs.existsSync(lock)){try{process.kill(Number(fs.readFileSync(lock,'utf8')),0);console.log('Binance collector already running');process.exit(0);}catch{}}
fs.writeFileSync(lock,String(process.pid));
process.on('exit',()=>{try{if(fs.readFileSync(lock,'utf8')===String(process.pid))fs.unlinkSync(lock);}catch{}});
const stateFile=path.join(runtime,'binance-governor-state.json');
let state={};try{state=JSON.parse(fs.readFileSync(stateFile,'utf8'));}catch{}
const governor=new MarketRequestGovernor({state,save:async data=>fs.writeFileSync(stateFile,JSON.stringify(data))});
const wanted=new Set(['CXMT','AAPL','NVDA','TSLA','MSFT','AMZN','META','GOOGL','AMD','INTC','PLTR','COIN','HOOD','MSTR','CRCL','MU','ORCL','AVGO','NFLX','BABA','TSM'].map(s=>s+'USDT'));
async function read(target){const r=await governor.request('binance',target);if(r.status!==200){let e;try{e=JSON.parse(r.body);}catch{}throw Error(e?.error??'Binance HTTP '+r.status);}return JSON.parse(r.body);}
let meta=null,stopping=false;
async function sample(){
 if(!meta||Date.now()-meta.metaAt>=60000){
  const info=await read('/fapi/v1/exchangeInfo'),funding=await read('/fapi/v1/fundingInfo');
  meta={info:{rateLimits:info.rateLimits,symbols:info.symbols.filter(s=>wanted.has(s.symbol))},funding:funding.filter(s=>wanted.has(s.symbol)),metaAt:Date.now()};
 }
 const book=(await read('/fapi/v1/ticker/bookTicker')).filter(s=>wanted.has(s.symbol));
 const premium=(await read('/fapi/v1/premiumIndex')).filter(s=>wanted.has(s.symbol));
 const depth=await read('/fapi/v1/depth?symbol=CXMTUSDT&limit=100');
 const data={...meta,book,premium,depth,collectedAt:Date.now(),transport:'local-official-public',diagnostics:governor.diagnostics('binance')};
 const r=await fetch(config.endpoint,{method:'POST',headers:{Authorization:'Bearer '+config.ingestKey,'Content-Type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(12000)});
 if(!r.ok)throw Error('Binance upload HTTP '+r.status);
 const receipt=await r.json();console.log(new Date().toISOString()+' Binance upload '+receipt.count+' contracts');
}
for(const sig of ['SIGINT','SIGTERM'])process.on(sig,()=>{stopping=true;});
do{const start=Date.now();try{await sample();}catch(e){console.error(new Date().toISOString()+' '+e.message);}
 if(process.argv.includes('--once'))break;
 if(!stopping)await new Promise(resolve=>setTimeout(resolve,Math.max(1000,10000-(Date.now()-start))));
}while(!stopping);
