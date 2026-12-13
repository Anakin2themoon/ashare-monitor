const $=id=>document.getElementById(id);
const pct=n=>(100*n).toFixed(2)+'%';
const colors=['#33754b','#335ca0','#93551c'];
const showPct=n=>n==null?'—':pct(n);
const showNumber=n=>n==null?'—':n.toFixed(2);
function appendRow(table,values){
 const tr=document.createElement('tr');
 for(const v of values){const td=document.createElement('td');td.textContent=v;tr.append(td);}
 $(table).append(tr);
}

function showSignal(data){
 const s=data.signal;
 $('msg').textContent='数据源 '+data.source+' · 数据截止 '+data.asOf+' · 信号 '+s.date+' · 执行 '+s.executionDate;
 const targets=new Map(s.targets),allocated=s.targets.reduce((a,[,v])=>a+v,0);
 $('budget').textContent='SPY '+(s.spyLong?'许可':'现金')+' · 篮子下行半波动 '+showPct(s.downside)+' · NAV 预算 '+pct(s.stockBudget)+' · 目标现金 '+pct(1-allocated)+' · 指标不完整 '+s.excluded.length+' 只';
 $('rows').replaceChildren();
 for(const r of s.top)appendRow('rows',[(r.ticker??'')+' / '+r.id,r.rank,r.score.toFixed(3),pct(r.dd),pct(r.raw),pct(targets.get(r.id)??0)]);
 const nav=data.history.at(-1).nav;
 $('account').textContent='净值 '+nav.toFixed(4)+' · 当前持股 '+data.holdings.length+' 只 · 实际现金占比 '+pct(data.cash/nav);
}

function showComparison({results,candidateError}){
 const history=results[0].data.history;
 if(!history.length)throw Error('至少需要一个 2004 年起的回放交易日');
 $('comparison-period').textContent=history[0].date+' 至 '+history.at(-1).date+' · '+history.length+' 个交易日';
 $('candidate-error').textContent=candidateError?'跳过近一月的候选回放失败 · '+candidateError:'';
 $('candidate-error').hidden=!candidateError;
 for(const id of ['comparison-rows','chart','strategy'])$(id).replaceChildren();
 const min=Math.min(1,...results.map(row=>Math.min(...row.values)));
 const max=Math.max(1,...results.map(row=>Math.max(...row.values)));
 for(const [i,row] of results.entries()){
  const {totalReturn,annualReturn,drawdown,sharpe}=row.stats;
  appendRow('comparison-rows',[row.label,showPct(totalReturn),showPct(annualReturn),showPct(drawdown),showNumber(sharpe),showPct(row.turnover),row.data?row.data.totalCost.toFixed(4):'—']);
  $('comparison-rows').lastElementChild.firstElementChild.style.color=colors[i];
  const line=document.createElementNS('http://www.w3.org/2000/svg','polyline');
  const points=[1,...row.values].map((v,j)=>[1000*j/row.values.length,145-140*(v-min)/(max-min||1)].join(','));
  for(const [key,value] of Object.entries({points:points.join(' '),stroke:colors[i],fill:'none','stroke-width':2,'vector-effect':'non-scaling-stroke'}))line.setAttribute(key,value);
  $('chart').append(line);
  if(row.data)$('strategy').add(new Option(row.label,String(i)));
 }
 $('strategy').onchange=()=>showSignal(results[Number($('strategy').value)].data);
 showSignal(results[0].data);
}

let attempt=0;
$('file').onchange=async e=>{
 const file=e.target.files[0];if(!file)return;
 const generation=++attempt;
 $('result').hidden=true;$('msg').textContent='正在核验数据并回放账户…';
 try{
  const worker=new Worker('/t1-worker.mjs',{type:'module'});
  const data=await new Promise((resolve,reject)=>{
   worker.onmessage=e=>{
    worker.terminate();
    if(e.data.error)reject(Error(e.data.error));
    else resolve(e.data.result);
   };
   worker.onerror=e=>{worker.terminate();reject(Error(e.message));};
   worker.postMessage(file);
  });
  if(generation!==attempt)return;
  showComparison(data);
  $('result').hidden=false;
 }catch(err){if(generation===attempt)$('msg').textContent='数据核验失败 · '+err.message;}
};
