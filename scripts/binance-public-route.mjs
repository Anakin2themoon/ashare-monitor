import {BINANCE_SYMBOLS} from './binance-symbols.mjs';
import {watch as dividendTickers} from '../lib/dividend-calendar.mjs';
// Local collector process only. The public Worker never registers crypto symbols.
let cryptoSymbols=new Set();
export function registerCrypto(coins){
 cryptoSymbols=new Set(coins.filter(c=>/^[A-Z][A-Z0-9]{0,17}$/.test(c)).slice(0,20).map(c=>c+'USDT'));
}
const symbols=new Set(BINANCE_SYMBOLS);
const dividendSymbols=new Set(dividendTickers.map(t=>t+'USDT'));
// Fixed public-data allowlist: never accept arbitrary hosts, signed endpoints,
// credentials, trading methods, or unbounded depth parameters.
export function binancePublicUrl(target) {
 if(typeof target!=='string'||!target.startsWith('/')||target.startsWith('//'))return null;
 let u;try{u=new URL(target,'http://localhost');}catch{return null;}
 if(u.hash)return null;
 const simple=['/fapi/v1/exchangeInfo','/fapi/v1/ticker/bookTicker','/fapi/v1/ticker/24hr','/fapi/v1/fundingInfo','/fapi/v1/tradingSchedule'];
 const keys=[...u.searchParams.keys()];
 if(new Set(keys).size!==keys.length)return null;
 if(simple.includes(u.pathname)){if(keys.length)return null;}
 else if(u.pathname==='/fapi/v1/assetIndex'){
  if(keys.length!==1||keys[0]!=='symbol'||u.searchParams.get('symbol')!=='USDTUSD')return null;
 }else if(u.pathname==='/fapi/v1/fundingRate'){
  if(keys.length===2&&cryptoSymbols.has(u.searchParams.get('symbol'))&&u.searchParams.get('limit')==='100')return 'https://fapi.binance.com'+u.pathname+u.search;
  if(keys.length!==1||keys[0]!=='limit'||u.searchParams.get('limit')!=='1000')return null;
 }else if(u.pathname==='/fapi/v1/premiumIndex'){
  if(keys.some(k=>k!=='symbol')||keys.length&&!symbols.has(u.searchParams.get('symbol')))return null;
 }else if(u.pathname==='/fapi/v1/openInterest'){
  if(keys.length!==1||!symbols.has(u.searchParams.get('symbol')))return null;
 }else if(u.pathname==='/fapi/v1/klines'){
  if(keys.length!==3||!dividendSymbols.has(u.searchParams.get('symbol'))||u.searchParams.get('interval')!=='1m'||u.searchParams.get('limit')!=='181')return null;
 }else if(u.pathname==='/fapi/v1/depth'){
  if(keys.length===2&&(cryptoSymbols.has(u.searchParams.get('symbol'))||dividendSymbols.has(u.searchParams.get('symbol')))&&u.searchParams.get('limit')==='50')return 'https://fapi.binance.com'+u.pathname+u.search;
  if(keys.some(k=>!['symbol','limit'].includes(k))||!symbols.has(u.searchParams.get('symbol'))||!['5','10','20','50','100'].includes(u.searchParams.get('limit')))return null;
 }else return null;
 return 'https://fapi.binance.com'+u.pathname+u.search;
}
