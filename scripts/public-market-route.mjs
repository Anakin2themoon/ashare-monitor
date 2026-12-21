import { binancePublicUrl } from './binance-public-route.mjs';
import {US_IDS as us,US_MARKETS} from './us-universe.mjs';
export const CN_GATE_IDS=['CXMT','UNITREE','CAMBRICON','EOPTOLINK','IEIT','MONTAGE','FII','NAURA','AMEC','SUNGROW','CMOC','BLUEFOCUS','SHENHUA','YANGTZE','HYGON','MIDEA','BEIGENE','MOUTAI','HENGRUI','BIWIN','DEMINGLI','TAIJI'];
export const CN_XYZ_IDS=['CXMT','CAMBRICON','GIGADEV','UNITREE'];
const cn=CN_GATE_IDS;
const gateSymbols=new Set([...us,...cn].map(s=>s+'_USDT'));
export const publicMarketHosts={binance:'fapi.binance.com',gate:'api.gateio.ws',bitget:'api.bitget.com',mexc:'contract.mexc.com',tencent:'qt.gtimg.cn'};
export function compactPublicPayload(provider,url,data){
 if(provider!=='mexc'||new URL(url).pathname!=='/api/v1/contract/detail'||!Array.isArray(data?.data))return data;
 const wanted=new Set(['CXMTSTOCK_USDT',...Object.values(US_MARKETS).map(m=>m.MEXC).filter(Boolean)]);
 const keys=['symbol','baseCoinName','type','quoteCoin','state','contractSize','volUnit','minVol','maxVol','takerFeeRate'];
 return {...data,data:data.data.filter(s=>wanted.has(s.symbol)).map(s=>Object.fromEntries(keys.filter(k=>s[k]!==undefined).map(k=>[k,s[k]])))};
}
export function publicMarketUrl(provider,target){
 if(provider==='binance')return binancePublicUrl(target);
 if(provider==='binance-spot')return target==='/api/v3/ticker/24hr?symbol=USDCUSDT'?'https://data-api.binance.vision'+target:null;
 if(provider==='tencent')return typeof target==='string'&&/^\/q=(?:sh|sz)\d{6}(?:,(?:sh|sz)\d{6}){0,29}$/.test(target)?'https://qt.gtimg.cn'+target:null;
 if(!Object.hasOwn(publicMarketHosts,provider)||typeof target!=='string'||!target.startsWith('/')||target.startsWith('//'))return null;
 let u;try{u=new URL(target,'http://localhost');}catch{return null;}
 const q=u.searchParams,keys=[...q.keys()],only=allowed=>keys.every(k=>allowed.includes(k));
 if(new Set(keys).size!==keys.length||u.hash)return null;
 let valid=false;
 if(provider==='gate'){
  if(u.pathname==='/api/v4/futures/usdt/contracts')valid=keys.length===0;
  else if(u.pathname==='/api/v4/futures/usdt/order_book')valid=only(['contract','limit','with_id'])&&gateSymbols.has(q.get('contract'))&&['5','10','20','50','100'].includes(q.get('limit'))&&(!q.has('with_id')||q.get('with_id')==='true');
  else if(u.pathname==='/api/v4/spot/order_book')valid=only(['currency_pair','limit'])&&q.get('currency_pair')==='USDC_USDT'&&q.get('limit')==='5';
 }else if(provider==='bitget'){
  if(q.get('productType')!=='USDT-FUTURES')return null;
  if(u.pathname==='/api/v2/mix/market/contracts')valid=only(['productType','symbol'])&&(!q.has('symbol')||q.get('symbol')==='CXMTUSDT');
  else if(u.pathname==='/api/v2/mix/market/tickers')valid=only(['productType']);
  else if(u.pathname==='/api/v2/mix/market/current-fund-rate')valid=only(['productType']);
  else if(u.pathname==='/api/v2/mix/market/ticker')valid=only(['productType','symbol'])&&q.get('symbol')==='CXMTUSDT';
  else if(u.pathname==='/api/v2/mix/market/merge-depth')valid=only(['productType','symbol','limit'])&&new Set(['CXMTUSDT','UNITREEUSDT',...Object.values(US_MARKETS).map(m=>m.Bitget).filter(Boolean)]).has(q.get('symbol'))&&['20','50','100'].includes(q.get('limit'));
 }else if(provider==='mexc')valid=keys.length===0&&['/api/v1/contract/detail','/api/v1/contract/depth/CXMTSTOCK_USDT'].includes(u.pathname);
 return valid?'https://'+publicMarketHosts[provider]+u.pathname+u.search:null;
}
export function localPublicTarget(url,development){
 if(!development)return url;
 const u=new URL(url);if(u.protocol!=='https:'||u.username||u.password||u.port)return url;
 const provider=Object.keys(publicMarketHosts).find(p=>publicMarketHosts[p]===u.hostname);
 return provider?`http://127.0.0.1:5173/__local/${provider}${u.pathname}${u.search}`:url;
}
