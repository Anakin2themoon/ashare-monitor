import fs from 'node:fs';
import {createMetadataReader} from './metadata-reader.mjs';
import {DATA_POLICY,nextSampleDelay,sampleDue} from './data-policy.mjs';import path from 'node:path';import {fileURLToPath} from 'node:url';
import {reconnectDelay,subscribePaced} from './ws-retry.mjs';
import {MarketRequestGovernor} from './market-request-governor.mjs';
import {US_IDS,US_MARKETS} from './us-universe.mjs';
import {createExpandedVenues,pick} from './expanded-venues.mjs';
import seedIndex from '../data/paper-index-universe.json' with {type:'json'};
import {createPaperIndexCache} from './refresh-paper-index.mjs';
const root=fileURLToPath(new URL('../',import.meta.url)),dir=path.join(root,'.sites-runtime'),config=JSON.parse(fs.readFileSync(path.join(dir,'extra-venues-collector.json'),'utf8'));
const indexCache=createPaperIndexCache(dir,seedIndex);
if(config.endpoint!=='https://ashare.date/api/venues/snapshot'||config.ingestKey?.length<32)throw Error('Invalid collector configuration');
const pidFile=path.join(dir,'extra-venues-collector.pid');if(fs.existsSync(pidFile)){try{process.kill(Number(fs.readFileSync(pidFile,'utf8')),0);process.exit(0);}catch{}}fs.writeFileSync(pidFile,String(process.pid));process.on('exit',()=>{try{if(fs.readFileSync(pidFile,'utf8')===String(process.pid))fs.unlinkSync(pidFile);}catch{}});
const names=new Set(['CXMT',...US_IDS]),expanded=createExpandedVenues();
const stateFile=path.join(dir,'extra-venues-state.json');let state={};try{state=JSON.parse(fs.readFileSync(stateFile,'utf8'));}catch{}
const metadataReader=createMetadataReader();
const governor=new MarketRequestGovernor({state,save:async s=>fs.writeFileSync(stateFile,JSON.stringify(s))});
let bitgetDepthTask=null,lighterDepthTask=null;
let bitget={specs:[],tickers:[],funding:[],metaAt:0,observedAt:0,error:'warming'},lighter={details:[],quotes:{},catalogAt:0,error:'warming'},ws=null,lastWS=0,nextWS=0,wsFailures=0,stopping=false;
async function read(target){const r=await governor.request('bitget',target);if(r.status!==200)throw Error(JSON.parse(r.body).error??'Bitget request failed');const d=JSON.parse(r.body);if(d.code!=='00000')throw Error('Bitget business error '+d.code);return d;}
async function bitgetSample(){try{
 if(sampleDue(bitget.metaAt,DATA_POLICY.catalogMs)){const s=await read('/api/v2/mix/market/contracts?productType=USDT-FUTURES');const wanted=new Set(['CXMTUSDT','UNITREEUSDT',...Object.values(US_MARKETS).map(m=>m.Bitget).filter(Boolean)]);bitget.specs=s.data.filter(x=>wanted.has(x.symbol)&&x.isRwa==='YES').map(x=>pick(x,['symbol','baseCoin','quoteCoin','symbolStatus','isRwa','takerFeeRate','makerFeeRate','sizeMultiplier','minTradeNum','minTradeUSDT','maxMarketOrderQty','maxOrderQty','priceEndStep','pricePlace']));bitget.metaAt=Date.now();}
 const t=await read('/api/v2/mix/market/tickers?productType=USDT-FUTURES');
 const symbols=new Set(bitget.specs.map(s=>s.symbol));
 if(sampleDue(bitget.fundingAt,DATA_POLICY.fundingMs)){const f=await read('/api/v2/mix/market/current-fund-rate?productType=USDT-FUTURES');bitget.funding=f.data.filter(x=>symbols.has(x.symbol)).map(x=>pick(x,['symbol','fundingRate','fundingRateInterval','nextUpdate']));bitget.fundingAt=Number(f.requestTime);}
 if(!bitgetDepthTask){bitget.depths??={};bitgetDepthTask=(async()=>{for(const symbol of symbols){try{const b=await read('/api/v2/mix/market/merge-depth?symbol='+symbol+'&productType=USDT-FUTURES&limit=100');bitget.depths[symbol]={...b.data,observedAt:Number(b.data.ts??b.requestTime)};}catch(e){console.error('Bitget depth '+symbol+': '+e.message);}}})().finally(()=>{bitgetDepthTask=null;});}
 bitget={...bitget,tickers:t.data.filter(x=>symbols.has(x.symbol)).map(x=>pick(x,['symbol','bidPr','bidSz','askPr','askSz','ts','markPrice','indexPrice','quoteVolume'])),observedAt:Number(t.requestTime),error:null};
 }catch(e){bitget.error=e.message;}}
function connect(){
 if(ws||Date.now()<nextWS||!lighter.details.length)return;
 lighter.quotes={};const socket=new WebSocket('wss://mainnet.zklighter.elliot.ai/stream?readonly=true');ws=socket;
 socket.onopen=()=>{lastWS=Date.now();subscribePaced(socket,lighter.details.flatMap(c=>['ticker/','market_stats/'].map(channel=>({type:'subscribe',channel:channel+c.market_id}))));};
 socket.onmessage=e=>{lastWS=Date.now();try{const m=JSON.parse(e.data);if(m.type==='ping'){socket.send(JSON.stringify({type:'pong'}));return;}
 const id=Number(m.channel?.split(':')[1]),spec=lighter.details.find(s=>s.market_id===id);if(!spec)return;
 const q=lighter.quotes[id]??={};if(m.ticker&&m.ticker.s===spec.symbol){q.ticker=m.ticker;q.bookTime=m.last_updated_at??m.ticker.last_updated_at;q.messageTime=m.timestamp;}
 if(m.market_stats?.symbol===spec.symbol){q.stats={...q.stats,...pick(m.market_stats,['symbol','mark_price','index_price','current_funding_rate','funding_rate','funding_timestamp','daily_quote_token_volume'])};if(m.market_stats.current_funding_rate!==undefined)q.statsTime=m.timestamp;if(m.market_stats.daily_quote_token_volume!==undefined)q.volumeTime=m.timestamp;}
 if(q.ticker&&q.stats)wsFailures=0;lighter.error=null;}catch{}};
 socket.onerror=()=>{lighter.error='Lighter WebSocket连接异常';socket.close();};
 socket.onclose=()=>{if(ws===socket)ws=null;wsFailures++;nextWS=Date.now()+reconnectDelay(wsFailures);lighter.error='Lighter WebSocket断开，等待重连';};
}
async function lighterSample(){try{
 if(sampleDue(lighter.catalogAt,DATA_POLICY.catalogMs)){const d=await metadataReader.read('lighter','https://mainnet.zklighter.elliot.ai/api/v1/orderBookDetails');const before=lighter.details.map(s=>s.market_id).sort().join(',');lighter.details=d.order_book_details.filter(s=>(['CXMT','UNITREE'].includes(s.symbol)||US_MARKETS[s.symbol]?.Lighter===s.symbol)&&s.market_type==='perp').map(s=>({...pick(s,['symbol','market_id','market_type','status','taker_fee','is_taker_fee_enabled','multiplier','supported_size_decimals','supported_price_decimals','min_base_amount','min_quote_amount','is_frozen']),market_config:{force_reduce_only:s.market_config?.force_reduce_only}}));lighter.quotes=Object.fromEntries(Object.entries(lighter.quotes).filter(([id])=>lighter.details.some(s=>String(s.market_id)===id)));lighter.catalogAt=Date.now();if(before&&before!==lighter.details.map(s=>s.market_id).sort().join(','))ws?.close();}
 if(!lighterDepthTask&&sampleDue(lighter.depthAt,DATA_POLICY.collectorMs)){lighter.depths??={};lighter.depthAt=Date.now();lighterDepthTask=(async()=>{for(const c of lighter.details){try{const d=await metadataReader.read('lighter-depth','https://mainnet.zklighter.elliot.ai/api/v1/orderBookOrders?market_id='+c.market_id+'&limit=100');const aggregate=(rows,bid)=>{const map=new Map();for(const x of rows??[]){const p=Number(x.price),q=Number(x.remaining_base_amount);if(p>0&&q>0)map.set(p,(map.get(p)??0)+q);}return [...map].sort((a,b)=>bid?b[0]-a[0]:a[0]-b[0]);};lighter.depths[c.market_id]={bids:aggregate(d.bids,true),asks:aggregate(d.asks,false),observedAt:Date.now()};}catch(e){console.error('Lighter depth '+c.symbol+': '+e.message);}await new Promise(r=>setTimeout(r,120));}})().finally(()=>{lighterDepthTask=null;});}
 if(ws?.readyState===WebSocket.OPEN){ws.send(JSON.stringify({type:'ping'}));if(lastWS&&Date.now()-lastWS>DATA_POLICY.fxTtlMs)ws.close();}else connect();
 }catch(e){lighter.error=e.message;}}
for(const sig of ['SIGTERM','SIGINT'])process.on(sig,()=>{stopping=true;ws?.close();expanded.close();});
do{const start=Date.now();indexCache.refresh();await Promise.all([bitgetSample(),lighterSample(),expanded.sample()]);
 const payload={collectedAt:Date.now(),indexUniverse:indexCache.value(),bitget,lighter,gate:expanded.gate,xyz:expanded.xyz,collectionStats:{bitget:governor.diagnostics('bitget'),metadata:{...expanded.diagnostics(),...metadataReader.state}}};
 try{const r=await fetch(config.endpoint,{method:'POST',headers:{Authorization:'Bearer '+config.ingestKey,'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(10000)});if(!r.ok){if(r.status===400)fs.writeFileSync(path.join(dir,'extra-venues-rejected-public.json'),JSON.stringify(payload));throw Error('upload HTTP '+r.status+' '+(await r.text()).slice(0,200));}console.log(new Date().toISOString()+` Bitget ${bitget.error?'FAIL':bitget.tickers.length} Lighter ${Object.keys(lighter.quotes).length}/${lighter.details.length} Gate ${Object.keys(expanded.gate.quotes).length} XYZ ${Object.keys(expanded.xyz.quotes).length}`);}catch(e){console.error(e.message);}
 if(!stopping)await new Promise(r=>setTimeout(r,nextSampleDelay(DATA_POLICY.collectorMs)));
}while(!stopping);
