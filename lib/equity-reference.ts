import type { Security, Settings, Snapshot } from './market-types';
import {hkdConversion} from './hk-reference.ts';
import {usdReferenceRate} from './usdt-usd-reference.ts';

export function referenceInUsdt(snapshot:Snapshot,asset:Security,settings:Settings,now=Date.now()):number|null {
 const q=snapshot.aquotes[asset.id];if(!q||!Number.isFinite(q.price)||q.price<=0)return null;
 if(asset.currency==='HKD'&&q.currency!=='HKD')return null;
 if((q.currency??asset.currency)==='HKD'){const fx=hkdConversion(snapshot.hkdFx,now);return fx?q.price*fx.usdtPerHkd:null;}
 const divisor=(q.currency??asset.currency)==='USD'?usdReferenceRate(snapshot,settings,now):settings.fx;
 return divisor!==null&&Number.isFinite(divisor)&&divisor>0?q.price/divisor:null;
}
// Quote wall times from the US source are Eastern Time. Resolve DST with IANA rules,
// never with the execution host timezone or a fixed Beijing offset.
export function easternTimestamp(wall:string):number|null {
 const m=wall.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/);if(!m)return null;
 const fields=m.slice(1).map(Number),target=Date.UTC(fields[0],fields[1]-1,fields[2],fields[3],fields[4],fields[5]);
 let guess=target;
 const formatter=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
 for(let i=0;i<3;i++){const parts=Object.fromEntries(formatter.formatToParts(new Date(guess)).map(p=>[p.type,p.value]));const local=Date.UTC(+parts.year,+parts.month-1,+parts.day,+parts.hour,+parts.minute,+parts.second);guess+=target-local;}
 const parts=Object.fromEntries(formatter.formatToParts(new Date(guess)).map(p=>[p.type,p.value]));
 return +parts.year===fields[0]&&+parts.month===fields[1]&&+parts.day===fields[2]&&+parts.hour===fields[3]&&+parts.minute===fields[4]&&+parts.second===fields[5]?guess:null;
}
type UsCalendar = {closed: ReadonlySet<string>; earlyClose: ReadonlySet<string>};

// NYSE published holidays and shortened sessions, expressed as MM-DD in Eastern Time.
// https://www.nyse.com/trade/hours-calendars
const usCalendars: Partial<Record<string, UsCalendar>> = {
  2026: {
    closed: new Set(['01-01','01-19','02-16','04-03','05-25','06-19','07-03','09-07','11-26','12-25']),
    earlyClose: new Set(['11-27','12-24']),
  },
  2027: {
    closed: new Set(['01-01','01-18','02-15','03-26','05-31','06-18','07-05','09-06','11-25','12-24']),
    earlyClose: new Set(['11-26']),
  },
  2028: {
    closed: new Set(['01-17','02-21','04-14','05-29','06-19','07-04','09-04','11-23','12-25']),
    earlyClose: new Set(['07-03','11-24']),
  },
};

export function usSession(now=Date.now()):string {
  const clock = new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',hour:'2-digit',minute:'2-digit',hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit'});
  const parts = Object.fromEntries(clock.formatToParts(new Date(now)).map(p=>[p.type,p.value]));
  const date = [parts.year,parts.month,parts.day].join('-');
  const minutes = +parts.hour*60 + +parts.minute;
  const overnight = minutes>=1200 || minutes<240;
  const midnight = Date.parse(date+'T00:00:00Z');
  // Longbridge attributes the evening session to the following trading day.
  // https://longbridge.com/sg/support/topics/usmarket/Overnighttrading
  const tradingDay = new Date(midnight + (minutes>=1200 ? 86_400_000 : 0));
  const sessionDate = tradingDay.toISOString().slice(0,10);
  const calendar = usCalendars[sessionDate.slice(0,4)];
  const monthDay = sessionDate.slice(5);
  const weekday = tradingDay.getUTCDay();
  const trading = weekday!==0 && weekday!==6 && !calendar?.closed.has(monthDay);

  let label = '美股休市';
  if (trading && overnight) {
    label = '美股夜盘';
  } else if (trading) {
    const early = calendar?.earlyClose.has(monthDay);
    const close = early ? 780 : 960;
    const postClose = early ? 1020 : 1200;
    label = minutes<570 ? '美股盘前' : minutes<close ? '美股常规时段' : minutes<postClose ? '美股盘后' : '美股休市';
  }
  return calendar ? label : label+' · 假日待核';
}
