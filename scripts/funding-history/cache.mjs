import fs from 'node:fs/promises';import path from 'node:path';import {randomUUID} from 'node:crypto';
import {DAY,normalizeEvents} from './core.mjs';
import {fetchHistory,validateCoverage} from './adapters.mjs';
import {auditHistoryWindows} from './grid.mjs';
export {auditReturnedGrid} from './grid.mjs';
export const cacheKey=instrument=>{
 if(!/^[A-Z0-9._-]{1,40}$/.test(instrument.asset)||!['Binance','Gate','Bitget','trade.xyz','Lighter'].includes(instrument.venue))throw Error('Invalid cache identity');
 return instrument.asset+'--'+instrument.venue;
};
export async function atomicJson(file,data){await fs.mkdir(path.dirname(file),{recursive:true});const temp=file+'.tmp-'+process.pid+'-'+randomUUID();await fs.writeFile(temp,JSON.stringify(data));await fs.rename(temp,file);}
export async function readJson(file){try{return JSON.parse(await fs.readFile(file,'utf8'));}catch(e){if(e.code==='ENOENT')return null;throw e;}}

export async function updateCachedHistory(instrument,{directory,start,end,request,clock=Date.now,onPage}={}){
 const file=path.join(directory,cacheKey(instrument)+'.json'),old=await readJson(file);
 if(old&&old.symbol!==instrument.symbol)throw Error('Cached instrument identity changed');
 if(old&&old.start<=start&&old.end===end&&old.exhausted&&!old.error)return {...old,cacheHit:true};
 // A successful archive is extended with an overlap to catch settlement
 // revisions. Failed/truncated archives are fetched afresh, not blessed.
 const increment=old?.exhausted&&!old.error&&old.start<=start&&old.end<end&&old.end>start;
 const queryStart=increment?Math.max(start,old.end-DAY):start;
 const fresh=await fetchHistory({...instrument,start:queryStart,end},{request,clock,onPage});
 if(fresh.error&&old?.exhausted&&!old.error)return {...old,cacheHit:false,retainedPrevious:true,backfillError:fresh.error};
 let data={...fresh,quote:instrument.quote,start};
 if(increment){
  // New overlap wins only after comparison: a source changing an old rate
  // raises a visible error and keeps the old archive on disk.
  normalizeEvents([...old.events,...fresh.events],start,end);
  const seen=new Set(fresh.events.map(e=>e.at+':'+e.kind));
  if(old.events.some(e=>e.at>=queryStart&&!seen.has(e.at+':'+e.kind))){
   return {...old,cacheHit:false,retainedPrevious:true,backfillError:'Overlap missing previously observed settlement'};
  }
  data.events=normalizeEvents([...old.events.filter(e=>fresh.error||e.at<queryStart),...fresh.events],start,end);
 }
 if(fresh.error&&increment){data.coverage=old.coverage.filter(x=>x.end<=queryStart);data.exhausted=false;}
 const grid=auditHistoryWindows(data);data={...data,grid,coverage:grid.coverage,reasons:[...new Set([...data.reasons.filter(x=>!x.includes('日程未核实')), ...grid.reasons])],cacheHit:false};
 await atomicJson(file,data);return data;
}
