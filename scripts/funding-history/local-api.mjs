import path from 'node:path';import {fileURLToPath} from 'node:url';
import {readJson} from './cache.mjs';
import {historyRoute,cleanHistorySeries,HISTORY_VENUES} from '../../lib/funding-history-storage.ts';
import {attestHistorySemantics} from './semantics.mjs';
const directory=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../.sites-runtime/funding-history');
import {DAY} from './core.mjs';
import {historyPairSummaries} from './summary.mjs';
async function readVenue(asset,venue){
 const s=await readJson(path.join(directory,asset+'--'+venue+'.json'));
 if(!s)return null;
 if(s.asset!==asset||s.venue!==venue)throw Error('Archive identity mismatch');
 return cleanHistorySeries(attestHistorySemantics({...s,quote:s.quote??(['trade.xyz','Lighter'].includes(venue)?'USDC':'USDT')}));
}
async function localIndex(manifest){
 const assets={};
 for(const s of Object.values(manifest?.series??{})){
  if(!historyRoute('http://localhost/api/funding/history?asset='+encodeURIComponent(s.asset))||!HISTORY_VENUES.includes(s.venue))continue;
  assets[s.asset]={...(assets[s.asset]??{}),[s.venue]:{count:s.count,updatedAt:s.updatedAt,end:s.end,error:s.error}};
 }
 for(const [asset,row] of Object.entries(assets)){
  if(!row.Binance||!row['trade.xyz'])continue;
  try{
   const legs=await Promise.all(['Binance','trade.xyz'].map(v=>readVenue(asset,v)));
   if(!legs.every(s=>s?.mapping==='verified'&&s.unitVerified))continue;
   const end=Math.floor(Math.min(...legs.map(s=>s.end))/DAY)*DAY;
   row.rankingAsOf=end;
   row.pairsByDays=Object.fromEntries([30,60,90].map(days=>[days,historyPairSummaries(legs,days,end)]));
   row.pairs=row.pairsByDays[30];
  }catch{row.rankingError='历史校验失败';}
 }
 return assets;
}
export function localHistoryApi(){
 let cached,revision;
 return async(req,res)=>{
 res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store');
 const selection=historyRoute('http://localhost/api/funding/history'+(req.url??''));if(req.method!=='GET'||!selection){res.statusCode=400;res.end(JSON.stringify({error:'Invalid history selection'}));return;}
 try{
  if(!selection.asset){
   const manifest=await readJson(path.join(directory,'manifest.json'));
   if(!cached||revision!==manifest?.updatedAt){
    revision=manifest?.updatedAt;
    cached=localIndex(manifest);
   }
   res.end(JSON.stringify({version:1,assets:await cached,at:Date.now()}));return;
  }
  const rows=[];for(const venue of HISTORY_VENUES){const s=await readVenue(selection.asset,venue);if(s)rows.push(s);}
  res.end(JSON.stringify({version:1,asset:selection.asset,series:rows,at:Date.now()}));
 }catch(e){res.statusCode=503;res.end(JSON.stringify({error:e.message}));}
};}
