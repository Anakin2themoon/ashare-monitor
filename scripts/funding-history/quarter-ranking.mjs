import {covered,DAY} from './core.mjs';
const venues=['Binance','Gate','Bitget','trade.xyz','Lighter'];
export function quarterRanking(assets,index,days,mode='complete',asOf=Math.floor(Date.now()/DAY)*DAY,desc=true){
 const all=assets.flatMap(a=>(index[a.id]?.pairsByDays?.[String(days)]??[]).filter(p=>p.end===asOf).map(p=>({...p,name:a.name})));
 const complete=all.filter(p=>p.monthlyCovered&&p.selectionVerified&&Number.isFinite(p.sampleApr));
 const strict=complete.filter(p=>p.consistent&&p.sampleApr>0&&p.validationDifference>0);
 const unique=rows=>[...new Map([...rows].sort((a,b)=>b.sampleApr-a.sampleApr||(a.long+a.short).localeCompare(b.long+b.short)).map(p=>[p.asset,p]).reverse()).values()].sort((a,b)=>b.sampleApr-a.sampleApr||a.asset.localeCompare(b.asset));
 const eligible=mode==='strict'?strict:complete;
 const rows=unique(eligible).sort((a,b)=>(a.sampleApr-b.sampleApr)*(desc?-1:1)||a.asset.localeCompare(b.asset)).slice(0,10),sourceRows=assets.flatMap(a=>venues.filter(v=>index[a.id]?.[v]).map(v=>({asset:a.id,venue:v,...index[a.id][v]})));
 const observations=assets.filter(a=>!complete.some(p=>p.asset===a.id)).map(a=>{const sources=sourceRows.filter(s=>s.asset===a.id),old=index[a.id]?.rankingAsOf;return {...a,sourceCount:sources.length,reason:old&&old!==asOf?'摘要截止落后，等待重算':sources.length<2?'可比较平台不足':'历史覆盖／训练区间待核',missing:sources.map(s=>{const intervals=(s.coverage??[]).filter(c=>c.verified).map(c=>({start:Math.max(asOf-days*DAY,c.start),end:Math.min(asOf,c.end)})).filter(c=>c.end>c.start).sort((a,b)=>a.start-b.start);let total=0,end=asOf-days*DAY;for(const c of intervals){const start=Math.max(end,c.start);if(c.end>start)total+=c.end-start;end=Math.max(end,c.end);}return {venue:s.venue,missingHours:Math.max(0,days*24-total/3600000),archiveStart:s.start,archiveEnd:s.end};})};});
 return {rows,observations,asOf,pairCount:all.length,completeSecurities:new Set(complete.map(p=>p.asset)).size,strictSecurities:new Set(strict.map(p=>p.asset)).size,sourceCount:sourceRows.length,coveredSources:sourceRows.filter(s=>covered(s,asOf-days*DAY,asOf)).length};
}
