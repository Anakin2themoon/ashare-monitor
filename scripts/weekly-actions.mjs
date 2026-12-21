import assert from 'node:assert/strict';
import split from '../docs/factor-experiments/sndk-2026-11-split.json' with {type:'json'};

// Research panel corrections only. Evidence and checks are in V0011/source-check.md.
// Native index snapshots reuse Set objects across dates, so copy before changing.
export function reviewedMembers(day,members){
 if(day<'2026-07-07'||day>'2026-11-30')return members;
 const out=new Set(members);
 out.add('SPCX'); // No prices invented for the new listing.
 if(day>='2026-08-05')out.delete('EA');
 if(day>='2026-10-09'){out.delete('WBD');out.add('MRNA');}
 return out;
}

export function reviewedPrices(data){
 const {dates,prices}=data;
 const sndk=prices.get(split.ticker);
 if(sndk){
  const anchor=dates.indexOf(split.anchor.date);
  for(const [date,close] of Object.entries(split.postSplit)){
   const i=dates.indexOf(date);
   if(i<0||sndk[i]>0)continue;
   assert(anchor>=0&&Math.abs(sndk[anchor]-split.anchor.close/split.ratio)<.001,'SNDK adjusted price basis changed');
   sndk[i]=close;
  }
 }
 // Book the known merger consideration on the first non-trading session.
 // Check the last adjusted price against the unadjusted closing anchor.
 const cashExits=new Map();
 for(const [ticker,day,last,anchor,cash] of [
  ['EA','2026-08-05','2026-08-04',209.70,210],
  ['WBD','2026-10-06','2026-10-05',30.95,31.01666668],
 ]){
  const i=dates.indexOf(day),series=prices.get(ticker);
  if(i<0||!series||series[i]>0)continue;
  assert(dates[i-1]===last&&Math.abs(series[i-1]-anchor)<.001,'Check merger price basis for '+ticker);
  cashExits.set(i,new Map([[ticker,cash]]));
 }
 data.cashExits=cashExits;
 return data;
}
