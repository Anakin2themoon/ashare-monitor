const symbols=new Set(['CXMTUSDT',...['AAPL','NVDA','TSLA','MSFT','AMZN','META','GOOGL','AMD','INTC','PLTR','COIN','HOOD','MSTR','CRCL','MU','ORCL','AVGO','NFLX','BABA','TSM'].map(s=>s+'USDT')]);
// Fixed public-data allowlist: never accept arbitrary hosts, signed endpoints,
// credentials, trading methods, or unbounded depth parameters.
export function binancePublicUrl(target) {
 if(typeof target!=='string'||!target.startsWith('/')||target.startsWith('//'))return null;
 let u;try{u=new URL(target,'http://localhost');}catch{return null;}
 if(u.hash)return null;
 const simple=['/fapi/v1/exchangeInfo','/fapi/v1/ticker/bookTicker','/fapi/v1/fundingInfo'];
 const keys=[...u.searchParams.keys()];
 if(new Set(keys).size!==keys.length)return null;
 if(simple.includes(u.pathname)){if(keys.length)return null;}
 else if(u.pathname==='/fapi/v1/premiumIndex'){
  if(keys.some(k=>k!=='symbol')||keys.length&&!symbols.has(u.searchParams.get('symbol')))return null;
 }else if(u.pathname==='/fapi/v1/depth'){
  if(keys.some(k=>!['symbol','limit'].includes(k))||!symbols.has(u.searchParams.get('symbol'))||!['5','10','20','50','100'].includes(u.searchParams.get('limit')))return null;
 }else return null;
 return 'https://fapi.binance.com'+u.pathname+u.search;
}
