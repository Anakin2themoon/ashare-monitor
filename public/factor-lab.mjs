const byId = id => document.getElementById(id);
const pct = n => Number.isFinite(n) ? (100*n).toFixed(2)+'%' : '—';
const decimal = n => Number.isFinite(n) ? n.toFixed(3) : '—';
function element(tag, value) {
 const node = document.createElement(tag);
 if (value != null) node.textContent = value;
 return node;
}
function section(title, ...children) {
 const node = element('section');
 node.append(element('h2', title), ...children);
 return node;
}
function table(columns, rows) {
 const result = element('table'), wrap = element('div');
 wrap.className = 'scroll';
 for (const [i, values] of [columns,...rows].entries()) {
  const tr = result.insertRow();
  tr.append(...values.map(value => element(i ? 'td' : 'th', value)));
 }
 wrap.append(result);
 return wrap;
}
async function read(url) {
 const response = await fetch(url,{cache:'no-cache'});
 if (!response.ok) throw Error('HTTP '+response.status);
 return response.json();
}
let request = 0;
async function showStone() {
 try {
  const response=await fetch('/factor-lab/stone-results.md',{cache:'no-cache'});
  if(!response.ok)throw Error('HTTP '+response.status);
  const pool=byId('pool').value.toUpperCase();
  const part=(await response.text()).split('## '+pool+' / ')[1].split('\n## ')[0];
  const lines=part.split('\n'), first=lines.findIndex(line=>line.startsWith('|'));
  const rows=[];
  for(const line of lines.slice(first)){if(!line.startsWith('|'))break;
   if(!line.startsWith('|---'))rows.push(line.slice(1,-1).split('|').map(s=>s.trim()));}
  byId('stone-summary').textContent=lines.find(line=>line.startsWith('回放'));
  byId('stone-table').replaceChildren(table(rows[0],rows.slice(1)));
 }catch{byId('stone-summary').textContent='专题数据暂不可用';}
}
byId('pool').addEventListener('change',showStone);
void showStone();
async function render() {
 const seq = ++request, version = byId('version').value, pool = byId('pool').value;
 const dir = '/factor-lab/'+encodeURIComponent(version)+'/';
 byId('report').hidden = true;
 byId('content').replaceChildren();
 try {
  const snap = await read(dir+'snapshot.json');
  if (seq !== request) return;
  byId('report').href = dir+'report.md';
  byId('report').hidden = false;
  if(snap.comparison){
   const {from,to,rows,status,note}=snap.comparison[pool];
   byId('dates').textContent=from+' 至 '+to+' · 月度调仓';
   byId('content').replaceChildren(section(status,element('p',note)),
    section('仓位实验',table(['组合','2010 起净年化','日频最大回撤','2020 起净年化','日频最大回撤','2020 起年化 · 30 bp'],rows.map(row=>[
     row.label,pct(row.full.annualReturn),pct(row.full.drawdown),pct(row.recent.annualReturn),pct(row.recent.drawdown),pct(row.cost30)
    ]))));
   return;
  }
  const data = snap.pools[pool], {baseline,cost30,lastMarkProxy} = data.cases;
  const key = snap.candidate, chosen = baseline[key];
  byId('dates').textContent = chosen.first+' 至 '+chosen.last+' · 月度调仓 · '+(snap.week?'每周一 05:00 北京时间研究':'历史研究版本');
  const decision = section(snap.labels[key]+' · '+snap.status[pool],element('p',snap.notes[pool]));
  decision.id = 'decision';
  if(snap.tracking?.[pool]){
   decision.append(element('h3','每周因子跟踪'),
    table(['研究因子','首次登记','历史筛选','分期胜出','30 bp 年化超额','标签覆盖','完整前向月'],
     Object.entries(snap.tracking[pool]).map(([factor,row])=>[snap.labels[factor],snap.registry[factor].registered,
      row.state,row.wins+'/3',pct(row.margin),pct(row.coverage),row.forward.length])),
    element('p','前向月份从登记后的首个完整月开始统计，待下一次执行收盘确认。历史筛选结果不改变当前月度目标。'));
  }
  const rows = ['benchmark',...Object.keys(baseline).filter(k=>k!=='benchmark')].map(k=>{
   const m = baseline[k];
   return [snap.labels[k] ?? (pool==='sp500'?'SPY':'QQQ'),pct(m.annualReturn),pct(cost30[k].annualReturn),pct(m.drawdown),pct(m.monthEndDrawdown),pct(lastMarkProxy[k].annualReturn),m.missingEvents??'—'];
  });
  const training = [data.research,data.after2010].map(group=>group.find(r=>r.factor===key));
  const optimization=data.optimization?[
   section('组合结构实验',table(['配置','10 bp 净年化','30 bp 净年化','日频最大回撤','月末最大回撤','缺价末价代理年化','年换手'],
    Object.values(data.optimization).map(v=>[v.label,pct(v.baseline.annualReturn),pct(v.cost30.annualReturn),
     pct(v.baseline.drawdown),pct(v.baseline.monthEndDrawdown),pct(v.proxy.annualReturn),decimal(v.baseline.annualTurnover)])))
  ]:[];
  byId('content').replaceChildren(decision,section('组合与基准',table(['组合','净年化 · 10 bp','净年化 · 30 bp','日频最大回撤','月末最大回撤','末价代理年化','缺价次数'],rows)),
   section('候选因子证据',element('p','早期样本 '+data.trainingFrom+' 至 '+data.trainingThrough),table(['样本','有效月','Rank IC','前后五分位月收益差','标签覆盖'],training.map((r,i)=>[i?'2010 年起':'2010 年前',r.months,decimal(r.ic),pct(r.spread),pct(r.coverage)]))),
   section('候选分期表现',table(['区间','净年化','日频最大回撤','夏普'],Object.entries(chosen.periods).map(([period,m])=>[period,pct(m.annualReturn),pct(m.drawdown),decimal(m.sharpe)]))),...optimization);
 } catch(error) { if(seq===request) byId('dates').textContent='研究快照加载失败 · '+error.message; }
}
try {
 const versions = await read('/factor-lab/index.json');
 for(const v of versions) byId('version').add(new Option(v.version+' · '+v.date,v.version));
 byId('version').onchange = byId('pool').onchange = render;
 await render();
} catch(error) { byId('dates').textContent='版本目录加载失败 · '+error.message; }
