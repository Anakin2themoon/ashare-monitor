import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';
import {MarketRequestGovernor} from './market-request-governor.mjs';
import {US_IDS,US_MARKETS} from './us-universe.mjs';
import {createExpandedVenues,pick} from './expanded-venues.mjs';
const root=fileURLToPath(new URL('../',import.meta.url)),dir=path.join(root,'.sites-runtime'),config=JSON.parse(fs.readFileSync(path.join(dir,'extra-venues-collector.json'),'utf8'));
if(config.endpoint!=='https://ashare.date/api/venues/snapshot'||config.ingestKey?.length<32)throw Error('Invalid collector configuration');
const pidFile=path.join(dir,'extra-venues-collector.pid');if(fs.existsSync(pidFile)){try{process.kill(Number(fs.readFileSync(pidFile,'utf8')),0);process.exit(0);}catch{}}fs.writeFileSync(pidFile,String(process.pid));process.on('exit',()=>{try{if(fs.readFileSync(pidFile,'utf8')===String(process.pid))fs.unlinkSync(pidFile);}catch{}});
const names=new Set(['CXMT',...US_IDS]),expanded=createExpandedVenues();
const stateFile=path.join(dir,'extra-venues-state.json');let state={};try{state=JSON.parse(fs.readFileSync(stateFile,'utf8'));}catch{}
const governor=new MarketRequestGovernor({state,save:async s=>fs.writeFileSync(stateFile,JSON.stringify(s))});
let bitget={specs:[],tickers:[],funding:[],metaAt:0,observedAt:0,error:'warming'},lighter={details:[],quotes:{},catalogAt:0,error:'warming'},ws=null,lastWS=0,nextWS=0,stopping=false;
async function read(target){const r=await governor.request('bitget',target);if(r.status!==200)throw Error(JSON.parse(r.body).error??'Bitget request failed');const d=JSON.parse(r.body);if(d.code!=='00000')throw Error('Bitget business error '+d.code);return d;}
async function bitgetSample(){try{
 if(Date.now()-bitget.metaAt>=60000){const s=await read('/api/v2/mix/market/contracts?productType=USDT-FUTURES');const wanted=new Set(['CXMTUSDT','UNITREEUSDT',...Object.values(US_MARKETS).map(m=>m.Bitget).filter(Boolean)]);bitget.specs=s.data.filter(x=>wanted.has(x.symbol)&&x.isRwa==='YES').map(x=>pick(x,['symbol','baseCoin','quoteCoin','symbolStatus','isRwa','takerFeeRate','sizeMultiplier','minTradeNum','minTradeUSDT','maxMarketOrderQty']));bitget.metaAt=Date.now();}
 const t=await read('/api/v2/mix/market/tickers?productType=USDT-FUTURES'),f=await read('/api/v2/mix/market/current-fund-rate?productType=USDT-FUTURES');const symbols=new Set(bitget.specs.map(s=>s.symbol));
 bitget={...bitget,tickers:t.data.filter(x=>symbols.has(x.symbol)).map(x=>pick(x,['symbol','bidPr','bidSz','askPr','askSz','ts','markPrice','indexPrice'])),funding:f.data.filter(x=>symbols.has(x.symbol)).map(x=>pick(x,['symbol','fundingRate','fundingRateInterval','nextUpdate'])),fundingAt:Number(f.requestTime),observedAt:Number(t.requestTime),error:null};
 }catch(e){bitget.error=e.message;}}
function connect(){
 if(ws||Date.now()<nextWS||!lighter.details.length)return;
 lighter.quotes={};const socket=new WebSocket('wss://mainnet.zklighter.elliot.ai/stream?readonly=true');ws=socket;
 socket.onopen=()=>{let i=0;for(const c of lighter.details)for(const channel of ['ticker/','market_stats/']){setTimeout(()=>{if(socket.readyState===WebSocket.OPEN)socket.send(JSON.stringify({type:'subscribe',channel:channel+c.market_id}));},i++*400);}};
 socket.onmessage=e=>{lastWS=Date.now();try{const m=JSON.parse(e.data);if(m.type==='ping'){socket.send(JSON.stringify({type:'pong'}));return;}
 const id=Number(m.channel?.split(':')[1]),spec=lighter.details.find(s=>s.market_id===id);if(!spec)return;
 const q=lighter.quotes[id]??={};if(m.ticker&&m.ticker.s===spec.symbol){q.ticker=m.ticker;q.bookTime=m.last_updated_at??m.ticker.last_updated_at;q.messageTime=m.timestamp;}
 if(m.market_stats?.symbol===spec.symbol){q.stats={...q.stats,...pick(m.market_stats,['symbol','mark_price','index_price','current_funding_rate','funding_rate','funding_timestamp'])};if(m.market_stats.current_funding_rate!==undefined)q.statsTime=m.timestamp;}
 lighter.error=null;}catch{}};
 socket.onerror=()=>{lighter.error='Lighter WebSocket连接异常';socket.close();};
 socket.onclose=()=>{if(ws===socket)ws=null;nextWS=Date.now()+15000;lighter.error='Lighter WebSocket断开，等待重连';};
}
async function lighterSample(){try{
 if(Date.now()-lighter.catalogAt>=60000){const r=await fetch('https://mainnet.zklighter.elliot.ai/api/v1/orderBookDetails',{signal:AbortSignal.timeout(8000)});if(!r.ok)throw Error('Lighter目录 HTTP '+r.status);const d=await r.json();lighter.details=d.order_book_details.filter(s=>(['CXMT','UNITREE'].includes(s.symbol)||US_MARKETS[s.symbol]?.Lighter===s.symbol)&&s.market_type==='perp').map(s=>({...pick(s,['symbol','market_id','market_type','status','taker_fee','is_taker_fee_enabled','multiplier','supported_size_decimals','min_base_amount','min_quote_amount','is_frozen']),market_config:{force_reduce_only:s.market_config?.force_reduce_only}}));lighter.catalogAt=Date.now();}
 if(ws?.readyState===WebSocket.OPEN){ws.send(JSON.stringify({type:'ping'}));if(lastWS&&Date.now()-lastWS>60000)ws.close();}else connect();
 }catch(e){lighter.error=e.message;}}
for(const sig of ['SIGTERM','SIGINT'])process.on(sig,()=>{stopping=true;ws?.close();expanded.close();});
do{const start=Date.now();await Promise.all([bitgetSample(),lighterSample(),expanded.sample()]);
 const payload={collectedAt:Date.now(),bitget,lighter,gate:expanded.gate,xyz:expanded.xyz};
 try{const r=await fetch(config.endpoint,{method:'POST',headers:{Authorization:'Bearer '+config.ingestKey,'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(10000)});if(!r.ok){if(r.status===400)fs.writeFileSync(path.join(dir,'extra-venues-rejected-public.json'),JSON.stringify(payload));throw Error('upload HTTP '+r.status+' '+(await r.text()).slice(0,200));}console.log(new Date().toISOString()+` Bitget ${bitget.error?'FAIL':bitget.tickers.length} Lighter ${Object.keys(lighter.quotes).length}/${lighter.details.length} Gate ${Object.keys(expanded.gate.quotes).length} XYZ ${Object.keys(expanded.xyz.quotes).length}`);}catch(e){console.error(e.message);}
 if(!stopping)await new Promise(r=>setTimeout(r,Math.max(1000,10000-(Date.now()-start))));
}while(!stopping);
