import {getMarketBinding} from './market-binding.ts';
const symbols=['CXMT','AAPL','NVDA','TSLA','MSFT','AMZN','META','GOOGL','AMD','INTC','PLTR','COIN','HOOD','MSTR','CRCL','MU','ORCL','AVGO','NFLX','BABA','TSM'].map(s=>s+'USDT');
export function validateBinanceSnapshot(data:any,now=Date.now()):boolean{
 if(!data||!Number.isFinite(data.collectedAt)||Math.abs(now-data.collectedAt)>60000||!Number.isFinite(data.metaAt)||data.metaAt>now+60000||now-data.metaAt>180000||!Array.isArray(data.info?.symbols)||!Array.isArray(data.book)||!Array.isArray(data.premium)||!Array.isArray(data.funding)||!Array.isArray(data.depth?.bids)||!Array.isArray(data.depth?.asks))return false;
 if(data.info.symbols.length>symbols.length||data.book.length>symbols.length||data.premium.length>symbols.length||data.funding.length>symbols.length)return false;
 const known=new Set(data.info.symbols.map((s:any)=>s.symbol));
 if(known.size!==data.info.symbols.length||!known.has('CXMTUSDT'))return false;
 for(const s of data.info.symbols)if(!symbols.includes(s.symbol)||s.quoteAsset!=='USDT'||s.baseAsset!==s.symbol.replace(/USDT$/,'')||s.contractType!=='TRADIFI_PERPETUAL'||s.underlyingType!==(s.symbol==='CXMTUSDT'?'CN_EQUITY':'EQUITY'))return false;
 const validTime=(v:any)=>Number.isFinite(Number(v))&&Number(v)>0&&Number(v)<=now+60000;
 if(!validTime(data.depth.E??data.depth.T))return false;
 for(const rows of [data.book,data.premium]){
  if(new Set(rows.map((x:any)=>x.symbol)).size!==rows.length)return false;
  if(rows.some((x:any)=>!known.has(x.symbol)||!validTime(x.time)))return false;
 }
 if(data.funding.some((x:any)=>!known.has(x.symbol)||!Number.isFinite(Number(x.fundingIntervalHours))||Number(x.fundingIntervalHours)<=0))return false;
 return data.book.length>0&&data.book.every((x:any)=>['bidPrice','askPrice','bidQty','askQty'].every(k=>Number.isFinite(Number(x[k]))&&Number(x[k])>=0));
}
export async function loadBinanceSnapshot():Promise<any>{
 const binding=getMarketBinding(),local=process.env.NODE_ENV==='development';
 const r=binding&&!local?await binding.get(binding.idFromName('binance-public-snapshot-v1')).fetch('https://internal/binance'):await fetch(local?'http://127.0.0.1:5173/__local/binance-snapshot':'https://ashare.date/api/binance/snapshot',{signal:AbortSignal.timeout(8000)});
 if(!r.ok)throw Error('Binance公共采集 HTTP '+r.status);
 const data=await r.json() as any;
 if(!validateBinanceSnapshot(data)||Date.now()-data.collectedAt>30000)throw Error('Binance公共采集离线、过期或响应不完整；禁止当作实时盘口');
 return data;
}
