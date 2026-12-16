import {contribution} from './factor-charts.mjs';
const el=id=>document.getElementById(id);
const strategy=el('spy-strategy'),month=el('spy-month');
const pp=n=>(100*n).toFixed(2)+' pp';
const pct=n=>(100*n).toFixed(2)+'%';
function table(id,columns,rows){
 const result=document.createElement('table');
 const header=result.createTHead().insertRow();
 for(const label of columns){
  const cell=document.createElement('th');cell.scope='col';cell.textContent=label;header.append(cell);
 }
 const body=result.createTBody();
 for(const values of rows){
  const row=body.insertRow();
  for(const value of values)row.insertCell().textContent=value;
 }
 el(id).replaceChildren(result);
}
try{
 const response=await fetch('/factor-lab/spy-attribution.json',{cache:'no-cache'});
 if(!response.ok)throw Error('HTTP '+response.status);
 const records=await response.json();
 for(const [key,value] of Object.entries(records))strategy.add(new Option(value.label,key));
 function draw(){
  const row=records[strategy.value].months.find(m=>m.month===month.value);
  el('spy-summary').textContent=row.month+' · 策略 '+pct(row.ret)+' ｜ SPY '+pct(row.benchmark)+' ｜ 差额 '+pp(row.ret-row.benchmark);
  table('spy-components',['个股相对表现','现金仓位','交易成本','缺价减记','缺价末价代理收益','仅补 SNDK 行情后的收益'],
   [[pp(row.stocks),pp(row.cash),pp(row.fees),pp(row.missing),pct(row.proxyRet),pct(row.splitRet)]]);
  contribution('contributions',row.tickers.slice().sort((a,b)=>b[1]-a[1]));
  table('spy-stocks',['持仓股票','相对 SPY 的收益贡献'],row.tickers.map(([ticker,pnl])=>[ticker,pp(pnl)]));
  el('spy-events').textContent=row.events.length?'缺价事件 · '+row.events.map(e=>e.date+' '+e.ticker+' '+pp(e.impact)).join(' / '):'当月无持仓缺价减记';
 }
 function selectMonths(){
  const old=month.value;
  const rows=records[strategy.value].months.toReversed();
  month.replaceChildren(...rows.map(row=>new Option(row.month,row.month)));
  if(rows.some(row=>row.month===old))month.value=old;
  draw();
 }
 strategy.onchange=selectMonths;month.onchange=draw;selectMonths();
}catch(error){el('spy-summary').textContent='归因读取失败 · '+error.message;}
