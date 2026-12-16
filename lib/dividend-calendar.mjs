// Ex dates use the US calendar. Observation time is when we actually obtained a record.
export const watch=['AVGO','SMH','XLE','EWY','EWT','EWZ','ARTY','COST','BX','SKHY','MRVL','ORCL','DELL','AMAT','TSM'];
export const DAY=86400000;
export function isoDate(s){
 return typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
}
export function validCalendar(data,now){
 return !!data&&typeof data==='object'&&!Array.isArray(data)&&Object.entries(data).every(([k,r])=>
  watch.includes(k)&&Number.isSafeInteger(r?.at)&&r.at>0&&r.at<=now&&Array.isArray(r.events)&&r.events.length<=30&&
  r.events.every(e=>Array.isArray(e)&&e.length===3&&isoDate(e[0])&&Number.isFinite(e[1])&&e[1]>=0&&e[1]<10000&&typeof e[2]==='boolean'));
}
const eastern=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',hourCycle:'h23',hour:'2-digit'});
export function settlement(ex){
 if(!isoDate(ex))return NaN;
 // At 00:00 UTC on the ex date New York is still on the previous calendar day.
 const t=Date.parse(ex);
 return t+(20-Number(eastern.format(t)))*3600000;
}
