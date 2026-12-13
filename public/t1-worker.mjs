import {replay,summarize} from './t1-replay.mjs';
self.onmessage=async event=>{
 try{
  const input=JSON.parse(await event.data.text());
  const baseline=replay(input);
  const qqq=baseline.history.map(day=>day.benchmark);
  const results=[{label:'T1-AM 原版',data:baseline},{label:'QQQ 买入持有',values:qqq}];
  let candidateError;
  try{
   results.splice(1,0,{label:'T1-AM 跳过近一月',data:replay(input,{skipRecentMonth:true})});
  }catch(error){candidateError=error.message;}
  for(const row of results){
   row.values??=row.data.history.map(day=>day.nav);
   row.stats=summarize(row.values);
   row.turnover=row.data?.executions.reduce((total,day)=>total+day.turnover,0);
  }
  self.postMessage({result:{results,candidateError}});
 }
 catch(error){self.postMessage({error:error.message});}
};
