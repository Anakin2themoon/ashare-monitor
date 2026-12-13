const half = .5;
const minimumCoverage = .8;

export function workflowObservation(data, signal, states) {
 const members = data.membership[signal];
 let valid = 0, above = 0;
 for (const ticker of members) {
  const window = data.prices.get(ticker)?.slice(Math.max(0,signal-49),signal+1);
  if (window?.length !== 50 || window.some(price => !(price > 0))) continue;
  valid++;
  if (window.at(-1) > window.reduce((sum,price) => sum+price,0)/50) above++;
 }
 return {members:members.size,valid,above,breadth:valid ? above/valid : null,
  weekly:states?.['MA45周 ±1%']??null,daily:states?.['MA225 ±1%']??null};
}

export function workflowSizing(observation, useTrend) {
 const {members,valid,breadth,weekly,daily} = observation;
 // An unavailable observation has no directional vote.
 const width = members && valid/members >= minimumCoverage ? breadth : half;
 const trend = ((weekly??half)+(daily??half))/2;
 return {...observation,budget:half*(useTrend ? (width+trend)/2 : width)};
}
