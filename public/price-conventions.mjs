// One valuation rule for every held position, shared by the replay and the stock ledger.
// Each answer depends only on closes up to the queried day.
export const GRACE_SESSIONS=10;
const RECENT=21, COLLAPSE=.5;
const valid=price=>Number.isFinite(price)&&price>0;

// price      a close exists on that day
// suspended  no close yet, within the grace window, carried at the last close
// settled    no close for more than the grace window, last close becomes cash
// writeoff   as settled, but the price had already halved within a month
export function quoteAt(series,index){
 if(valid(series[index]))return {state:'price',mark:series[index]};
 let last=index-1;
 while(last>=0&&index-last<=GRACE_SESSIONS+1&&!valid(series[last]))last--;
 if(last<0||!valid(series[last]))return {state:'none',mark:null};
 const mark=series[last];
 if(index-last<=GRACE_SESSIONS)return {state:'suspended',mark};
 let high=mark;
 for(let i=Math.max(0,last-RECENT+1);i<last;i++)if(valid(series[i]))high=Math.max(high,series[i]);
 return mark<COLLAPSE*high?{state:'writeoff',mark:0}:{state:'settled',mark};
}

export const eventNames={suspended:'停牌沿用末价',settled:'退市末价结算',writeoff:'缺价减记'};
