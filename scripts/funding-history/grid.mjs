import {DAY,covered} from './core.mjs';
const HOUR=3600000;
// This audit establishes consistency of returned settlement timestamps, not an
// exchange guarantee that its archive is complete. Cadence changes/holes fail
// closed instead of applying today's fundingHours to the preceding month.
export function auditReturnedGrid(series){
 const events=series.events.filter(e=>e.kind==='Regular'),slots=events.map(e=>Math.round(e.at/HOUR)*HOUR);
 /** @type {{method:string,description:string,intervalMs:number|null,coverage:Array<{start:number,end:number,verified:boolean}>,reasons:string[]}} */
 const result={method:'returned-event-grid',description:'完整分页＋返回事件结算网格一致性核验，非交易所历史完整性承诺',intervalMs:null,coverage:[],reasons:[]};
 if(!series.exhausted||!series.unitVerified||series.error){result.reasons.push('分页失败或单位未核实');return result;}
 if(events.length<3||events.at(-1).at-events[0].at<7*DAY){result.reasons.push('历史跨度不足7天');return result;}
 if(events.some((e,i)=>Math.abs(e.at-slots[i])>10000)){result.reasons.push('结算时间未对齐小时网格');return result;}
 const gaps=slots.slice(1).map((t,i)=>t-slots[i]),interval=Math.min(...gaps);
 if(![1,2,4,8].map(h=>h*HOUR).includes(interval)||gaps.some(x=>x!==interval)){result.reasons.push('结算周期变化或记录缺口，需分段历史日程核验');return result;}
 result.intervalMs=interval;
 // A leading/trailing absent settlement beyond one entire interval is not
 // bridged merely because the source returned a short page.
 const start=slots[0]-series.start<interval?series.start:slots[0],end=Math.min(series.end,slots.at(-1)+interval);
 if(start>series.start)result.reasons.push('窗口起点前历史缺失（上市或来源保留不足）');
 if(end<series.end)result.reasons.push('末尾结算记录缺失');
 if(start<end)result.coverage=[{start,end,verified:true}];
 return result;
}
// Older frequency changes must not erase a fully observed recent month.
// Each shorter window is audited from its own returned events; no interval
// across an uncertain transition is silently filled in.
export function auditHistoryWindows(series){
 const grid=auditReturnedGrid(series),coverage=[...grid.coverage],windows={};
 for(const end of [...new Set([series.end,Math.floor(series.end/DAY)*DAY])])for(const days of [90,60,30,14,7]){
  const start=end-days*DAY;if(start<series.start)continue;
  const audit=auditReturnedGrid({...series,start,end,events:series.events.filter(e=>e.at>=start&&e.at<end)});windows[end===series.end?days:days+':utc']=audit;
  if(!covered({coverage},start,end))coverage.push(...audit.coverage);
 }
 return {...grid,coverage,windows};
}

