import {stats} from './factor-charts.mjs';
import {monthlyWindows} from './monthly-calendar.mjs';
const el=id=>document.getElementById(id);
const pool=el('pool'), month=el('rebalance-month'), quotes=new Map();
let sequence=0, shownPool, latestKey, pending=false;
function table(columns,rows){
 const table=document.createElement('table');
 const head=table.createTHead().insertRow();
 for(const name of columns){const th=document.createElement('th');th.textContent=name;head.append(th);}
 const body=table.createTBody();
 for(const row of rows){const tr=body.insertRow();for(const text of row)tr.insertCell().textContent=text;}
 return table;
}
async function json(path){
 const response=await fetch(path,{cache:'no-store',signal:AbortSignal.timeout(15000)});
 if(!response.ok)throw Error('HTTP '+response.status);
 return response.json();
}
async function refresh(reset=false){
 const token=++sequence, selectedPool=pool.value;
 pending=true;
 el('refresh-portfolio').disabled=true;
 try{
  const data=await json('/factor-lab/monthly-targets.json');
  if(token!==sequence)return;
  const months=data.pools[selectedPool].months, latest=months.at(-1).execution;
  const link=el('ledger-current-target');
  if(link)link.textContent=latest.slice(0,7)+' 最新研究目标 · 查看股现配置与报价';
  const key=reset||shownPool!==selectedPool||month.value===latestKey?latest:month.value;
  month.replaceChildren(...months.toReversed().map(m=>new Option(m.execution.slice(0,7),m.execution)));
  month.value=months.some(m=>m.execution===key)?key:latest;
  latestKey=latest;shownPool=selectedPool;
  const index=months.findIndex(m=>m.execution===month.value), current=months[index];
  const before=months[index-1]?.targets.filter(t=>t.weight>0).map(t=>t.ticker);
  const tickers=current.targets.map(t=>t.ticker);
  const isLatest=current.execution===latest;
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const windows=monthlyWindows(), next=windows.filter(w=>w.execution>today).slice(0,6);
  const expected=windows.filter(w=>w.execution<=today).at(-1);
  const allocation=current.allocation;
  const cash=allocation?.weights.CASH??0;
  const pct=n=>(n*100).toFixed(2)+'%';
  el('portfolio-window').textContent=data.factor+' · 信号 '+current.signal+' → 调仓 '+current.execution+' · 成分 '+current.membersAsOf+' · 评分 '+current.coverage+'/'+current.members+(isLatest&&expected&&expected.execution>latest?'｜新一期数据待发布':'');
  stats('portfolio-allocation',[['股票目标',pct(1-cash),1-cash],['现金目标',pct(cash),cash],['站上 200 日线',allocation?allocation.above+' / '+allocation.valid:'—',allocation?.valid?allocation.above/allocation.valid:null],['宽度覆盖',allocation?allocation.valid+' / '+allocation.members:'—',allocation?.members?allocation.valid/allocation.members:null]]);
  el('calendar').replaceChildren(table(['信号收盘','计划调仓收盘'],next.map(w=>[w.signal,w.execution])));
  el('exits').textContent=before?'本期移出目标组合　'+(before.filter(t=>!current.targets.some(row=>row.ticker===t&&row.weight>0)).join('、')||'无'):'上一期目标未收录';
  function paint(){
   el('positions').replaceChildren(table(['排名','股票','目标权重','本期变化','动量得分',...(isLatest?['最新价 USD','日涨跌','行情时间 · 美东']:[])],current.targets.map((t,i)=>{
    const q=quotes.get(t.ticker);
    return [i+1,(q?.name&&isLatest?q.name+' · ':'')+t.ticker,pct(t.weight),!t.weight?'未配置':!before?'—':before.includes(t.ticker)?'保留':'新增',(t.score*100).toFixed(2)+'%',
     ...(isLatest?[q?.price.toFixed(2)??'—',Number.isFinite(q?.changePct)?q.changePct.toFixed(2)+'%':'—',q?.asOf??'缺报价']:[])];
   })));
  }
  paint();
  if(!isLatest){el('portfolio-status').textContent='历史目标快照 · 权重为计划调仓权重';return;}
  el('portfolio-status').textContent='正在查询腾讯行情…';
  const fresh=await json('/api/portfolio/quotes?symbols='+encodeURIComponent(tickers.join(',')));
  if(token!==sequence)return;
  for(const ticker of tickers){const q=fresh[ticker];if(q&&(!quotes.has(ticker)||q.asOf>=quotes.get(ticker).asOf))quotes.set(ticker,q);}
  paint();
  el('portfolio-status').textContent='腾讯行情 · '+Object.keys(fresh).length+'/'+tickers.length+' · '+'北京时间 '+new Date().toLocaleTimeString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false})+' 检查 · 缺报沿用上次时间与价格';
 }catch(error){
  if(token===sequence)el('portfolio-status').textContent='刷新失败 · '+error.message+'。已载入数据保留原日期。';
 }finally{if(token===sequence){pending=false;el('refresh-portfolio').disabled=false;}}
}
pool.addEventListener('change',()=>refresh(true));
month.addEventListener('change',()=>refresh());
el('refresh-portfolio').addEventListener('click',()=>refresh());
const visibleRefresh=()=>{if(!document.hidden&&!pending)refresh();};
document.addEventListener('visibilitychange',visibleRefresh);
setInterval(visibleRefresh,60000);
await refresh(true);
