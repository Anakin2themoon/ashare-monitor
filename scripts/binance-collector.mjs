import {cryptoFeed} from './crypto-feed.mjs';
import {dividendFeed} from './dividend-feed.mjs';
import fs from 'node:fs';
import {DATA_POLICY,nextSampleDelay,sampleDue} from './data-policy.mjs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {MarketRequestGovernor,researchBudgetAvailable} from './market-request-governor.mjs';
import {BINANCE_SYMBOLS,binanceUnderlyingType} from './binance-symbols.mjs';
import {pick} from './expanded-venues.mjs';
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
const wanted=new Set(BINANCE_SYMBOLS);
async function read(target){const r=await governor.request('binance',target);if(r.status!==200){let e;try{e=JSON.parse(r.body);}catch{}throw Error(e?.error??'Binance HTTP '+r.status);}return JSON.parse(r.body);}
let researchCursor=0;
let dividendSpecs=[],cryptoMarket={};
let meta=null,stopping=false,researchTask=null,researchAt=0;const research={depths:{},openInterests:{}};
async function sample(){
 if(!meta||sampleDue(meta.metaAt,DATA_POLICY.fundingMs)){
  const info=await read('/fapi/v1/exchangeInfo'),funding=await read('/fapi/v1/fundingInfo');
  cryptoMarket={specs:info.symbols,funding};
  dividendSpecs=info.symbols.filter(s=>s.contractType==='TRADIFI_PERPETUAL'&&s.quoteAsset==='USDT'&&s.underlyingType==='EQUITY');
  const specs=info.symbols.filter(s=>wanted.has(s.symbol)&&s.contractType==='TRADIFI_PERPETUAL'&&s.quoteAsset==='USDT'&&s.underlyingType===binanceUnderlyingType(s.symbol)).map(s=>({...pick(s,['symbol','baseAsset','quoteAsset','underlyingType','contractType','status']),filters:s.filters.filter(f=>['PRICE_FILTER','LOT_SIZE','MARKET_LOT_SIZE','MIN_NOTIONAL'].includes(f.filterType)).map(f=>pick(f,['filterType','tickSize','stepSize','minQty','maxQty','notional']))}));const known=new Set(specs.map(s=>s.symbol));
  const rawSchedule=await read('/fapi/v1/tradingSchedule'),schedule={updateTime:rawSchedule.updateTime,marketSchedules:{EQUITY:rawSchedule.marketSchedules?.EQUITY}},fundingHistory=(await read('/fapi/v1/fundingRate?limit=1000')).filter(s=>known.has(s.symbol));
  meta={info:{rateLimits:info.rateLimits,symbols:specs},funding:funding.filter(s=>known.has(s.symbol)),schedule,fundingHistory,scheduleAt:Date.now(),historyAt:Date.now(),metaAt:Date.now()};
 }
 const known=new Set(meta.info.symbols.map(s=>s.symbol));
 const book=(await read('/fapi/v1/ticker/bookTicker')).filter(s=>known.has(s.symbol));
 let tickers24h=[];cryptoMarket.tickers=[];try{cryptoMarket.tickers=await read('/fapi/v1/ticker/24hr');tickers24h=cryptoMarket.tickers.filter(s=>known.has(s.symbol)).map(s=>pick(s,['symbol','quoteVolume','openTime','closeTime','count']));}catch(e){console.error('24h volume unavailable: '+e.message);}
 cryptoMarket.marks=await read('/fapi/v1/premiumIndex');
 const premium=cryptoMarket.marks.filter(s=>known.has(s.symbol)).map(s=>pick(s,['symbol','time','markPrice','indexPrice','lastFundingRate','nextFundingTime']));

 const depth=await read('/fapi/v1/depth?symbol=CXMTUSDT&limit=100');
 const usdIndex=await read('/fapi/v1/assetIndex?symbol=USDTUSD');
 let spotFx=null;
 try{
  const response=await fetch('https://data-api.binance.vision/api/v3/ticker/24hr?symbol=USDCUSDT',{signal:AbortSignal.timeout(5000),cache:'no-store'});
  if(!response.ok)throw Error('HTTP '+response.status);
  const row=await response.json();
  if(row.symbol==='USDCUSDT')spotFx={bid:Number(row.bidPrice),ask:Number(row.askPrice),sourceTime:row.closeTime,receivedAt:Date.now(),source:'Binance USDC/USDT'};
 }catch(e){console.error('Binance spot FX: '+e.message);}
 const data={...meta,spotFx,book,tickers24h,premium,depth,depths:research.depths,openInterests:research.openInterests,usdIndex,collectedAt:Date.now(),transport:'local-official-public',diagnostics:governor.diagnostics('binance')};
 const r=await fetch(config.endpoint,{method:'POST',headers:{Authorization:'Bearer '+config.ingestKey,'Content-Type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(12000)});
 if(!r.ok)throw Error('Binance upload HTTP '+r.status);
 const receipt=await r.json();console.log(new Date().toISOString()+' Binance upload '+receipt.count+' contracts');
 // The primary snapshot is already acknowledged before any optional reads.
 if(!researchTask&&sampleDue(researchAt,DATA_POLICY.collectorMs)){
  researchAt=Date.now();
  const symbols=[...known],stopAt=Math.floor(researchAt/60000)*60000+56000;
  const available=()=>!stopping&&Date.now()<stopAt&&researchBudgetAvailable(governor.diagnostics('binance'));
  researchTask=(async()=>{
   try{await dividendFeed(read,dividendSpecs,available,config.ingestKey);}catch(e){console.warn('Dividend feed '+e.message);}
   try{await cryptoFeed(read,{...cryptoMarket,fx:spotFx},available,config.ingestKey);}catch(e){console.warn('Crypto feed '+e.message);}
   for(let i=0;i<symbols.length&&available();i++){
    const symbol=symbols[researchCursor++%symbols.length];
    try{
     research.depths[symbol]=await read('/fapi/v1/depth?symbol='+symbol+'&limit=50');
     if(available())research.openInterests[symbol]=await read('/fapi/v1/openInterest?symbol='+symbol);
    }catch(e){console.error('Research depth '+symbol+': '+e.message);}
   }
  })().finally(()=>{researchTask=null;});
 }
}
async function reportFailure(){
 const d=governor.diagnostics('binance');
 const report={kind:'collector-failure',observedAt:Date.now(),status:d.cooling?d.status:null,retryAt:d.cooling?d.retryAt:null};
 const r=await fetch(config.endpoint,{method:'POST',headers:{Authorization:'Bearer '+config.ingestKey,'Content-Type':'application/json'},body:JSON.stringify(report),signal:AbortSignal.timeout(12000)});
 if(!r.ok)throw Error('故障状态上传 HTTP '+r.status);
}
for(const sig of ['SIGINT','SIGTERM'])process.on(sig,()=>{stopping=true;});
do{try{await sample();}catch(e){console.error(new Date().toISOString()+' '+e.message);try{await reportFailure();}catch(failure){console.error(failure.message);}}
 if(process.argv.includes('--once'))break;
 if(!stopping)await new Promise(resolve=>setTimeout(resolve,nextSampleDelay(DATA_POLICY.collectorMs)));
}while(!stopping);
