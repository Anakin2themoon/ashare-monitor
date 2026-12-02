const $=id=>document.getElementById(id);
const pct=n=>(100*n).toFixed(2)+'%';
let attempt=0;
$('file').onchange=async e=>{
 const file=e.target.files[0];if(!file)return;
 const generation=++attempt;
 $('result').hidden=true;$('msg').textContent='正在核验数据并回放账户…';
 try{
  const worker=new Worker('/t1-worker.mjs',{type:'module'});
  const data=await new Promise((resolve,reject)=>{
   worker.onmessage=e=>{worker.terminate();e.data.error?reject(Error(e.data.error)):resolve(e.data.result);};
   worker.onerror=e=>{worker.terminate();reject(Error(e.message));};
   worker.postMessage(file);
  });
  if(generation!==attempt)return;
  const s=data.signal;
  $('msg').textContent='数据源 '+data.source+' · 数据截止 '+data.asOf+' · 信号 '+s.date+' · 执行 '+s.executionDate;
  const targets=new Map(s.targets),allocated=s.targets.reduce((a,[,v])=>a+v,0);
  $('budget').textContent='SPY '+(s.spyLong?'许可':'现金')+' · 篮子下行半波动 '+(s.downside===null?'缺失':pct(s.downside))+' · NAV 预算 '+pct(s.stockBudget)+' · 目标现金 '+pct(1-allocated)+' · 指标不完整 '+s.excluded.length+' 只';
  $('rows').replaceChildren();
  for(const r of s.top){const tr=document.createElement('tr');for(const v of [(r.ticker??'')+' / '+r.id,r.rank,r.score.toFixed(3),pct(r.dd),pct(r.raw),pct(targets.get(r.id)??0)]){const td=document.createElement('td');td.textContent=v;tr.append(td);}$('rows').append(tr);}
  const values=data.history.map(x=>x.nav),min=Math.min(...values),max=Math.max(...values);
  $('chart').firstElementChild.setAttribute('points',values.map((v,i)=>[1000*i/Math.max(1,values.length-1),145-140*(v-min)/(max-min||1)].join(',')).join(' '));
  $('account').textContent='净值 '+values.at(-1).toFixed(4)+' · 累计交易成本（初始净值为 1） '+data.totalCost.toFixed(4)+' · 当前持股 '+data.holdings.length+' 只 · 实际现金占比 '+pct(data.cash/values.at(-1));
  $('result').hidden=false;
 }catch(err){if(generation===attempt)$('msg').textContent='数据核验失败 · '+err.message;}
};
