import path from 'node:path';import {fileURLToPath} from 'node:url';
import {readJson} from './cache.mjs';
import {historyRoute,cleanHistorySeries,HISTORY_VENUES} from '../../lib/funding-history-storage.ts';
import {attestHistorySemantics} from './semantics.mjs';
const directory=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../.sites-runtime/funding-history');
export function localHistoryApi(){return async(req,res)=>{
 res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store');
 const selection=historyRoute('http://localhost/api/funding/history'+(req.url??''));if(req.method!=='GET'||!selection){res.statusCode=400;res.end(JSON.stringify({error:'Invalid history selection'}));return;}
 try{
  if(!selection.asset){const manifest=await readJson(path.join(directory,'manifest.json')),assets={};for(const s of Object.values(manifest?.series??{}))assets[s.asset]={...(assets[s.asset]??{}),[s.venue]:{count:s.count,updatedAt:s.updatedAt,end:s.end,error:s.error}};res.end(JSON.stringify({version:1,assets,at:Date.now()}));return;}
  const rows=[];for(const venue of HISTORY_VENUES){const s=await readJson(path.join(directory,selection.asset+'--'+venue+'.json'));if(s)rows.push(cleanHistorySeries(attestHistorySemantics({...s,quote:s.quote??(['trade.xyz','Lighter'].includes(venue)?'USDC':'USDT')})));}
  res.end(JSON.stringify({version:1,asset:selection.asset,series:rows,at:Date.now()}));
 }catch(e){res.statusCode=503;res.end(JSON.stringify({error:e.message}));}
};}
