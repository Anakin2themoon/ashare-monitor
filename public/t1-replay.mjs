import {basket} from './t1-model.mjs';
const requireData=(condition,msg)=>{if(!condition)throw Error(msg);};
const sum=a=>a.reduce((v,x)=>v+x,0);
export function summarize(values){
 let peak=1,drawdown=0,previous=1;
 const returns=values.map(value=>{
  peak=Math.max(peak,value);
  drawdown=Math.max(drawdown,1-value/peak);
  const change=previous===0?0:value/previous-1;
  previous=value;
  return change;
 });
 const n=returns.length,avg=sum(returns)/n;
 const vol=n>1?Math.sqrt(sum(returns.map(r=>(r-avg)**2))/(n-1)):0;
 return {
  totalReturn:n?previous-1:null,
  annualReturn:n>=252?previous**(252/n)-1:null,
  drawdown:n?drawdown:null,
  sharpe:n>=252&&vol>0?Math.sqrt(252)*avg/vol:null,
 };
}

export function replay(input,{skipRecentMonth=false}={}){
 const {days,calendar,asOf}=input;
 requireData(input.schema==='V36-PIT-T1/1'&&typeof input.source==='string'&&input.source.trim()&&Array.isArray(days)&&days.length>250&&Array.isArray(calendar),'需要 V36-PIT-T1/1 日度数据与交易日历');
 requireData(calendar.length>days.length&&calendar[0].startsWith('2003-01')&&days.at(-1).date===asOf,'请提供从 2003 年 1 月开始的完整日历，并包含截止日后的一个交易日');
 let cash=1,hold=new Map(),frozen=new Map(),pending=null,spyLong=input.initialSpyLong,above=0,qqq=1;
 requireData(typeof spyLong==='boolean','缺少初始 SPY 许可');
 let cached=null,stockBudget=0,extreme=false,spySum=0,totalCost=0,benchmark=1;
 const blocked=new Set(),history=[],navReturns=[],signals=[],executions=[];
 const sessions=calendar.slice(0,days.length+1);
 requireData(sessions.every((s,i)=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&(!i||s>sessions[i-1])),'交易日历顺序错误');
 for(let i=0;i<days.length;i++){
  const d=days[i],next=sessions[i+1],month=d.date.slice(0,7),monthEnd=month!==next.slice(0,7);
  requireData(d.date===sessions[i]&&d.spyClose>0&&Number.isFinite(d.spyClose)&&Number.isFinite(d.qqqReturn)&&d.qqqReturn> -1,'日历、SPY 或 QQQ 缺失 '+d.date);
  const live=d.date>='2004-01-02';
  const prior=cash+sum([...hold.values()]);qqq*=1+d.qqqReturn;
  for(const [id,value] of hold){
   const b=d.bars[id];requireData(b&&Number.isFinite(b.ret)&&b.ret>=-1,'缺少持仓估值或退市结算 '+id+' '+d.date);
   hold.set(id,value*(1+b.ret));
   if(b.redeemed){cash+=hold.get(id);hold.delete(id);frozen.delete(id);blocked.add(id);}
  }
  if(live&&pending){
   const before=cash+sum([...hold.values()]);
   const target=pending.weights?new Map(pending.weights.filter(([id])=>!blocked.has(id))):new Map([...hold].filter(([id])=>!pending.sell.has(id)).map(([id,v])=>[id,v/before]));
   const ids=new Set([...target.keys(),...hold.keys()]);
   // Partial exits leave every other position untouched.
   const value=(id,nav)=>pending.weights?(target.get(id)??0)*nav:pending.sell.has(id)?0:hold.get(id)??0;
   const turnover=nav=>sum([...ids].map(id=>Math.abs(value(id,nav)-(hold.get(id)??0))));
   let after=before;for(let k=0;k<12;k++)after=before-.001*turnover(after);
   const traded=turnover(after),cost=.001*traded;
   const newHold=new Map();
   for(const id of ids){
    const v=value(id,after);
    if(Math.abs(v-(hold.get(id)??0))>1e-12)requireData(d.bars[id]?.close>0&&!d.bars[id].redeemed,'交易日缺少执行收盘价 '+id+' '+d.date);
    if(v>0){
     requireData(d.bars[id]?.close>0&&!d.bars[id].redeemed,'执行日缺少可交易收盘价 '+id+' '+d.date);
     newHold.set(id,v);
     if(!hold.has(id))frozen.set(id,{beta:cached.survivors.find(r=>r.id===id).beta,entry:qqq});
    }else frozen.delete(id);
   }
   hold=newHold;cash=before-cost-sum([...hold.values()]);totalCost+=cost;
   requireData(cash>=-1e-9,'执行预算超过净值');
   executions.push({date:d.date,reason:pending.reason,cost,turnover:before>0?traded/before:0});pending=null;
  }
  const nav=cash+sum([...hold.values()]);
  requireData(nav>0,'账户净值无效');
  if(live){
   benchmark*=1+d.qqqReturn;
   navReturns.push({month,r:Math.log(nav/prior)});
   history.push({date:d.date,nav,benchmark});
  }
  else if(Number.isFinite(d.navLogReturn))navReturns.push({month,r:d.navLogReturn});
  spySum+=d.spyClose;if(i>=200)spySum-=days[i-200].spyClose;
  if(i<199)continue;
  const upper=d.spyClose>1.01*spySum/200,lower=d.spyClose<.99*spySum/200;
  above=upper?above+1:0;
  const weights=()=>cached.survivors.map(r=>[r.id,r.weight*stockBudget]);
  if(monthEnd){
   if(upper)spyLong=true;else if(lower)spyLong=false;
   if(d.date<'2003-12-01')continue;
   requireData(Array.isArray(d.members)&&d.members.length>0&&new Set(d.members).size===d.members.length&&d.members.every(id=>typeof id==='string'&&id&&d.bars[id]?.issuer),'月末 PIT 成分或发行人映射缺失 '+d.date);
   cached=basket(days.slice(Math.max(0,i-400),i+1),{skipRecentMonth});blocked.clear();
   const months=[...new Set(days.slice(Math.max(0,i-90),i+1).map(v=>v.date.slice(0,7)))].slice(-2);
   const recent=navReturns.filter(x=>months.includes(x.month)).map(x=>x.r);
   requireData(recent.length===days.slice(Math.max(0,i-90),i+1).filter(v=>months.includes(v.date.slice(0,7))).length,'缺少两个完整月的账户 NAV 收益 '+d.date);
   const avg=sum(recent)/recent.length,vol=Math.sqrt(252*sum(recent.map(x=>(x-avg)**2))/(recent.length-1));
   stockBudget=vol?Math.min(1,.30/vol):1;extreme=cached.downside===null||cached.downside>=.25;
   pending={weights:spyLong&&!extreme?weights():[],reason:'月末调仓'};
   signals.push({...cached,vol,stockBudget,spyLong,extreme,executionDate:next,targets:pending.weights});
  }else if(live&&cached){
   if(!spyLong&&!extreme&&!hold.size&&above>=3){spyLong=true;pending={weights:weights(),reason:'SPY 三日重入'};}
   else{
    const sell=new Set();
    for(const [id,{beta,entry}] of frozen)if(beta>=2&&beta*Math.max(0,1-qqq/entry)>=.10){sell.add(id);blocked.add(id);}
    if(sell.size)pending={sell,reason:'高 Beta 退出'};
   }
  }
 }
 return {source:input.source,asOf,signal:signals.at(-1),history,executions,totalCost,holdings:[...hold],cash,pending:pending?.reason};
}
