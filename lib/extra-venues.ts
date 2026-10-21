import {getMarketBinding} from './market-binding.ts';
export function validateExtraVenues(d:any,now=Date.now()):boolean{
 if(!d||!Number.isFinite(d.collectedAt)||Math.abs(now-d.collectedAt)>60000)return false;
 const b=d.bitget,l=d.lighter;
 return !!b&&!!l&&Array.isArray(b.specs)&&b.specs.length<=21&&Array.isArray(b.tickers)&&b.tickers.length<=21&&Array.isArray(b.funding)&&b.funding.length<=21&&Array.isArray(l.details)&&l.details.length<=21&&l.quotes&&typeof l.quotes==='object'&&Object.keys(l.quotes).length<=21;
}
let cached:any=null,pending:Promise<any>|null=null;
export async function loadExtraVenues():Promise<any>{
 if(cached&&Date.now()-cached.collectedAt<5000)return cached;
 if(pending)return pending;
 pending=(async()=>{const b=getMarketBinding(),local=process.env.NODE_ENV==='development';
  const r=b&&!local?await b.get(b.idFromName('extra-venues-v1')).fetch('https://internal/venues'):await fetch(local?'http://127.0.0.1:5173/__local/extra-venues':'https://ashare.date/api/venues/snapshot',{signal:AbortSignal.timeout(8000)});
  if(!r.ok)throw Error('平台公共采集 HTTP '+r.status);const d=await r.json() as any;
  if(!validateExtraVenues(d)||Date.now()-d.collectedAt>30000)throw Error('平台公共采集离线或过期');cached=d;return d;
 })().finally(()=>{pending=null;});return pending;
}
export function lighterTime(value:unknown):number|null{const n=Number(value);if(!Number.isFinite(n)||n<=0)return null;return n>1e14?n/1000:n<1e11?n*1000:n;}
export function lighterRate(value:unknown):number|null{return value===null||value===undefined||value===''||!Number.isFinite(Number(value))?null:Number(value)/100;}
