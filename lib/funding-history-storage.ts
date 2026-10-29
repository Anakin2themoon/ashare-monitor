import {registeredHistoryIdentity} from '../scripts/funding-history/universe.mjs';
import {normalizeEvents,DAY} from '../scripts/funding-history/core.mjs';
import {auditReturnedGrid} from '../scripts/funding-history/grid.mjs';
export const HISTORY_VENUES=['Binance','Gate','Bitget','trade.xyz','Lighter'];
export function historyAsset(value:string){return /^[A-Z0-9._-]{1,40}$/.test(value)&&HISTORY_VENUES.some(venue=>registeredHistoryIdentity({asset:value,venue,symbol:venue==='Gate'?value+'_USDT':venue==='trade.xyz'?'xyz:'+value:value+'USDT',quote:venue==='trade.xyz'?'USDC':'USDT'}));}
export function historyRoute(url:string){const q=new URL(url).searchParams;if([...q.keys()].some(k=>k!=='asset')||q.getAll('asset').length>1)return null;const asset=q.get('asset');return asset===null?{asset:null}:historyAsset(asset)?{asset}:null;}
export function cleanHistorySeries(raw:any,now=Date.now()){
 if(!registeredHistoryIdentity(raw)||raw.version!==1||!Number.isSafeInteger(raw.start)||!Number.isSafeInteger(raw.end)||raw.end<=raw.start||raw.end-raw.start>31*DAY||raw.end>now||!Number.isSafeInteger(raw.updatedAt)||raw.updatedAt>now+10000||!Array.isArray(raw.events)||raw.events.length>2000||!Array.isArray(raw.pages)||raw.pages.length>40||typeof raw.exhausted!=='boolean'||typeof raw.unitVerified!=='boolean')throw Error('Invalid funding history series');
 if(raw.events.some((e:any)=>!Number.isSafeInteger(e.at)||e.at<raw.start||e.at>=raw.end||typeof e.rate!=='number'||!Number.isFinite(e.rate)||Math.abs(e.rate)>1||!['Regular','Special'].includes(e.kind)||e.kind==='Special'&&raw.venue!=='Binance'))throw Error('Invalid funding settlement');
 const events=normalizeEvents(raw.events,raw.start,raw.end).map((e:any)=>({at:e.at,rate:e.rate,kind:e.kind,...(typeof e.markPrice==='number'&&Number.isFinite(e.markPrice)&&e.markPrice>0?{markPrice:e.markPrice}:{})}));
 const data={version:1,asset:raw.asset,venue:raw.venue,symbol:raw.symbol,quote:raw.quote,...(raw.marketId!==undefined?{marketId:raw.marketId}:{}),start:raw.start,end:raw.end,updatedAt:raw.updatedAt,requestedAt:raw.requestedAt,events,pages:raw.pages.map((p:any)=>({page:p.page,count:p.count,oldest:p.oldest,newest:p.newest,fetchedAt:p.fetchedAt})),exhausted:raw.exhausted,unitVerified:raw.venue==='Lighter'?false:raw.unitVerified,error:typeof raw.error==='string'?raw.error.slice(0,250):null};
 const grid=auditReturnedGrid(data);return {...data,grid,coverage:grid.coverage,reasons:[...grid.reasons,...(data.error?[data.error]:[])]};
}
export function historyStorageWrites(data:ReturnType<typeof cleanHistorySeries>){
 const text=JSON.stringify(data),key=`history:${data.asset}:${data.venue}`,parts=Math.ceil(text.length/25000),writes:Record<string,unknown>={};
 for(let i=0;i<parts;i++)writes[key+':'+i]=text.slice(i*25000,(i+1)*25000);
 writes[key]={parts,start:data.start,end:data.end,updatedAt:data.updatedAt,count:data.events.length,error:data.error};return writes;
}
export async function readHistorySeries(asset:string,venue:string,read:(key:string)=>Promise<any>){
 const key=`history:${asset}:${venue}`,meta=await read(key);if(!meta)return null;
 if(!Number.isInteger(meta.parts)||meta.parts<1||meta.parts>20)throw Error('Invalid stored history');
 const chunks=await Promise.all(Array.from({length:meta.parts},(_,i)=>read(key+':'+i)));if(chunks.some(x=>typeof x!=='string'))throw Error('Incomplete stored history');
 return JSON.parse(chunks.join(''));
}
