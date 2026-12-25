import type { AQuote } from './market-types';
import { usSession } from './equity-reference.ts';
import { staleReference } from './reference-comparison.ts';

// Keep the source timestamp. A later HTTP response must not replace a newer price
// with a stale regular-session close, or make an old quote appear fresh.
export function latestCashQuote(candidates:(AQuote|null|undefined)[],now=Date.now()):AQuote|null {
 return candidates.filter((q):q is AQuote=>!!q&&Number.isFinite(q.price)&&q.price>0&&Number.isFinite(q.sourceTime)&&q.sourceTime>0&&q.sourceTime<=now+60000)
  .sort((a,b)=>b.sourceTime-a.sourceTime||Number(a.priceKind==='minute-close')-Number(b.priceKind==='minute-close'))[0]??null;
}

// Public chart bars include pre/post sessions, but do not establish overnight
// coverage. Never use fulldayPrice without an independently verifiable timestamp.
export function chartCashQuote(payload:any,symbol:string,now=Date.now()):AQuote|null {
 const r=payload?.chart?.result?.[0];
 if(r?.meta?.symbol!==symbol||r.meta.currency!=='USD'||r.meta.instrumentType!=='EQUITY')return null;
 const times=r.timestamp,closes=r.indicators?.quote?.[0]?.close;
 if(!Array.isArray(times)||!Array.isArray(closes))return null;
 const candidates:AQuote[]=[];
 for(let i=times.length-1;i>=0;i--){
  const ts=Number(times[i])*1000,price=closes[i];
  if(typeof price!=='number'||!Number.isFinite(price)||price<=0||!Number.isFinite(ts))continue;
  const session=usSession(ts);
  if(!['美股盘前','美股常规时段','美股盘后'].some(s=>session.startsWith(s)))continue;
  candidates.push({price,bid:null,ask:null,sourceTime:ts,receivedAt:now,currency:'USD',session,priceKind:'minute-close',source:'Yahoo公开分时 · 含盘前盘后 · 分钟参考非执行行情'});
  if(ts<=now+60000)break;
 }
 return latestCashQuote(candidates,now);
}

export function cashReferenceStatus(quote:AQuote|undefined,now:number):string {
 const current=usSession(now);
 if(!quote)return current.startsWith('美股夜盘')?'夜盘行情缺失':'正股源缺失';
 const session=quote.session??usSession(quote.sourceTime);
 if(current.startsWith('美股夜盘')&&!session.startsWith('美股夜盘'))return '夜盘缺失 · 沿用'+session.replace('美股','');
 if(quote.delayed)return session.replace('美股','')+'延迟参考';
 if(current.startsWith('美股休市'))return '休市 · 沿用'+session.replace('美股','');
 if(!current.startsWith(session)||staleReference(quote,now))return '旧参考 · '+session.replace('美股','');
 return session.replace('美股','')+(quote.priceKind==='minute-close'?'分钟参考':'快照参考');
}
