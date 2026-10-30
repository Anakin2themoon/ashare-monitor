import {normalizeEvents,covered} from './core.mjs';
// Intersect independent coverage evidence; neither observed records nor a zero rate imply coverage.
function intervals(series,start,end){const rows=(series.coverage??[]).filter(c=>c.verified&&Number.isFinite(c.start)&&Number.isFinite(c.end)&&c.end>c.start).map(c=>({start:Math.max(start,c.start),end:Math.min(end,c.end)})).filter(c=>c.end>c.start).sort((a,b)=>a.start-b.start),out=[];for(const c of rows){const old=out.at(-1);if(old&&c.start<=old.end)old.end=Math.max(old.end,c.end);else out.push({...c});}return out;}
export function fundingCurve(long,short,{start,end}){
 if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start||long.asset!==short.asset||long.venue===short.venue)throw Error('Invalid funding curve selection');
 const left=intervals(long,start,end),right=intervals(short,start,end),segments=[];
 for(const a of left)for(const b of right){const lo=Math.max(a.start,b.start),hi=Math.min(a.end,b.end);if(lo<hi)segments.push({start:lo,end:hi});}
 segments.sort((a,b)=>a.start-b.start);
 const complete=covered(long,start,end)&&covered(short,start,end),l=normalizeEvents(long.events,start,end).filter(e=>e.kind==='Regular'),s=normalizeEvents(short.events,start,end).filter(e=>e.kind==='Regular'),points=[];
 for(const [i,part]of segments.entries()){
  if(i>0)points.push({at:(segments[i-1].end+part.start)/2,value:null,kind:'gap',segment:null});
  let cumulative=0;points.push({at:part.start,value:0,kind:'origin',segment:i+1,segmentStart:part.start,delta:0,longCount:0,shortCount:0});
  const grouped=new Map();for(const [events,side]of [[l,'long'],[s,'short']])for(const e of events)if(e.at>=part.start&&e.at<part.end){const row=grouped.get(e.at)??{at:e.at,longRate:0,shortRate:0,longCount:0,shortCount:0};row[side+'Rate']+=e.rate;row[side+'Count']++;grouped.set(e.at,row);}
  for(const row of [...grouped.values()].sort((a,b)=>a.at-b.at)){const delta=row.shortRate-row.longRate;cumulative+=delta;points.push({...row,value:cumulative,delta,kind:'settlement',segment:i+1,segmentStart:part.start});}
  points.push({at:part.end,value:cumulative,kind:'end',segment:i+1,segmentStart:part.start,delta:0,longCount:0,shortCount:0});
 }
 return {complete,segments,points,total:complete?points.at(-1)?.value??0:null,mode:complete?'window':'segments',basis:'空腿累计普通结算费率−多腿累计普通结算费率；未扣交易成本；缺口不补零，各核实区段独立归零'};
}
