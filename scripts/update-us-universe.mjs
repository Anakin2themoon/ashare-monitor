// Reproducible review-time catalog discovery, not a per-visitor scraping job.
import fs from 'node:fs/promises';
import {inflateRawSync} from 'node:zlib';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=new URL('../',import.meta.url);
export const HOLDING_SOURCES={QQQ:'https://dng-api.invesco.com/cache/v1/accounts/en_US/shareclasses/QQQ/holdings/fund?idType=ticker&interval=monthly&productType=ETF',SPY:'https://www.ssga.com/library-content/products/fund-data/etfs/us/holdings-daily-us-en-spy.xlsx'};
const urls={binance:'https://fapi.binance.com/fapi/v1/exchangeInfo',gate:'https://api.gateio.ws/api/v4/futures/usdt/contracts',bitget:'https://api.bitget.com/api/v2/mix/market/contracts?productType=USDT-FUTURES',lighter:'https://mainnet.zklighter.elliot.ai/api/v1/orderBookDetails',mexc:'https://contract.mexc.com/api/v1/contract/detail',xyz:'https://api.hyperliquid.xyz/info'};
const decode=s=>s.replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'");
function zipEntry(buffer,name){let end=buffer.length-22;while(end>=0&&buffer.readUInt32LE(end)!==0x06054b50)end--;if(end<0)throw Error('Invalid XLSX ZIP');let p=buffer.readUInt32LE(end+16);while(p<end){if(buffer.readUInt32LE(p)!==0x02014b50)throw Error('Invalid ZIP directory');const method=buffer.readUInt16LE(p+10),size=buffer.readUInt32LE(p+20),n=buffer.readUInt16LE(p+28),extra=buffer.readUInt16LE(p+30),comment=buffer.readUInt16LE(p+32),offset=buffer.readUInt32LE(p+42);if(buffer.toString('utf8',p+46,p+46+n)===name){const start=offset+30+buffer.readUInt16LE(offset+26)+buffer.readUInt16LE(offset+28),raw=buffer.subarray(start,start+size);return (method===8?inflateRawSync(raw):raw).toString('utf8');}p+=46+n+extra+comment;}throw Error('XLSX member missing '+name);}
export function spyRows(buffer){const strings=[...zipEntry(buffer,'xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m=>decode([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(x=>x[1]).join('')));return [...zipEntry(buffer,'xl/worksheets/sheet1.xml').matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)].map(row=>{const cols=[];for(const m of row[1].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)){const ref=m[1].match(/\br="([A-Z]+)\d+"/)?.[1];if(!ref)continue;let col=0;for(const c of ref)col=col*26+c.charCodeAt(0)-64;const v=m[2].match(/<v>([\s\S]*?)<\/v>/)?.[1]??'';cols[col-1]=/\bt="s"/.test(m[1])?strings[Number(v)]:decode(v);}return cols;});}
const canonical=t=>({'BRK.B':'BRKB','BF.B':'BFB'}[t]??t);
export function intersectUniverse(qqq,spy,catalogs){
 const stocks=new Map();const add=(ticker,name,index)=>{if(typeof ticker!=='string'||!/^[-.A-Z0-9]+$/.test(ticker))return;const id=canonical(ticker);const item=stocks.get(id)??{id,cashTicker:ticker,name:decode(name),indices:[]};item.indices.push(index);stocks.set(id,item);};
 for(const r of spy.slice(4))if(r[1]&&r[1]!=='-'&&r[3]&&r[3]!=='-')add(r[1],r[0],'SP500');
 for(const r of qqq.holdings)if(r.securityTypeName==='Common Stock'||r.securityTypeName?.startsWith('American Depository'))add(r.ticker,r.issuerName,'NDX100');
 if([...stocks.values()].filter(s=>s.indices.includes('SP500')).length<490||[...stocks.values()].filter(s=>s.indices.includes('NDX100')).length<95)throw Error('Holdings incomplete; existing universe preserved');
 const markets={};for(const id of stocks.keys())markets[id]={};
 const aliases={ACNSTOCK:'ACN',STXSTOCK:'STX',RTXSTOCK:'RTX'};
 for(const s of catalogs.binance.symbols)if(s.underlyingType==='EQUITY'&&s.contractType==='TRADIFI_PERPETUAL'&&s.quoteAsset==='USDT'&&stocks.has(s.baseAsset))markets[s.baseAsset].Binance=s.symbol;
 for(const s of catalogs.gate)if(s.contract_type==='stocks'&&s.name!=='TFC_USDT'&&s.name.endsWith('_USDT')&&stocks.has(s.name.slice(0,-5)))markets[s.name.slice(0,-5)].Gate=s.name;
 // CL is crude oil here, not Colgate-Palmolive. MET on Lighter is a crypto token.
 for(const s of catalogs.bitget.data){const id=aliases[s.baseCoin]??s.baseCoin;if(s.isRwa==='YES'&&s.quoteCoin==='USDT'&&id!=='CL'&&stocks.has(id))markets[id].Bitget=s.symbol;}
 for(const s of catalogs.xyz[0].universe){const id=s.name.replace(/^xyz:/,'');if(id!=='CL'&&stocks.has(id))markets[id]['trade.xyz']=s.name;}
 for(const s of catalogs.lighter.order_book_details)if(s.market_type==='perp'&&!['MET','DASH'].includes(s.symbol)&&stocks.has(s.symbol))markets[s.symbol].Lighter=s.symbol;
 for(const s of catalogs.mexc.data)if(s.type===2&&s.quoteCoin==='USDT'&&stocks.has(s.baseCoinName))markets[s.baseCoinName].MEXC=s.symbol;
 const securities=[...stocks.values()].filter(s=>Object.keys(markets[s.id]).length).sort((a,b)=>a.id.localeCompare(b.id));
 return {asOf:{QQQ:qqq.effectiveDate,SPY:spy[2]?.[1]?.replace('As of ','')},sources:HOLDING_SOURCES,method:'QQQ/SPY issuer holdings as index constituent proxies; equities/ADRs only',constituents:[...stocks.values()],securities,markets:Object.fromEntries(securities.map(s=>[s.id,markets[s.id]])),excluded:[{venue:'Gate',symbol:'TFC_USDT',reason:'TFC Optical 300394.SZ, not Truist Financial TFC.US',evidence:'https://www.gate.com/zh/price/tfc-optical-300394.sz-tfc'},{venue:'Bitget',symbol:'CLUSDT',reason:'crude oil, not Colgate-Palmolive'},{venue:'Lighter',symbol:'MET',reason:'crypto token, not MetLife'},{venue:'Lighter',symbol:'DASH',reason:'DASH/127 not verified as DoorDash equity'},{venue:'trade.xyz',symbol:'xyz:CL',reason:'Energy ticker collision; no verified Colgate-Palmolive share specification'}]};
}
// Index membership only. Contract mappings and the monitored set need a separate identity
// review, so a security that left both indexes stays monitored without an index label.
// Members outside the SPY file, which supplies all other names.
const names={ANT:'ANTHROPIC PBC',MDLN:'MEDLINE INC CL A'};
export function refreshIndices(current,spy,ndx,asOf){
 const old=new Map(current.constituents.map(s=>[s.id,s])),next=new Map();
 const add=(ticker,name,index)=>{
  if(typeof ticker!=='string'||!/^[-.A-Z0-9]+$/.test(ticker))return;
  const id=canonical(ticker.replace('-','.'));
  const item=next.get(id)??{id,cashTicker:old.get(id)?.cashTicker??ticker,name:old.get(id)?.name??decode(name??names[id]??ticker),indices:[]};
  if(!item.indices.includes(index))item.indices.push(index);
  next.set(id,item);
 };
 for(const r of spy.slice(4))if(r[1]&&r[1]!=='-'&&r[3]&&r[3]!=='-')add(r[1],r[0],'SP500');
 for(const ticker of ndx)add(ticker,undefined,'NDX100');
 const size=index=>[...next.values()].filter(s=>s.indices.includes(index)).length;
 if(size('SP500')<490||size('SP500')>510||size('NDX100')<95||size('NDX100')>105)throw Error('Holdings incomplete; existing universe preserved');
 return {...current,asOf:{...current.asOf,...asOf},constituents:[...next.values()],
  securities:current.securities.map(s=>({...s,indices:next.get(s.id)?.indices??[]}))};
}
async function updateIndices(){
 const file=new URL('data/us-universe.json',root),day=new Date().toISOString().slice(0,10);
 const [{loadNative},{reviewedMembers,reviewedThrough}]=await Promise.all([import('./research-panel.mjs'),import('../public/research-corrections.mjs')]);
 // Invesco rejects automated holdings requests, so use the reviewed research membership.
 const ndx=[...reviewedMembers(reviewedThrough,(await loadNative()).membership.at(-1))];
 const r=await fetch(HOLDING_SOURCES.SPY,{signal:AbortSignal.timeout(25000)});
 if(!r.ok)throw Error('SPY HTTP '+r.status);
 const spy=spyRows(Buffer.from(await r.arrayBuffer()));
 const next=refreshIndices(JSON.parse(await fs.readFile(file,'utf8')),spy,ndx,{NDX100:reviewedThrough,SPY:spy[2]?.[1]?.replace('As of ','')});
 delete next.asOf.QQQ;
 await fs.writeFile(file,JSON.stringify({...next,indicesCheckedAt:day},null,2)+'\n');
 console.log(next.asOf,next.constituents.length);
}
async function main(){const archived=process.argv.includes('--from-verification');const read=async(key,url)=>{if(archived)return key==='SPY'?fs.readFile(new URL('verification/universe-spy.xlsx',root)):JSON.parse(await fs.readFile(new URL('verification/universe-'+key.toLowerCase()+'.json',root),'utf8'));const r=await fetch(url,{signal:AbortSignal.timeout(25000),...(key==='xyz'?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'metaAndAssetCtxs',dex:'xyz'})}:{})});if(!r.ok)throw Error(key+' HTTP '+r.status);return key==='SPY'?Buffer.from(await r.arrayBuffer()):r.json();};const [qqq,spy,...catalogs]=await Promise.all([read('QQQ',HOLDING_SOURCES.QQQ),read('SPY',HOLDING_SOURCES.SPY),...Object.entries(urls).map(([k,u])=>read(k,u))]);const d=intersectUniverse(qqq,spyRows(spy),Object.fromEntries(Object.keys(urls).map((k,i)=>[k,catalogs[i]])));d.checkedAt=new Date().toISOString();await fs.mkdir(new URL('data/',root),{recursive:true});await fs.writeFile(new URL('data/us-universe.json',root),JSON.stringify(d,null,2)+'\n');console.log(JSON.stringify({constituents:d.constituents.length,matched:d.securities.length,asOf:d.asOf,venues:Object.fromEntries(['Binance','Gate','Bitget','trade.xyz','Lighter','MEXC'].map(v=>[v,d.securities.filter(s=>d.markets[s.id][v]).length])),SNDK:d.markets.SNDK}));}
if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1]))await (process.argv.includes('--indices')?updateIndices():main());
