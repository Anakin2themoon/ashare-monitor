import {closedDay,livePrice,validateCloses} from '../public/momentum-prices.mjs';

import {monthlyLedger} from '../public/momentum-ledger.mjs';

export function mountMomentum(root, update) {
 const get = id => root.querySelector("#"+id);
 const percent = value => value == null ? '—' : (100 * value).toFixed(2) + '%';
 const decimal = (value, digits = 2) => value == null ? '—' : value.toFixed(digits);
 const names = {momentum:'12−1 动量',classic:'12 月动量',benchmark:'QQQ 买入持有'};
 let result;
 let worker;
 let busy = false;
 let benchmark = 'QQQ';
 const to=get('config').elements.to;
 let following=true, snapshot, loading=false, disposed=false, lastRun='',local=false;
 const beijing=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
 const controller=new AbortController();
 to.value=to.max=closedDay();
 to.oninput=()=>{following=false;};
 function paintPrices(){
  const now=Date.now(),expected=closedDay(now);
  to.max=expected;
  for(const symbol of ['QQQ','SPY']){
   const daily=snapshot?.daily,end=daily?.dates.at(-1);
   const prices=daily?.prices[symbol];
   const close=get('close-'+symbol),live=get('live-'+symbol);
   const row=snapshot?.benchmarks?.find(r=>r.symbol===symbol+'.US');
   const quote=livePrice(row,snapshot?.collectedAt,now);
   close.toggleAttribute('data-stale',end!==expected);
   close.textContent=prices?'美东 '+end+' 收盘　$'+prices.at(-1).toFixed(2)+'　'+
    (prices.at(-1)>=prices.at(-2)?'+':'')+percent(prices.at(-1)/prices.at(-2)-1)+(end===expected?'':' · 等待更新'):'美东 '+expected+' 收盘待核验';
   live.textContent=quote?quote.label+'　$'+quote.price.toFixed(2)+'　北京 '+beijing.format(quote.ts):'暂无 150 秒内成交';
  }
 }
 async function refresh(){
  if(loading||disposed)return;
  loading=true;
  try{
   const url='/api/longbridge/momentum';
   const response=await fetch(url,{cache:'no-store',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(12000)])});
   if(!response.ok)throw Error('HTTP '+response.status);
   const next=await response.json();
   if(next.daily)validateCloses(next.daily);
   if(!snapshot?.daily||next.daily?.dates.at(-1)>=snapshot.daily.dates.at(-1))snapshot=next;
  }catch(error){
   if(!disposed)console.warn('美股动量行情暂不可用',error.message);
  }finally{loading=false;}
  if(disposed)return;
  paintPrices();
  if(!busy&&(!lastRun||(!local&&following&&snapshot?.daily&&lastRun<snapshot.daily.dates.at(-1))))run();
 }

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
  const count = type => account.events.filter(event => event.type === type).length;
  const misses = account.events.filter(event => event.type === '未成交').length;
  const nav = account.history.at(-1).nav;
  get('coverage').textContent = '最近信号 '+latest.signalDate+' · 执行 '+latest.executionDate+
   ' · 可排名 '+latest.coverage+'/'+latest.members+' · 全期最低覆盖 '+percent(min);
  get('selection').textContent='最近信号排名 · '+(latest.picks.length
   ? latest.picks.map(({ticker})=>ticker).join('、') : '现金');
  get('exposure').textContent = (nav > 0 ? '期末现金 '+percent(account.cash/nav) : '组合净值归零')+
   ' · '+misses+' 笔未成交 · '+count('退市末价结算')+' 笔退市按末价结算 · '+count('停牌沿用末价')+' 次停牌沿用末价 · '+count('缺价减记')+' 笔缺价减记';
  const weights=nav>0?[...account.holdings,{ticker:'现金',weight:account.cash/nav}]:[];
  const max=Math.max(...weights.map(h=>h.weight),.00001);
  get('weight-bars').replaceChildren(...weights.map(({ticker,weight})=>{
   const row=document.createElement('div'),label=document.createElement('b'),rail=document.createElement('span'),bar=document.createElement('i');
   label.textContent=ticker;
   bar.style.width=100*weight/max+'%';
   if(ticker==='现金')bar.style.background='#b98643';
   rail.append(bar);row.append(label,rail,percent(weight));
   return row;
  }));
  table('holdings',account.holdings.length ? account.holdings.map(p => [p.ticker,percent(p.weight)]) : [['现金',nav > 0 ? '100.00%' : '—']]);
  table('trades',account.events.length ? account.events.slice(-15).reverse().map(
   event => [event.date,event.ticker,event.type,decimal(event.amount,5),decimal(event.fee,5)]) : [['—','—','无账本记录','—','—']]);
 }

 function render(data, config) {
  benchmark = data.universe==='SP500'?'SPY':'QQQ';
  names.benchmark=benchmark+' 买入持有';
  get('benchmark-label').textContent=benchmark;
  result = data.result;
  const mining=result.mining;
  get('mined-option').hidden=!mining;
  if (!mining&&get('portfolio').value==='walkForward') get('portfolio').value='momentum';
  get('mining-panel').hidden=!get('config').elements.mine.checked;
  get('mining-status').textContent=mining
   ? mining.account.history[0].date+' 起样本外 · 近 756 个交易日 · 对 '+benchmark+' 扣费后信息比率择优'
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
  const accounts={momentum:result.momentum,classic:result.classic};
  if(mining)accounts.walkForward=mining.account;
  try{
   const strategies=Object.fromEntries(Object.entries(accounts).map(([key,account])=>[key,{
    label:key==='walkForward'?'滚动选因子':names[key],
    months:monthlyLedger(account,config.count),
   }]));
   update({pool:data.universe,strategies,tape:data.tape,cost:config.costBps,local:data.local,warning:data.warning||(!data.local&&following&&data.asOf<closedDay()?'日线待更新':'')});
  }catch(error){
   update({pool:data.universe,error:'月度对账失败 · '+error.message});
  }
  get('results').hidden = false;
  lastRun=data.asOf;
  local=data.local;
  if(following)to.value=data.asOf;
  const delayed=!local&&data.asOf<closedDay();
  get('status').toggleAttribute('data-error',delayed||!!data.warning);
  get('status').textContent = (data.asOf>data.baseDate?'长桥日线 · ':'')+'回测至 '+days.at(-1).date+
   ' · '+data.source+' 截至 '+data.baseDate+(delayed?' · 日线待补至 '+closedDay():'')+
   (data.warning?' · '+data.warning:'')+(local?' · 离线数据':'');
 }

 function run(localFiles) {
  if (busy) return;
  const values = new FormData(get('config'));
  const config = {monthlyLedger:true,from:values.get('from'),to:following?closedDay():values.get('to'),count:Number(values.get('count')),
   costBps:Number(values.get('costBps')),trend:values.has('trend'),mine:values.has('mine'),universe:values.get('universe')};
  update({pool:config.universe});
  const status = get('status');
  delete status.dataset.error;
  status.textContent = '正在载入数据并计算回测…';
  get('results').hidden = true;
  busy = get('latest').disabled = get('run').disabled = get('local').disabled = true;
  const form=get('config');
  form.elements.universe.disabled=form.elements.mine.disabled=true;
  const complete = () => {
   busy = get('latest').disabled = get('run').disabled = get('local').disabled = false;
   form.elements.universe.disabled=form.elements.mine.disabled=false;
  };
  const fail = message => {
   update({pool:config.universe,error:message});
   status.dataset.error = '';
   status.textContent = '回测失败 · '+message;
  };
  try {
   worker ??= new Worker('/ndx-worker.mjs?v=stocks1',{type:'module'});
   worker.onmessage = ({data}) => {
    complete();
    if (data.error) fail(data.error);
    else render(data,config);
   };
   worker.onerror = event => {
    worker.terminate();
    worker = undefined;
    complete();
    fail(event.message);
   };
   worker.postMessage({config,localFiles,daily:snapshot?.daily});
  } catch (error) {
   complete();
   fail(error.message);
  }
 }

 get('config').onsubmit = event => {event.preventDefault();run();};
 get('latest').onclick=async()=>{
  following=true;to.value=to.max=closedDay();
  worker?.terminate();worker=undefined;
  local=false;lastRun='';
  await refresh();
 };
 get('config').elements.universe.onchange = event => {
  const sp=event.target.value==='SP500';
  get('local').accept=sp?'.gz':'.csv,text/csv';
  get('local').multiple=!sp;
  get('file-note').textContent=sp?'离线可导入 sp500-research.json.gz。':'离线导入请选择同一快照的四个 CSV。';
  get('snapshot').href=sp?'https://github.com/Johnbrick123/sp500-data/releases/tag/snapshot-2026-12':'https://github.com/James1424/nasdaq100-pit-momentum-grid-vs-qqq/tree/c5e025614018a639cdcb7fdd8c64c75242ef1189/data';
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
 const visible=()=>{if(!document.hidden){paintPrices();void refresh();}};
 const tick=setInterval(visible,60000);
 const expiry=setInterval(()=>{if(!document.hidden)paintPrices();},5000);
 document.addEventListener('visibilitychange',visible);
 void refresh();
 return () => {
  disposed=true;controller.abort();worker?.terminate();
  clearInterval(tick);clearInterval(expiry);
  document.removeEventListener('visibilitychange',visible);
 };
}
