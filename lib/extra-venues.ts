import {DATA_POLICY} from '../scripts/data-policy.mjs';
import {getMarketBinding,noteMarketStorage} from './market-binding.ts';
import {CN_GATE_IDS,CN_XYZ_IDS} from '../scripts/public-market-route.mjs';
import {US_IDS,US_MARKETS} from '../scripts/us-universe.mjs';
import {validPaperIndex} from '../scripts/paper-index-policy.mjs';
export function validateExtraVenues(d:any,now=Date.now()):boolean{
 if(!d||!Number.isFinite(d.collectedAt)||Math.abs(now-d.collectedAt)>DATA_POLICY.collectorTtlMs)return false;
 if(d.indexUniverse!=null&&!validPaperIndex(d.indexUniverse,now))return false;
 if(d.collectionStats!=null&&(typeof d.collectionStats!=='object'||JSON.stringify(d.collectionStats).length>10000))return false;
 const b=d.bitget,l=d.lighter;
 const max=US_IDS.length+CN_GATE_IDS.length+CN_XYZ_IDS.length;
 const list=(rows:any,key:string)=>Array.isArray(rows)&&rows.length<=max&&new Set(rows.map((r:any)=>r[key])).size===rows.length;
 if(!b||!l||!list(b.specs,'symbol')||!list(b.tickers,'symbol')||!list(b.funding,'symbol')||!list(l.details,'symbol')||!l.quotes||typeof l.quotes!=='object'||Object.keys(l.quotes).length>max)return false;
 const bitget=new Set(['CXMTUSDT','UNITREEUSDT',...Object.values(US_MARKETS).map(m=>m.Bitget).filter(Boolean)]);
 if(b.specs.some((s:any)=>!bitget.has(s.symbol))||b.tickers.some((s:any)=>!b.specs.some((c:any)=>c.symbol===s.symbol))||b.funding.some((s:any)=>!b.specs.some((c:any)=>c.symbol===s.symbol))||l.details.some((s:any)=>!['CXMT','UNITREE'].includes(s.symbol)&&US_MARKETS[s.symbol]?.Lighter!==s.symbol)||Object.keys(l.quotes).some(id=>!l.details.some((c:any)=>String(c.market_id)===id)))return false;
 for(const [key,rowsKey] of [['gate','specs'],['xyz','specs']] as const){const v=d[key];if(v&&(!list(v[rowsKey],key==='gate'?'name':'name')||!v.quotes||Object.keys(v.quotes).length>max))return false;}
 if(d.gate&&(d.gate.specs.some((s:any)=>!Object.values(US_MARKETS).some(m=>m.Gate===s.name)&&!CN_GATE_IDS.some(id=>id+'_USDT'===s.name))||Object.keys(d.gate.quotes).some(name=>!d.gate.specs.some((s:any)=>s.name===name))))return false;
 if(d.gate?.tickers&&(!d.gate.tickers||typeof d.gate.tickers!=='object'||Object.keys(d.gate.tickers).length>max||Object.keys(d.gate.tickers).some(name=>!d.gate.specs.some((s:any)=>s.name===name))))return false;
 if(d.xyz&&(d.xyz.specs.some((s:any)=>!Object.values(US_MARKETS).some(m=>m['trade.xyz']===s.name)&&!CN_XYZ_IDS.some(id=>'xyz:'+id===s.name))||Object.keys(d.xyz.quotes).some(name=>!d.xyz.specs.some((s:any)=>s.name===name))))return false;
 return true;
}
let cached:any=null,readAt=0,pending:Promise<any>|null=null;
export async function loadExtraVenues():Promise<any>{
 if(cached&&Date.now()-readAt<2000&&Date.now()-cached.collectedAt<DATA_POLICY.collectorTtlMs){noteMarketStorage('CEX / DEX',cached.storage);return cached;}
 if(pending){const data=await pending;noteMarketStorage('CEX / DEX',data.storage);return data;}
 pending=(async()=>{const b=getMarketBinding(),local=process.env.NODE_ENV==='development';
  const r=b&&!local?await b.get(b.idFromName('extra-venues-v1')).fetch('https://internal/venues'):await fetch(local?'http://127.0.0.1:5173/__local/extra-venues':'https://ashare.date/api/venues/snapshot',{signal:AbortSignal.timeout(8000)});
  if(!r.ok)throw Error('平台公共采集 HTTP '+r.status);const d=await r.json() as any;noteMarketStorage('CEX / DEX',d.storage);
  if(!validateExtraVenues(d)||Date.now()-d.collectedAt>DATA_POLICY.collectorTtlMs)throw Error(`平台公共采集离线或过期：距上次上传${Number.isFinite(d?.collectedAt)?Math.floor((Date.now()-d.collectedAt)/1000):'未知'}秒；旧盘口停用`);cached=d;readAt=Date.now();return d;
 })().finally(()=>{pending=null;});return pending;
}
export function lighterTime(value:unknown):number|null{const n=Number(value);if(!Number.isFinite(n)||n<=0)return null;return n>1e14?n/1000:n<1e11?n*1000:n;}
export function lighterRate(value:unknown):number|null{return value===null||value===undefined||value===''||!Number.isFinite(Number(value))?null:Number(value)/100;}
