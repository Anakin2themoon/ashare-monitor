import {cryptoFeed} from './crypto-feed.mjs';
import {dividendFeed} from './dividend-feed.mjs';
import fs from 'node:fs';
import {BINANCE_COLLECTION as BINANCE,DATA_POLICY,nextSampleDelay,sampleDue} from './data-policy.mjs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {MarketRequestGovernor,requestPolicy,researchBudgetAvailable} from './market-request-governor.mjs';
import {waitForSourceTime} from './source-time.mjs';
import {binancePublicUrl} from './binance-public-route.mjs';
import {BINANCE_SYMBOLS,binanceUnderlyingType} from './binance-symbols.mjs';
import {pick} from './expanded-venues.mjs';
import {createDepthStream,researchQueue} from './binance-depth-stream.mjs';
import {US_MARKETS} from './us-universe.mjs';
import {CN_XYZ_IDS} from './public-market-route.mjs';
const root=fileURLToPath(new URL('../',import.meta.url)),runtime=path.join(root,'.sites-runtime');
const config=JSON.parse(fs.readFileSync(path.join(runtime,'binance-collector.json'),'utf8'));
if(config.endpoint!=='https://ashare.date/api/binance/snapshot'||typeof config.ingestKey!=='string'||config.ingestKey.length<32)throw Error('Invalid Binance collector configuration');
const lock=path.join(runtime,'binance-collector.pid');
if(fs.existsSync(lock)){try{process.kill(Number(fs.readFileSync(lock,'utf8')),0);console.log('Binance collector already running');process.exit(0);}catch{}}
fs.writeFileSync(lock,String(process.pid));
process.on('exit',()=>{try{if(fs.readFileSync(lock,'utf8')===String(process.pid))fs.unlinkSync(lock);}catch{}});
const stateFile=path.join(runtime,'binance-governor-state.json');
let state={};
try{state=JSON.parse(fs.readFileSync(stateFile,'utf8'));}
catch(error){if(error.code!=='ENOENT')throw error;}
const governor=new MarketRequestGovernor({state,save:async data=>{
 const pendingFile=stateFile+'.'+process.pid+'.tmp';
 fs.writeFileSync(pendingFile,JSON.stringify(data));
 fs.renameSync(pendingFile,stateFile);
}});
const wanted=new Set(BINANCE_SYMBOLS);
let archiveRestriction,archiveReadAt=0;
function checkArchiveRestriction(now){
 if(now-archiveReadAt>=1000){
  archiveReadAt=now;
  try{archiveRestriction=JSON.parse(fs.readFileSync(path.join(runtime,'funding-history','transport.json'),'utf8')).Binance;}
  catch(error){if(error.code!=='ENOENT')throw error;}
 }
 if([418,451].includes(archiveRestriction?.status)&&archiveRestriction.until>now)
  throw Error('Binance HTTP '+archiveRestriction.status+'（历史采集收到限制），冷却至 '+new Date(archiveRestriction.until).toISOString());
}
async function readObserved(target,provider='binance'){
 if(provider==='binance')checkArchiveRestriction(Date.now());
 const result=await governor.request(provider,target);
 if(result.status!==200){
  const body=JSON.parse(result.body);
  throw Error(body.error??provider+' HTTP '+result.status);
 }
 const observedAt=Number(result.headers['X-Market-Observed-At']);
 if(!Number.isFinite(observedAt)||observedAt<=0||observedAt>Date.now())throw Error('Binance 采集时间异常');
 return {value:JSON.parse(result.body),observedAt};
}
const read=async target=>(await readObserved(target)).value;
const refreshDue=(at,interval)=>!at||Date.now()-at>=interval-5000;
// Contracts compared with trade.xyz need a multi-level book from the same moment.
const paired=new Set([...CN_XYZ_IDS,...Object.keys(US_MARKETS).filter(id=>US_MARKETS[id]['trade.xyz'])].map(id=>id+'USDT'));
const depthStream=createDepthStream();
let dividendSpecs=[],cryptoMarket={};
let meta=null,stopping=false,researchTask=null,researchAt=0;
let fundingDirectory=[],fundingDirectoryAt=0;
let supplemental={scheduleAt:0,historyAt:0};
const research={depths:{},openInterests:{}};

async function refreshSupplemental(readResearch,known,available){
 if(available()&&refreshDue(supplemental.scheduleAt,BINANCE.supplementalMs)){
  try{
   const {value,observedAt}=await readResearch('/fapi/v1/tradingSchedule');
   supplemental.schedule={updateTime:value.updateTime,marketSchedules:{EQUITY:value.marketSchedules?.EQUITY}};
   supplemental.scheduleAt=observedAt;
  }catch(e){console.warn('Binance tradingSchedule '+e.message);}
 }
 if(available()&&refreshDue(supplemental.historyAt,BINANCE.supplementalMs)){
  try{
   const {value,observedAt}=await readResearch('/fapi/v1/fundingRate?limit=1000');
   supplemental.fundingHistory=value.filter(row=>known.has(row.symbol));
   supplemental.historyAt=observedAt;
  }catch(e){console.warn('Binance fundingRate '+e.message);}
 }
}

async function sample(){
 if(!meta||refreshDue(meta.metaAt,BINANCE.metadataMs)){
  const {value:info,observedAt:directoryAt}=await readObserved('/fapi/v1/exchangeInfo');
  cryptoMarket.specs=info.symbols;
  dividendSpecs=info.symbols.filter(s=>s.contractType==='TRADIFI_PERPETUAL'&&s.quoteAsset==='USDT'&&s.underlyingType==='EQUITY');
  const specs=info.symbols.filter(s=>wanted.has(s.symbol)&&s.contractType==='TRADIFI_PERPETUAL'&&s.quoteAsset==='USDT'&&s.underlyingType===binanceUnderlyingType(s.symbol)).map(s=>({...pick(s,['symbol','baseAsset','quoteAsset','underlyingType','contractType','status']),filters:s.filters.filter(f=>['PRICE_FILTER','LOT_SIZE','MARKET_LOT_SIZE','MIN_NOTIONAL'].includes(f.filterType)).map(f=>pick(f,['filterType','tickSize','stepSize','minQty','maxQty','notional']))}));
  meta={info:{rateLimits:info.rateLimits,symbols:specs},metaAt:directoryAt};
 }
 if(refreshDue(fundingDirectoryAt,BINANCE.metadataMs)){
  try{
   const {value,observedAt}=await readObserved('/fapi/v1/fundingInfo');
   fundingDirectory=value;fundingDirectoryAt=observedAt;
  }catch(error){console.warn('Binance fundingInfo '+error.message);}
 }
 const known=new Set(meta.info.symbols.map(s=>s.symbol));
 cryptoMarket.funding=Date.now()-fundingDirectoryAt<=180_000?fundingDirectory:[];
 const funding=cryptoMarket.funding.filter(s=>known.has(s.symbol));
 const book=(await read('/fapi/v1/ticker/bookTicker')).filter(s=>known.has(s.symbol));
 const streamed=depthStream.capture([...known].filter(symbol=>paired.has(symbol)));
 cryptoMarket.marks=await read('/fapi/v1/premiumIndex');
 const premium=cryptoMarket.marks.filter(s=>known.has(s.symbol)).map(s=>pick(s,['symbol','time','markPrice','indexPrice','lastFundingRate','nextFundingTime']));
 const depth=await read('/fapi/v1/depth?symbol=CXMTUSDT&limit=100');
 let tickers24h=[],usdIndex=null,spotFx=null;
 cryptoMarket.tickers=[];
 try{
  cryptoMarket.tickers=await read('/fapi/v1/ticker/24hr');
  tickers24h=cryptoMarket.tickers.filter(s=>known.has(s.symbol)).map(s=>pick(s,['symbol','quoteVolume','openTime','closeTime','count']));
 }catch(e){console.warn('Binance 24h volume '+e.message);}
 if(!governor.diagnostics('binance').cooling){
  try{usdIndex=await read('/fapi/v1/assetIndex?symbol=USDTUSD');}catch(e){console.warn('Binance assetIndex '+e.message);}
  if(!governor.diagnostics('binance').cooling){
   try{
    const {value:row,observedAt}=await readObserved('/api/v3/ticker/24hr?symbol=USDCUSDT','binance-spot');
    if(row.symbol!=='USDCUSDT')throw Error('汇率标的未匹配');
    await waitForSourceTime([row.closeTime]);
    spotFx={bid:Number(row.bidPrice),ask:Number(row.askPrice),sourceTime:row.closeTime,receivedAt:observedAt,source:'Binance USDC/USDT'};
   }catch(e){console.warn('Binance spot FX '+e.message);}
  }
 }
 Object.assign(research.depths,await streamed);
 const diagnostics=governor.diagnostics('binance');
 if(diagnostics.cooling&&diagnostics.status===451)throw Error('Binance HTTP 451 地区或资格限制');
 const data={...meta,funding,...supplemental,spotFx,book,tickers24h,premium,depth,depths:research.depths,openInterests:research.openInterests,usdIndex,collectedAt:Date.now(),transport:'local-official-public',diagnostics};
 const r=await fetch(config.endpoint,{method:'POST',headers:{Authorization:'Bearer '+config.ingestKey,'Content-Type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(12000)});
 if(!r.ok)throw Error('Binance upload HTTP '+r.status);
 const receipt=await r.json();console.log(new Date().toISOString()+' Binance upload '+receipt.count+' contracts');
 // The primary snapshot is already acknowledged before any optional reads.
 if(!researchTask&&sampleDue(researchAt,DATA_POLICY.collectorMs)){
  researchAt=Date.now();
  const interval=DATA_POLICY.collectorMs,stopAt=(Math.floor(researchAt/interval)+1)*interval-BINANCE.researchStopBeforeMs;
  let usedWeight=0;
  const available=()=>!stopping&&Date.now()<stopAt&&usedWeight<BINANCE.researchWeight&&researchBudgetAvailable(governor.diagnostics('binance'));
  const readResearch=async target=>{
   const url=binancePublicUrl(target);
   if(!url)throw Error('Invalid Binance research path');
   const {weight}=requestPolicy('binance',url);
   if(!available()||usedWeight+weight>BINANCE.researchWeight)throw Error('Binance local research budget');
   usedWeight+=weight;
   return readObserved(target);
  };
  const getResearch=async target=>(await readResearch(target)).value;
  researchTask=(async()=>{
   await refreshSupplemental(readResearch,known,available);
   // Both desks share one serialized Binance governor and the same weight ceiling.
   await Promise.all([
    dividendFeed(getResearch,dividendSpecs,available,config.ingestKey).catch(e=>console.warn('Dividend feed '+e.message)),
    cryptoFeed(getResearch,{...cryptoMarket,fx:spotFx},available,config.ingestKey).catch(e=>console.warn('Crypto feed '+e.message)),
   ]);
   const queue=researchQueue([...known],research.depths,research.openInterests,Date.now(),
    {depthMs:DATA_POLICY.collectorMs,openInterestMs:BINANCE.openInterestMs-5000});
   for(const {symbol,depth,openInterest} of queue){
    if(!available())break;
    try{
     if(depth)research.depths[symbol]=await getResearch('/fapi/v1/depth?symbol='+symbol+'&limit=50');
     if(openInterest&&available())research.openInterests[symbol]=await getResearch('/fapi/v1/openInterest?symbol='+symbol);
    }catch(e){console.error('Research depth '+symbol+': '+e.message);}
   }
  })().finally(()=>{researchTask=null;});
 }
}
async function reportFailure(){
 const d=governor.diagnostics('binance');
 const archivePaused=[418,451].includes(archiveRestriction?.status)&&archiveRestriction.until>Date.now();
 const report={kind:'collector-failure',observedAt:Date.now(),status:archivePaused?archiveRestriction.status:d.cooling?d.status:null,
  retryAt:archivePaused?Math.max(archiveRestriction.until,d.cooling?d.retryAt:0):d.cooling?d.retryAt:null};
 const r=await fetch(config.endpoint,{method:'POST',headers:{Authorization:'Bearer '+config.ingestKey,'Content-Type':'application/json'},body:JSON.stringify(report),signal:AbortSignal.timeout(12000)});
 if(!r.ok)throw Error('故障状态上传 HTTP '+r.status);
}
for(const sig of ['SIGINT','SIGTERM'])process.on(sig,()=>{stopping=true;});
do{try{await sample();}catch(e){console.error(new Date().toISOString()+' '+e.message);try{await reportFailure();}catch(failure){console.error(failure.message);}}
 if(process.argv.includes('--once'))break;
 if(!stopping)await new Promise(resolve=>setTimeout(resolve,nextSampleDelay(DATA_POLICY.collectorMs)));
}while(!stopping);
