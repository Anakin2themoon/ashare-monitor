import type {Snapshot,Security} from './market-types';
import {SECURITIES,US_SECURITIES} from './registry.ts';
import {DATA_POLICY} from '../scripts/data-policy.mjs';
export type FundingScope='ALL'|'CN'|'US';
export const fundingAssets=[...SECURITIES,...US_SECURITIES];
export function inFundingScope(a:Security,scope:FundingScope){return scope==='ALL'||(a.region==='US'?'US':'CN')===scope;}
export function mergeFundingSnapshots(parts:{label:string;snapshot?:Snapshot;error?:string}[],now=Date.now()):Snapshot{
 const markets:Snapshot['markets']=[],health:Snapshot['health']=[],aquotes:Snapshot['aquotes']={};let fx:Snapshot['fx']=null;
 for(const p of parts){
  const s=p.snapshot;
  if(!s){health.push({source:p.label,ok:false,elapsedMs:0,at:now,detail:p.error??'分组行情缺失'});continue;}
  const ids=new Set(s.assets.map(a=>a.id));
  if(ids.size!==s.assets.length||s.assets.some(a=>!fundingAssets.some(known=>known.id===a.id&&known.code===a.code))||s.markets.some(m=>!ids.has(m.asset)))throw Error('资金费分组证券身份不一致');
  for(const m of s.markets){if(markets.some(old=>old.id===m.id))throw Error('资金费分组市场重复');markets.push(m);}
  health.push(...s.health.map(h=>({...h,source:p.label+' · '+h.source})));Object.assign(aquotes,s.aquotes);
  if(s.fx&&(!fx||(s.fx.sourceTime??0)>(fx.sourceTime??0)))fx=s.fx;
 }
 return {region:'ALL',assets:fundingAssets,aquotes,markets,health,fx,at:now,mode:'live',pollingSeconds:DATA_POLICY.browserMs/1000};
}
export async function loadFundingSnapshot(fetcher:typeof fetch=fetch):Promise<Snapshot>{
 const groups=[['A股/港股','/api/markets?region=CN','CN'],['美股CEX','/api/markets?region=US&segment=cex','US'],['美股DEX','/api/markets?region=US&segment=dex','US']] as const;
 const parts=await Promise.all(groups.map(async([label,url,region])=>{try{const r=await fetcher(url,{cache:'no-store',signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error('HTTP '+r.status);const s=await r.json() as Snapshot;if((s.region??'CN')!==region||!Array.isArray(s.assets)||!Array.isArray(s.markets)||!Array.isArray(s.health))throw Error('分组市场或结构异常');return {label,snapshot:{...s,markets:s.markets.filter(m=>m.venue!=='Bitget'),health:s.health.filter(h=>h.source!=='Bitget')}};}catch(e){return {label,error:e instanceof Error?e.message:'分组行情不可用'};}}));
 return mergeFundingSnapshots(parts);
}
