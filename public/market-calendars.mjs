// The one exchange calendar for the site, the collectors and the weekly research job.
// Dates are local to each exchange. Outside from–to a day is unknown, never assumed open.
const days=text=>new Set(text.trim().split(/\s+/));

export const calendars={
 // https://www.nyse.com/trade/hours-calendars
 US:{from:'2026-01-01',to:'2028-12-31',closed:days(`
  2026-01-01 2026-01-19 2026-02-16 2026-04-03 2026-05-25 2026-06-19 2026-07-03 2026-09-07 2026-11-26 2026-12-25
  2027-01-01 2027-01-18 2027-02-15 2027-03-26 2027-05-31 2027-06-18 2027-07-05 2027-09-06 2027-11-25 2027-12-24
  2028-01-17 2028-02-21 2028-04-14 2028-05-29 2028-06-19 2028-07-04 2028-09-04 2028-11-23 2028-12-25`),
  half:days('2026-11-27 2026-12-24 2027-11-26 2028-07-03 2028-11-24')},
 // https://www.sse.com.cn/disclosure/announcement/general/c/c_20261223_10841920.shtml
 CN:{from:'2026-10-08',to:'2027-12-31',closed:days(`
  2027-01-01 2027-02-05 2027-02-08 2027-02-09 2027-02-10 2027-02-11 2027-02-12 2027-04-05
  2027-05-03 2027-05-04 2027-05-05 2027-06-09 2027-09-15
  2027-10-01 2027-10-04 2027-10-05 2027-10-06 2027-10-07`),half:new Set()},
 // https://www.gov.hk/en/about/abouthk/holiday/2027.htm, half days from HKEX circular SEHK CT/077/2026
 HK:{from:'2026-10-08',to:'2027-12-31',closed:days(`
  2026-10-19 2026-12-25
  2027-01-01 2027-02-08 2027-02-09 2027-03-26 2027-03-29 2027-04-05 2027-05-13 2027-06-09 2027-07-01
  2027-09-16 2027-10-01 2027-10-08 2027-12-27`),
  half:days('2026-12-24 2026-12-31 2027-02-05 2027-12-24 2027-12-31')},
};

const weekend=date=>[0,6].includes(new Date(date+'T12:00Z').getUTCDay());

// 'open', 'half', 'weekend', 'holiday', or 'unknown' for a weekday outside the reviewed range.
export function dayStatus(market,date){
 const {from,to,closed,half}=calendars[market];
 if(weekend(date))return 'weekend';
 if(date<from||date>to)return 'unknown';
 return closed.has(date)?'holiday':half.has(date)?'half':'open';
}
export const isTradingDay=(market,date)=>['open','half'].includes(dayStatus(market,date));
