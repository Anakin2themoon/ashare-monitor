// NYSE published full-day closures. Refuse to project beyond this calendar.
const closed = new Set((
 '2026-01-01 2026-01-19 2026-02-16 2026-04-03 2026-05-25 2026-06-19 2026-07-03 2026-09-07 2026-11-26 2026-12-25 '+
 '2027-01-01 2027-01-18 2027-02-15 2027-03-26 2027-05-31 2027-06-18 2027-07-05 2027-09-06 2027-11-25 2027-12-24 '+
 '2028-01-17 2028-02-21 2028-04-14 2028-05-29 2028-06-19 2028-07-04 2028-09-04 2028-11-23 2028-12-25').split(' '));
export function monthlyWindows() {
 const windows=[];
 let previous;
 for(let day=new Date('2026-01-01T00:00:00Z');day.getUTCFullYear()<=2028;day.setUTCDate(day.getUTCDate()+1)){
  const date=day.toISOString().slice(0,10);
  if([0,6].includes(day.getUTCDay())||closed.has(date))continue;
  if(previous&&previous.slice(0,7)!==date.slice(0,7))windows.push({signal:previous,execution:date});
  previous=date;
 }
 return windows;
}
