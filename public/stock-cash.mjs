export const allocationLabel='12−1 动量 · 动态股现';

export function stockCash(data,signal,picks,count,equalWeights=false){
 const members=data.membership[signal];
 let valid=0,above=0;
 for(const ticker of members){
  const window=data.prices.get(ticker)?.slice(signal-199,signal+1);
  if(window?.length!==200||window.some(p=>!(p>0)))continue;
  valid++;
  if(window.at(-1)>window.reduce((a,b)=>a+b,0)/200)above++;
 }
 const coverage=valid/members.size;
 const budget=coverage>=.8?above/valid:0;
 const scores=[];
 for(const {ticker} of picks){
  const window=data.prices.get(ticker)?.slice(signal-63,signal+1);
  if(window?.length!==64||window.some(p=>!(p>0)))continue;
  const returns=Array.from(window.slice(1),(p,i)=>Math.log(p/window[i]));
  const mean=returns.reduce((a,b)=>a+b,0)/63;
  const volatility=Math.sqrt(returns.reduce((total,r)=>total+(r-mean)**2,0)/62);
  if(volatility>1e-10)scores.push([ticker,equalWeights?1:1/volatility]);
 }
 const total=scores.reduce((a,[,v])=>a+v,0);
 const weights=Object.fromEntries(scores.map(([ticker,v])=>[ticker,Math.min(.15,budget*scores.length/count*v/total)]));
 weights.CASH=Math.max(0,1-Object.values(weights).reduce((a,b)=>a+b,0));
 return {weights,valid,above,members:members.size,budget};
}
