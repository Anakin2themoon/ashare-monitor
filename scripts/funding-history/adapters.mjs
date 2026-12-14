import {normalizeEvents,DAY} from './core.mjs';
import {lighterHistoryVerified,HISTORY_NORMALIZATION_VERSION} from './semantics.mjs';
import {MAX_ARCHIVE_DAYS,MAX_HISTORY_PAGES} from './policy.mjs';

export const VENUES=['Binance','Gate','Bitget','trade.xyz','Lighter'];
const HOUR=3600000;
const number=(x,label)=>{if(x===null||x===''||x===undefined||!Number.isFinite(Number(x)))throw Error('Invalid '+label);return Number(x);};
const array=x=>{if(!Array.isArray(x))throw Error('History response is not an array');return x;};
const assertSymbol=(row,symbol)=>{if(row.symbol!==symbol)throw Error('Unexpected history symbol');};
const q=p=>new URLSearchParams(Object.entries(p).map(([k,v])=>[k,String(v)])).toString();
export function historyRequest(venue,symbol,{start,end,page=1,marketId}={}){
 if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||end<=start)throw Error('Invalid history request window');
 if(!/^[A-Z0-9.:_\-]{1,40}$/i.test(symbol))throw Error('Invalid symbol');
 if(venue==='Binance'){const limit=end-start<=9*DAY?200:1000;return {url:'https://fapi.binance.com/fapi/v1/fundingRate?'+q({symbol,startTime:start,endTime:end-1,limit}),limit,direction:'forward'};}
 if(venue==='Gate')return {url:'https://api.gateio.ws/api/v4/futures/usdt/funding_rate?'+q({contract:symbol,from:Math.floor(start/1000),to:Math.floor((end-1)/1000),limit:1000}),limit:1000,direction:'backward'};
 if(venue==='Bitget')return {url:'https://api.bitget.com/api/v2/mix/market/history-fund-rate?'+q({symbol,productType:'USDT-FUTURES',pageSize:100,pageNo:page}),limit:100,direction:'pages'};
 if(venue==='trade.xyz')return {url:'https://api.hyperliquid.xyz/info',body:{type:'fundingHistory',coin:symbol,startTime:start,endTime:end-1},limit:500,direction:'forward'};
 if(venue==='Lighter'){
  if(!Number.isSafeInteger(marketId)||marketId<0)throw Error('Lighter market identity missing');
  return {url:'https://mainnet.zklighter.elliot.ai/api/v1/fundings?'+q({market_id:marketId,resolution:'1h',start_timestamp:Math.floor(start/1000),end_timestamp:Math.floor((end-1)/1000),count_back:750}),limit:750,direction:'backward'};
 }
 throw Error('Unsupported funding history venue');
}
export function parseHistory(venue,symbol,data){
 let rows;
 if(venue==='Bitget'){if(data?.code!=='00000')throw Error('Bitget history business error');rows=array(data.data);}
 else if(venue==='Lighter'){if(data?.code!==200||data.resolution!=='1h')throw Error('Lighter history business error');rows=array(data.fundings);}
 else rows=array(data);
 return rows.map(x=>{
  let at,rate,kind='Regular',markPrice=null,nativeValue=null;
  if(venue==='Binance'){assertSymbol(x,symbol);at=number(x.fundingTime,'time');rate=number(x.fundingRate,'rate');kind=x.rateType??'Regular';if(!['Regular','Special'].includes(kind))throw Error('Unknown Binance funding kind');if(x.markPrice!==undefined)markPrice=number(x.markPrice,'settlement mark');}
  if(venue==='Gate'){at=number(x.t??x.funding_time,'time')*1000;rate=number(x.r??x.funding_rate,'rate');}
  if(venue==='Bitget'){assertSymbol(x,symbol);at=number(x.fundingTime,'time');rate=number(x.fundingRate,'rate');}
  if(venue==='trade.xyz'){if(x.coin!==symbol)throw Error('Unexpected xyz history coin');at=number(x.time,'time');rate=number(x.fundingRate,'rate');}
  if(venue==='Lighter'){
   // Official FundingRateChart signs `short` negative and formats this value
   // as percent. Convert percent to decimal once; this is already hourly.
   if(!['long','short'].includes(x.direction))throw Error('Unknown Lighter payer direction');
   at=number(x.timestamp,'time')*1000;const magnitude=number(x.rate,'rate');if(magnitude<0)throw Error('Unexpected signed Lighter magnitude');
   rate=magnitude/100*(x.direction==='long'?1:-1);nativeValue=number(x.value,'native payment');
  }
  if(!Number.isSafeInteger(at)||at<=0||!Number.isFinite(rate)||Math.abs(rate)>1||markPrice!==null&&markPrice<=0)throw Error('Invalid settled history event');
  return {at,rate,kind,...(markPrice!==null?{markPrice}:{}),...(nativeValue!==null?{nativeValue,payer:x.direction}: {})};
 });
}

// Complete pagination and consistent timestamps are separate from a proven
// historical settlement schedule. Callers may supply schedule segments only
// when their provenance covers the period, not today's fundingHours alone.
export function validateCoverage(events,start,end,{exhausted=false,schedule=[],unitVerified=true}={}){
 const reasons=[],coverage=[];
 if(!exhausted)reasons.push('分页未完成');
 if(!unitVerified)reasons.push('费率单位及收付方向尚待官方定义核验');
 const regular=events.filter(e=>e.kind==='Regular').sort((a,b)=>a.at-b.at);
 for(const segment of schedule){
  if(!segment.evidence||!Number.isSafeInteger(segment.intervalMs)||segment.intervalMs<HOUR||segment.intervalMs>24*HOUR||!Number.isSafeInteger(segment.anchor)||!Number.isSafeInteger(segment.start)||!Number.isSafeInteger(segment.end)||segment.end<=segment.start)throw Error('Invalid historical schedule evidence');
  const a=Math.max(start,segment.start),b=Math.min(end,segment.end);if(a>=b)continue;
  let cursor=a;
  for(let slot=Math.ceil((a-segment.anchor)/segment.intervalMs)*segment.intervalMs+segment.anchor;slot<b;slot+=segment.intervalMs){
   const matches=regular.filter(e=>Math.abs(e.at-slot)<=10000);
   if(matches.length!==1){if(cursor<slot)coverage.push({start:cursor,end:slot,verified:exhausted&&unitVerified});cursor=Math.min(b,slot+segment.intervalMs);reasons.push('缺失或重复结算槽 '+new Date(slot).toISOString());}
  }
  if(cursor<b)coverage.push({start:cursor,end:b,verified:exhausted&&unitVerified});
 }
 if(!schedule.length)reasons.push('历史结算日程未核实；仅显示已返回记录');
 return {coverage,reasons:[...new Set(reasons)]};
}

export async function fetchHistory({asset,venue,symbol,marketId,start,end,schedule=[],unitVerified=venue!=='Lighter'||lighterHistoryVerified},{request,maxPages=MAX_HISTORY_PAGES,clock=Date.now,onPage=async()=>{}}={}){
 if(!asset||!VENUES.includes(venue)||!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||end<=start||end-start>MAX_ARCHIVE_DAYS*DAY||end>clock())throw Error('Invalid bounded historical selection');
 if(typeof request!=='function')throw Error('History transport required');
 const requestedAt=clock(),events=[],pages=[];let left=start,right=end,page=1,exhausted=false,error=null;
 try{
  while(page<=maxPages){
   const spec=historyRequest(venue,symbol,{start:left,end:right,page,marketId});
   const raw=await request(venue,spec),parsed=parseHistory(venue,symbol,raw);
   const sorted=parsed.toSorted((a,b)=>a.at-b.at),oldest=sorted[0]?.at,newest=sorted.at(-1)?.at;
   if(sorted.some(e=>e.at>requestedAt))throw Error('Future settlement returned by source');
   const proof={page,url:spec.url,...(spec.body?{body:spec.body}:{}),fetchedAt:clock(),count:parsed.length,oldest:oldest??null,newest:newest??null};
   await onPage(proof,raw);pages.push(proof);events.push(...parsed);
   // Explicit out-of-range records (Lighter count_back) are retained only in
   // raw-page evidence and never added to the displayed 30-day totals.
   // Lighter may return 749 for count_back=750 at a closed-hour boundary.
   // A short page is not exhaustion there: walk to the requested start or an
   // actual empty page, otherwise a 90-day query silently becomes 31 days.
   if(!parsed.length||parsed.length<spec.limit&&venue!=='Lighter'){exhausted=true;break;}
   if(spec.direction==='forward'){
    if(newest<left||newest>=right){if(newest>=right)exhausted=true;else throw Error('History cursor did not advance');break;}
    // Overlap the boundary timestamp: a dividend adjustment and Regular
    // record may share it, with the page limit splitting that timestamp.
    if(newest===left)throw Error('History cursor saturated one timestamp');left=newest;
   }else if(spec.direction==='backward'){
    if(oldest<=start){exhausted=true;break;}
    if(oldest>=right)throw Error('History cursor did not advance');right=venue==='Gate'||venue==='Lighter'?Math.floor(oldest/1000)*1000:oldest;
   }else if(oldest<=start){exhausted=true;break;}
   // pageNo pagination may return the same page if upstream ignores pageNo.
   if(spec.direction==='pages'&&pages.length>1){const prev=pages.at(-2);if(oldest>=prev.oldest)throw Error('History page did not advance');}
   page++;
  }
  if(!exhausted)error='历史分页达到安全上限，未完成回填';
 }catch(e){error=e.message;}
 const normalized=normalizeEvents(events,start,end),audit=validateCoverage(normalized,start,end,{exhausted:exhausted&&!error,schedule,unitVerified});
 return {version:1,normalizationVersion:HISTORY_NORMALIZATION_VERSION,asset,venue,symbol,...(marketId!==undefined?{marketId}:{}),start,end,requestedAt,updatedAt:clock(),events:normalized,pages,exhausted:exhausted&&!error,error,unitVerified,coverage:audit.coverage,reasons:[...audit.reasons,...(error?[error]:[])]};
}
