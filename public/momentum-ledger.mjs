// Shared by the weekly report and the interactive browser backtest.
function check(ok, message) { if (!ok) throw Error(message); }

export function monthlyLedger(account,count){
 const months=[],signals=new Map(account.signals.map(s=>[s.executionDate,s]));
 let previous=1,previousBenchmark=1,peak=1,monthPeak=1,dd=0,product=1,current;
 for(const day of account.history){
  const month=day.date.slice(0,7);
  if(current?.month!==month){
   const signal=signals.get(day.date);
   check(signal&&day.weights,'Missing monthly execution record '+day.date);
   current={month,signal:signal.signalDate,execution:day.date,startNav:previous,factor:signal.factor,
    picks:signal.picks.map(p=>p.ticker),targetWeight:1/count,allocation:signal.allocation,opening:day.weights};
   months.push(current);monthPeak=previous;dd=0;
   current.startBenchmark=previousBenchmark;
  }
  monthPeak=Math.max(monthPeak,day.nav);peak=Math.max(peak,day.nav);
  dd=Math.max(dd,1-day.nav/monthPeak);
  Object.assign(current,{end:day.date,nav:day.nav,ret:day.nav/current.startNav-1,
   benchmark:day.qqq/current.startBenchmark-1,drawdown:dd,underwater:1-day.nav/peak});
  current.closing=day.weights;
  previous=day.nav;previousBenchmark=day.qqq;
 }
 for(const row of months){
  product*=1+row.ret;
  check(Math.abs(product-row.nav)<1e-9*Math.max(1,row.nav),'Monthly return reconciliation');
  for(const weights of [row.opening,row.closing]){
   check(weights && Math.abs(Object.values(weights).reduce((a,b)=>a+b,0)-1)<1e-8,'Weight reconciliation');
  }
 }
 return months;
}
export function compound(rows,key) {
 return rows.reduce((value,row)=>value*(1+row[key]),1)-1;
}
