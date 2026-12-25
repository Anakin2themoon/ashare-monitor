// Research panel corrections, shared by the browser workspace and the weekly job.
// Evidence and checks are in factor-lab/V0011/source-check.md.
import {applyChange,changesFor} from './index-changes.mjs';

// The split closes repeat docs/factor-experiments/sndk-2026-11-split.json (compared in tests),
// because browser workers cannot all import JSON modules.
export const split={ticker:'SNDK',ratio:8,anchor:{date:'2026-11-19',close:755.16},postSplit:{'2026-11-20':79.24,'2026-11-23':87.71,'2026-11-24':77.95,'2026-11-25':73.61,'2026-11-27':85.36,'2026-11-30':89.83}};
// Nasdaq-100 announcements are checked up to this session.
export const reviewedThrough='2026-12-24';

// Share classes of one issuer compete for a single holding.
export const issuers={GOOG:'Alphabet',GOOGL:'Alphabet',FOX:'Fox',FOXA:'Fox','FOX-201903':'21CF','FOXA-201903':'21CF',
 NWS:'News Corp',NWSA:'News Corp','BRK-A':'Berkshire','BRK-B':'Berkshire',UA:'Under Armour',UAA:'Under Armour',
 WBD:'Discovery',DISCA:'Discovery',DISCK:'Discovery',LBTYA:'Liberty Global',LBTYK:'Liberty Global',
 LILA:'Liberty Latin America',LILAK:'Liberty Latin America',BATRA:'Liberty Braves',BATRK:'Liberty Braves'};

function check(ok,message){if(!ok)throw Error(message);}

// No prices are invented for new listings such as SPCX.
export function reviewedMembers(day,members){
 return changesFor('NDX100').filter(change=>change.effective<=day).reduce(applyChange,members);
}

export function reviewedPrices(data){
 const {dates,prices}=data;
 const sndk=prices.get(split.ticker);
 if(sndk){
  const anchor=dates.indexOf(split.anchor.date);
  for(const [date,close] of Object.entries(split.postSplit)){
   const i=dates.indexOf(date);
   if(i<0||sndk[i]>0)continue;
   check(anchor>=0&&Math.abs(sndk[anchor]-split.anchor.close/split.ratio)<.001,'SNDK adjusted price basis changed');
   sndk[i]=close;
  }
 }
 // Book the known merger consideration on the first non-trading session.
 // Check the last adjusted price against the unadjusted closing anchor.
 const cashExits=new Map(data.cashExits??[]);
 for(const [ticker,day,last,anchor,cash] of [
  ['EA','2026-08-05','2026-08-04',209.70,210],
  ['WBD','2026-10-06','2026-10-05',30.95,31.01666668],
 ]){
  const i=dates.indexOf(day),series=prices.get(ticker);
  if(i<0||!series||series[i]>0)continue;
  check(dates[i-1]===last&&Math.abs(series[i-1]-anchor)<.001,'Check merger price basis for '+ticker);
  cashExits.set(i,new Map([...(cashExits.get(i)??[]),[ticker,cash]]));
 }
 data.cashExits=cashExits;
 return data;
}
