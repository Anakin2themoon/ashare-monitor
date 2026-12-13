export function mountMomentum(root) {
 const get = id => root.querySelector("#"+id);
 const percent = value => value == null ? '—' : (100 * value).toFixed(2) + '%';
 const decimal = (value, digits = 2) => value == null ? '—' : value.toFixed(digits);
 const names = {momentum:'12−1 动量',classic:'12 月动量',benchmark:'QQQ 买入持有'};
 let result;
 let worker;
 let busy = false;
 let benchmark = 'QQQ';

 function table(id, rows) {
  const elements = rows.map(row => {
   const tr = document.createElement('tr');
   for (const value of row) {
    const cell = tr.insertCell();
    cell.textContent = value;
   }
   return tr;
  });
  get(id).replaceChildren(...elements);
 }

 function chart(data, classic) {
  const plot = get('chart');
  const series = [data.map(d => d.nav), classic.map(d => d.nav), data.map(d => d.qqq)];
  const colors = ['#066951','#295a9c','#975717'];
  const width = 900, height = 270, left = 50;
  const floor = Math.min(1, ...series.map(s => Math.min(...s)));
  const ceiling = Math.max(1, ...series.map(s => Math.max(...s)));
  const x = i => left + i * (width-left-8)/(data.length-1);
  const y = v => height-15 - (height-30)*(v-floor)/(ceiling-floor || 1);
  const svg = (tag, attributes) => {
   const el = document.createElementNS('http://www.w3.org/2000/svg',tag);
   for (const [key,value] of Object.entries(attributes)) el.setAttribute(key,value);
   plot.append(el);
   return el;
  };
  plot.replaceChildren();
  plot.setAttribute('viewBox','0 0 '+width+' '+height);
  for (let i=0; i<=4; i++) {
   const value = floor + (ceiling-floor)*i/4;
   const ordinate = y(value);
   svg('line',{x1:left,x2:width-8,y1:ordinate,y2:ordinate,stroke:'#d6e0e5'});
   svg('text',{x:0,y:ordinate+4,fill:'#526573','font-size':14}).textContent = value.toFixed(2);
  }
  series.forEach((values,i) => svg('polyline',{
   points:values.map((v,j) => x(j)+','+y(v)).join(' '),
   fill:'none',stroke:colors[i],'stroke-width':2,'vector-effect':'non-scaling-stroke',
  }));
  const marker = svg('line',{y1:15,y2:height-15,stroke:'#132331','stroke-dasharray':'4 4'});
  const day = get('day');
  day.max = String(data.length-1);
  day.value = day.max;
  day.oninput = () => {
   const index = Number(day.value);
   marker.setAttribute('x1',x(index));
   marker.setAttribute('x2',x(index));
   get('point').textContent = data[index].date+'　12−1 '+decimal(series[0][index],3)+
    '　12 月 '+decimal(series[1][index],3)+'　'+benchmark+' '+decimal(series[2][index],3);
   day.setAttribute('aria-valuetext',get('point').textContent);
  };
  day.oninput();
 }

 function showAccount() {
  const key=get('portfolio').value;
  const account = key==='walkForward'?result.mining.account:result[key];
  const latest = account.signals.at(-1);
  const min = Math.min(...account.signals.map(s => s.coverage/s.members));
  const writeOffs = account.events.filter(event => event.type === '缺价减记');
  const misses = account.events.filter(event => event.type === '未成交').length;
  const nav = account.history.at(-1).nav;
  get('coverage').textContent = '最近信号 '+latest.signalDate+' · 执行 '+latest.executionDate+
   ' · 可排名 '+latest.coverage+'/'+latest.members+' · 全期最低覆盖 '+percent(min);
  get('selection').textContent='最近信号排名 · '+(latest.picks.length
   ? latest.picks.map(({ticker})=>ticker).join('、') : '现金');
  get('exposure').textContent = (nav > 0 ? '期末现金 '+percent(account.cash/nav) : '组合净值归零')+
   ' · '+misses+' 笔未成交 · '+writeOffs.length+' 笔缺价减记';
  table('holdings',account.holdings.length ? account.holdings.map(p => [p.ticker,percent(p.weight)]) : [['现金',nav > 0 ? '100.00%' : '—']]);
  table('trades',account.events.length ? account.events.slice(-15).reverse().map(
   event => [event.date,event.ticker,event.type,decimal(event.amount,5),decimal(event.fee,5)]) : [['—','—','无账本记录','—','—']]);
 }

 function render(data) {
  benchmark = data.universe==='SP500'?'SPY':'QQQ';
  names.benchmark=benchmark+' 买入持有';
  get('benchmark-label').textContent=benchmark;
  result = data.result;
  const mining=result.mining;
  get('mined-option').hidden=!mining;
  if (!mining&&get('portfolio').value==='walkForward') get('portfolio').value='momentum';
  get('mining-panel').hidden=!get('config').elements.mine.checked;
  get('mining-status').textContent=mining
   ? mining.account.history[0].date+' 起样本外。每月仅用截至信号日的最近 756 个交易日，按扣费后相对 '+benchmark+' 的信息比率选择因子。'
   : '当前区间尚不足以完成 756 个交易日训练和后续样本外回测。';
  table('mining-performance',mining?[
   ['滚动选因子',mining.account.stats],['固定 12−1',mining.comparisons.momentum],
   ['固定 12 月',mining.comparisons.classic],[benchmark,mining.benchmark],
  ].map(([label,stats])=>[label,percent(stats.annualReturn),percent(stats.drawdown),decimal(stats.sharpe)]):[]);
  table('mining-audit',mining?mining.audit.slice().reverse().map(row=>[
   row.date,row.execution,row.trainingFrom,data.factors[row.factor].label,
   row.ranks.map(rank=>data.factors[rank.factor].label+' '+decimal(rank.score)).join(' / '),
  ]):[]);
  const days = result.momentum.history;
  get('period').textContent = days[0].date+' 至 '+days.at(-1).date+' · '+days.length+' 个交易日';
  table('performance',Object.entries(names).map(([key,label]) => {
   const strategy = result[key], stats = strategy.stats ?? strategy;
   return [label,percent(stats.totalReturn),percent(stats.annualReturn),percent(stats.drawdown),
    decimal(stats.sharpe),percent(strategy.turnover),decimal(strategy.totalCost,4)];
  }));
  chart(days,result.classic.history);
  showAccount();
  get('results').hidden = false;
  get('status').textContent = data.source+' · 行情截止 '+data.asOf;
 }

 function run(localFiles) {
  if (busy) return;
  const values = new FormData(get('config'));
  const config = {from:values.get('from'),to:values.get('to'),count:Number(values.get('count')),
   costBps:Number(values.get('costBps')),trend:values.has('trend'),mine:values.has('mine'),universe:values.get('universe')};
  const status = get('status');
  delete status.dataset.error;
  status.textContent = '正在载入数据并计算回测…';
  get('results').hidden = true;
  busy = get('run').disabled = get('local').disabled = true;
  const form=get('config');
  form.elements.universe.disabled=form.elements.mine.disabled=true;
  const complete = () => {
   busy = get('run').disabled = get('local').disabled = false;
   form.elements.universe.disabled=form.elements.mine.disabled=false;
  };
  const fail = message => {
   status.dataset.error = '';
   status.textContent = '回测失败 · '+message;
  };
  try {
   worker ??= new Worker('/ndx-worker.mjs',{type:'module'});
   worker.onmessage = ({data}) => {
    complete();
    if (data.error) fail(data.error);
    else render(data);
   };
   worker.onerror = event => {
    worker.terminate();
    worker = undefined;
    complete();
    fail(event.message);
   };
   worker.postMessage({config,localFiles});
  } catch (error) {
   complete();
   fail(error.message);
  }
 }

 get('config').onsubmit = event => {event.preventDefault();run();};
 get('config').elements.universe.onchange = event => {
  const sp=event.target.value==='SP500';
  get('local').accept=sp?'.gz':'.csv,text/csv';
  get('local').multiple=!sp;
  get('file-note').textContent=sp?'离线可导入 sp500-research.json.gz。':'离线导入请选择同一快照的四个 CSV。';
  get('snapshot').href=sp?'https://github.com/Johnbrick123/sp500-data/releases/tag/snapshot-2026-12':'https://github.com/James1424/nasdaq100-pit-momentum-grid-vs-qqq/tree/882297b9528f2b72297a0312fb633ceae807ee38/data';
  run();
 };
 get('local').onchange = event => {
  const selected = [...event.target.files];
  if (selected.length && get('config').reportValidity()) run(selected);
  event.target.value = '';
 };
 get('portfolio').onchange = showAccount;
 get('export').onclick = () => {
  const rows = ['strategy,date,ticker,event,amount,fee'];
  const accounts={momentum:result.momentum,classic:result.classic};
  if(result.mining) accounts.walkForward=result.mining.account;
  for (const [key,account] of Object.entries(accounts)) {
   for (const {date,ticker,type,amount,fee} of account.events) rows.push([key,date,ticker,type,amount,fee].join(','));
  }
  const url = URL.createObjectURL(new Blob(['\uFEFF',rows.join('\r\n')],{type:'text/csv;charset=utf-8'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'nasdaq100-momentum-ledger.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url),1000);
 };
 run();
 return () => worker?.terminate();
}
