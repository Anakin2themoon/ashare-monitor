import {heatmap} from './factor-charts.mjs';
const byId=id=>document.getElementById(id);
const strategy=byId('ledger-strategy'),year=byId('ledger-year'),pool=byId('pool'),download=byId('ledger-export');
const percent=n=>(n*100).toFixed(2)+'%';
const points=n=>(n*100).toFixed(2)+' 个百分点';
const trend=v=>v==null?'待确认':v?'持有':'偏空';
let data,request=0,selected;
function makeTable(columns,rows){
 const table=document.createElement('table'),head=table.createTHead().insertRow();
 for(const name of columns){const th=document.createElement('th');th.textContent=name;head.append(th);}
 const body=table.createTBody();
 for(const row of rows){
  const tr=body.insertRow();
  for(const value of row){const td=tr.insertCell();if(value instanceof Node)td.append(value);else td.textContent=value;}
 }
 return table;
}
function allocation(m){
 const tickers=new Set([...m.picks,...Object.keys(m.opening),...Object.keys(m.closing)]);
 tickers.delete('CASH');
 return [...tickers,'CASH'].map(t=>{
  const target=m.allocation ? m.allocation.weights[t]??0 : t==='CASH'?1-m.picks.length*m.targetWeight:m.picks.includes(t)?m.targetWeight:0;
  return [t,target,m.opening[t]??0,m.closing[t]??0];
 });
}
const cash=m=>m.allocation?.weights.CASH??(1-m.picks.length*m.targetWeight);
const visibleMonths=()=>data[strategy.value].months.filter(m=>year.value==='recent'?m.month>='2020-01':m.month.startsWith(year.value));
function render(){
 const visible=visibleMonths();
 const rows=visible.toReversed();
 const m=rows.find(r=>r.month===selected)??rows[0];
 selected=m.month;
 byId('ledger-status').textContent=visible[0].execution+' 至 '+visible.at(-1).end+' · 选月份查看持仓';
 heatmap(visible,byId('measure').value,selected,key=>{selected=key;render();});
 byId('ledger-summary').replaceChildren(makeTable(['月份','调仓日','目标持仓','目标证券仓位','目标现金','月末现金','扣费月收益',pool.value==='sp500'?'SPY 月收益':'QQQ 月收益','超额（百分点）','月内最大回撤','月末距高点','月末净值'],rows.map(r=>{
  const button=document.createElement('button');
  button.type='button';button.textContent=r.month;button.setAttribute('aria-pressed',String(r.month===selected));
  button.onclick=()=>{selected=r.month;render();byId('ledger-title').focus();};
  const tickers=allocation(r).filter(([ticker,weight])=>ticker!=='CASH'&&weight>0).map(([ticker])=>ticker);
  return [button,r.execution,tickers.join('、')||'现金',percent(1-cash(r)),percent(cash(r)),percent(r.closing.CASH),percent(r.ret),percent(r.benchmark),
   ((r.ret-r.benchmark)*100).toFixed(2),percent(r.drawdown),percent(r.underwater),r.nav.toFixed(4)];
 })));
 const title=byId('ledger-title');
 title.tabIndex=-1;
 const sizing=m.allocation;
 const coverage=sizing?.members?' · 宽度覆盖 '+sizing.valid+'/'+sizing.members+
  (sizing.valid/sizing.members<.8?(m.attribution?'，宽度按中性处理':'，覆盖不足按现金处理'):''):'';
 title.textContent=m.month+' 持仓 · '+data[m.factor].label+' · '+m.execution+' 调仓'+coverage;
 byId('ledger-positions').replaceChildren(makeTable(['证券','目标权重','模拟成交后权重','月末漂移权重'],allocation(m).map(([t,...values])=>[t==='CASH'?'现金':t,...values.map(v=>{
   const cell=document.createElement('span');cell.className='weight';cell.textContent=percent(v);
   cell.style.setProperty('--fill',Math.min(100,Math.max(0,100*v))+'%');return cell;
  })])));
 byId('ledger-attribution').hidden=!m.attribution;
 if(m.attribution){
  const a=m.attribution;
  const width=sizing.breadth==null?'缺失':percent(sizing.breadth);
  byId('ledger-workflow-observation').textContent='站上 50 日均线的成分股 '+width+
   ' · 45 周 '+trend(sizing.weekly)+' · 225 日 '+trend(sizing.daily)+' · 动量目标仓位 '+percent(sizing.budget);
  byId('ledger-attribution-table').replaceChildren(makeTable(['基准月收益','同批股票满仓 · 无费','配置后 · 无费','配置后 · 扣费','选股影响','ETF 与现金配置影响','交易费用影响'],[
   [percent(m.benchmark),percent(a.fullReturn),percent(a.grossReturn),percent(m.ret),points(a.selection),points(a.allocation),points(a.fees)]
  ]));
 }
}
function years(){
 const old=year.value;
 const values=[...new Set(data[strategy.value].months.map(m=>m.month.slice(0,4)))].reverse();
 year.replaceChildren(new Option('2020 年至今','recent'),...values.map(y=>new Option(y,y)));
 year.value=values.includes(old)?old:'recent';render();
}
async function load(){
 const seq=++request,old=strategy.value;
 download.disabled=true;data=null;strategy.disabled=year.disabled=true;
 byId('ledger-attribution').hidden=true;
 byId('months').replaceChildren();byId('return-summary').replaceChildren();byId('measure').disabled=true;
 byId('ledger-summary').replaceChildren();byId('ledger-positions').replaceChildren();byId('ledger-comparison').replaceChildren();
 byId('ledger-status').textContent='正在读取月报…';byId('ledger-title').textContent='持仓占比';
 try{
  const root='/factor-lab/monthly/'+pool.value;
  const comparisonRequest=fetch(root+'-comparison.json',{cache:'no-cache'}).then(r=>r.ok?r.json():null).catch(()=>null);
  const response=await fetch(root+'.json',{cache:'no-cache'});
  if(!response.ok)throw Error('HTTP '+response.status);
  const result=await response.json();
  if(seq!==request)return;
  data=result;byId("measure").disabled=false;strategy.replaceChildren(...Object.entries(data).map(([k,s])=>new Option(s.label,k)));
  strategy.value=data[old]?old:data.workflowBreadth?'workflowBreadth':data.stockCash?'stockCash':'momentum';years();download.disabled=strategy.disabled=year.disabled=false;
  const comparison=await comparisonRequest;
  if(seq!==request||!comparison)return;
  const entries=Object.values(comparison);
  const bench=entries[0].baseline['2020-01-01'].benchmark;
  byId('ledger-comparison').replaceChildren(makeTable(['组合','2020起净年化','2020起日频最大回撤','2023起净年化','2020起年化 · 30 bp','2020起年化 · 末价代理'],
   [...entries.map(v=>{
    const a=v.baseline['2020-01-01'];
    return [v.label,percent(a.annualReturn),percent(a.drawdown),percent(v.baseline['2023-01-01'].annualReturn),
     v.cost30?percent(v.cost30['2020-01-01'].annualReturn):'—',v.proxy?percent(v.proxy['2020-01-01'].annualReturn):'—'];
   }),[pool.value==='sp500'?'SPY':'QQQ',percent(bench.annualReturn),percent(bench.drawdown),percent(entries[0].baseline['2023-01-01'].benchmark.annualReturn),'—','—']]));
 }catch(error){if(seq===request)byId('ledger-status').textContent='历史月报读取失败 · '+error.message;}
}
download.onclick=()=>{
 const hasAttribution=Boolean(visibleMonths()[0]?.attribution);
 const extraColumns=hasAttribution?['满仓动量无费收益','配置后无费收益','选股影响','ETF与现金配置影响','费用影响','50日宽度','有效成分股数','成分股数','45周状态','225日状态']:[];
 const rows=[['股票池','策略','月份','信号日','调仓日','估值日','当期因子','月初净值','月末净值','组合月收益','基准月收益','月内最大回撤','月末距高点','证券','目标权重','成交后权重','月末权重',...extraColumns]];
 for(const m of visibleMonths()){
  const a=m.attribution,s=m.allocation;
  const extra=a?[a.fullReturn,a.grossReturn,a.selection,a.allocation,a.fees,s.breadth??'',s.valid,s.members,trend(s.weekly),trend(s.daily)]:[];
  for(const position of allocation(m))rows.push([pool.value,data[strategy.value].label,m.month,m.signal,m.execution,m.end,data[m.factor].label,m.startNav,m.nav,m.ret,m.benchmark,m.drawdown,m.underwater,...position,...extra]);
 }
 const csv=rows.map(r=>r.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(',')).join('\r\n');
 const url=URL.createObjectURL(new Blob(['\ufeff',csv],{type:'text/csv;charset=utf-8'}));
 const a=document.createElement('a');a.href=url;a.download=pool.value+'-'+strategy.value+'-'+year.value+'-monthly.csv';a.click();
 setTimeout(()=>URL.revokeObjectURL(url),1000);
};
pool.addEventListener('change',load);strategy.onchange=years;year.onchange=render;byId('measure').onchange=render;
await load();
