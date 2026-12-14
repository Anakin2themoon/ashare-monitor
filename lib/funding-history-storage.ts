import {registeredHistoryIdentity} from '../scripts/funding-history/universe.mjs';
import {normalizeEvents,DAY} from '../scripts/funding-history/core.mjs';
import {auditHistoryWindows} from '../scripts/funding-history/grid.mjs';
import {MAX_ARCHIVE_DAYS,ARCHIVE_POLICY_VERSION,MAX_HISTORY_EVENTS,MAX_HISTORY_PAGES} from '../scripts/funding-history/policy.mjs';
import {lighterHistoryVerified,HISTORY_NORMALIZATION_VERSION} from '../scripts/funding-history/semantics.mjs';
export const HISTORY_VENUES=['Binance','Gate','Bitget','trade.xyz','Lighter'];
export function historyAsset(value:string){return /^[A-Z0-9._-]{1,40}$/.test(value)&&HISTORY_VENUES.some(venue=>registeredHistoryIdentity({asset:value,venue,symbol:venue==='Gate'?value+'_USDT':venue==='trade.xyz'?'xyz:'+value:value+'USDT',quote:venue==='trade.xyz'?'USDC':'USDT'}));}
export function historyRoute(url:string){const q=new URL(url).searchParams;if([...q.keys()].some(k=>k!=='asset')||q.getAll('asset').length>1)return null;const asset=q.get('asset');return asset===null?{asset:null}:historyAsset(asset)?{asset}:null;}
export function cleanHistorySeries(raw:any,now=Date.now()){
 if(!registeredHistoryIdentity(raw)||raw.version!==1||!Number.isSafeInteger(raw.start)||!Number.isSafeInteger(raw.end)||raw.end<=raw.start||raw.end-raw.start>MAX_ARCHIVE_DAYS*DAY||raw.end>now||!Number.isSafeInteger(raw.updatedAt)||raw.updatedAt>now||!Array.isArray(raw.events)||raw.events.length>MAX_HISTORY_EVENTS||!Array.isArray(raw.pages)||raw.pages.length>MAX_HISTORY_PAGES||typeof raw.exhausted!=='boolean'||typeof raw.unitVerified!=='boolean')throw Error('Invalid funding history series');
 if(raw.start<=0||!Number.isSafeInteger(raw.requestedAt)||raw.requestedAt<raw.end||raw.requestedAt>raw.updatedAt||raw.pages.some((p:any)=>!Number.isInteger(p.page)||p.page<1||p.page>MAX_HISTORY_PAGES||!Number.isInteger(p.count)||p.count<0||p.count>1000||!Number.isSafeInteger(p.fetchedAt)||p.fetchedAt>raw.updatedAt||p.fetchedAt<raw.requestedAt||[p.oldest,p.newest].some(t=>t!==null&&(!Number.isSafeInteger(t)||t<=0||t>now+10000))))throw Error('Invalid history page provenance');
 if(raw.events.some((e:any)=>!Number.isSafeInteger(e.at)||e.at<raw.start||e.at>=raw.end||typeof e.rate!=='number'||!Number.isFinite(e.rate)||Math.abs(e.rate)>1||!['Regular','Special'].includes(e.kind)||e.kind==='Special'&&raw.venue!=='Binance'))throw Error('Invalid funding settlement');
 const events=normalizeEvents(raw.events,raw.start,raw.end).map((e:any)=>({at:e.at,rate:e.rate,kind:e.kind,...(typeof e.markPrice==='number'&&Number.isFinite(e.markPrice)&&e.markPrice>0?{markPrice:e.markPrice}:{})}));
 const data={version:1,archivePolicyVersion:ARCHIVE_POLICY_VERSION,normalizationVersion:HISTORY_NORMALIZATION_VERSION,asset:raw.asset,venue:raw.venue,symbol:raw.symbol,quote:raw.quote,...(raw.marketId!==undefined?{marketId:raw.marketId}:{}),start:raw.start,end:raw.end,updatedAt:raw.updatedAt,requestedAt:raw.requestedAt,events,pages:raw.pages.map((p:any)=>({page:p.page,count:p.count,oldest:p.oldest,newest:p.newest,fetchedAt:p.fetchedAt})),exhausted:raw.exhausted,unitVerified:raw.venue==='Lighter'?Boolean(raw.unitVerified&&lighterHistoryVerified):raw.unitVerified,error:typeof raw.error==='string'?raw.error.slice(0,250):null};
 // Existing CN market policy keeps CXMT / Lighter as observation-only until
 // its share multiplier and pre-IPO migration rules are verified. A known
 // market_id and funding unit cannot override that security-identity gate.
 const mapping=data.venue==='Lighter'&&data.asset==='CXMT'?'pending':'verified',mappingPolicyVersion=2;
 const grid=auditHistoryWindows(data);return {...data,mapping,mappingPolicyVersion,grid,coverage:mapping==='verified'?grid.coverage:[],reasons:[...grid.reasons,...(mapping==='pending'?['CXMT/Lighter证券倍率及迁移规则待核，仅观察']:[]),...(data.error?[data.error]:[])]};
}
export function historyStorageWrites(data:ReturnType<typeof cleanHistorySeries>){
 const text=JSON.stringify(data),key=`history:${data.asset}:${data.venue}`,parts=Math.ceil(text.length/25000),writes:Record<string,unknown>={};
 for(let i=0;i<parts;i++)writes[key+':'+i]=text.slice(i*25000,(i+1)*25000);
 writes[key]={parts,start:data.start,end:data.end,updatedAt:data.updatedAt,archivePolicyVersion:data.archivePolicyVersion,normalizationVersion:data.normalizationVersion,mappingPolicyVersion:data.mappingPolicyVersion,unitVerified:data.unitVerified,count:data.events.length,error:data.error};return writes;
}
export function cleanHistoryBatch(raw:any,now=Date.now()):{atomic:boolean;series:ReturnType<typeof cleanHistorySeries>[]} {
 if(!raw||!Array.isArray(raw.series))return {atomic:false,series:[cleanHistorySeries(raw,now)]};
 if(raw.series.length<1||raw.series.length>HISTORY_VENUES.length||!Array.isArray(raw.expectedVenues)||raw.expectedVenues.length!==raw.series.length||new Set(raw.expectedVenues).size!==raw.expectedVenues.length)throw Error('Invalid history batch cardinality');
 const series=raw.series.map((s:any)=>cleanHistorySeries(s,now)),first=series[0],venues=new Set(series.map((s:any)=>s.venue));
 if(venues.size!==series.length||raw.expectedVenues.some((v:string)=>!venues.has(v))||series.some((s:any)=>s.asset!==first.asset||s.start!==first.start||s.end!==first.end))throw Error('Mixed history batch identities or windows');
 return {atomic:true,series};
}
export function historyIsNewer(old:any,data:ReturnType<typeof cleanHistorySeries>){if(old&&data.updatedAt<old.updatedAt)return false;return !old||data.archivePolicyVersion>(old.archivePolicyVersion??0)||data.updatedAt>old.updatedAt||data.updatedAt===old.updatedAt&&(data.normalizationVersion>(old.normalizationVersion??1)||data.mappingPolicyVersion>(old.mappingPolicyVersion??1)||data.normalizationVersion===(old.normalizationVersion??1)&&data.unitVerified&&!old.unitVerified);}
export async function readHistorySeries(asset:string,venue:string,read:(key:string)=>Promise<any>){
 const key=`history:${asset}:${venue}`,meta=await read(key);if(!meta)return null;
 if(meta.encoding)return readPacked(meta,key+':packed:',read);
 if(!Number.isInteger(meta.parts)||meta.parts<1||meta.parts>40)throw Error('Invalid stored history');
 const chunks=await Promise.all(Array.from({length:meta.parts},(_,i)=>read(key+':'+i)));if(chunks.some(x=>typeof x!=='string'))throw Error('Incomplete stored history');
 return JSON.parse(chunks.join(''));
}
import {packedWrites,readPacked} from './packed-storage.ts';
export function compactHistoryWrites(data:ReturnType<typeof cleanHistorySeries>){const key=`history:${data.asset}:${data.venue}`;return packedWrites(key,key+':packed:',data,{start:data.start,end:data.end,updatedAt:data.updatedAt,archivePolicyVersion:data.archivePolicyVersion,normalizationVersion:data.normalizationVersion,mappingPolicyVersion:data.mappingPolicyVersion,unitVerified:data.unitVerified,count:data.events.length,error:data.error});}
