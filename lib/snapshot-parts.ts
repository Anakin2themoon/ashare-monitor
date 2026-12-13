import type { Snapshot } from './market-types';
export const US_SEGMENTS=['reference','cex','dex'] as const;
export type UsSegment=typeof US_SEGMENTS[number];
export function mergeUsSnapshots(parts:Snapshot[],missing:Snapshot['health']=[]):Snapshot {
 if(!parts.length||parts.length+missing.length!==US_SEGMENTS.length||parts.some(s=>s.region!=='US'||!Number.isFinite(s.at)||!Array.isArray(s.markets)||!Array.isArray(s.health)||!s.aquotes||!Array.isArray(s.assets)||!s.assets.length||new Set(s.assets.map(a=>a.id)).size!==s.assets.length))throw new Error('美股分组行情不完整');
 const base=parts[0];
 if(parts.some(s=>s.assets.map(a=>a.id).join(',')!==base.assets.map(a=>a.id).join(',')))throw new Error('美股分组证券不一致');
 const markets=parts.flatMap(s=>s.markets);if(new Set(markets.map(m=>m.id)).size!==markets.length)throw new Error('美股分组市场重复');
 return {...base,at:Math.max(...parts.map(s=>s.at)),aquotes:Object.assign({},...parts.map(s=>s.aquotes)),markets,health:[...parts.flatMap(s=>s.health),...missing],fx:parts.find(s=>s.fx)?.fx??null};
}

const segmentLabels={reference:'美股正股与汇率',cex:'美股中心化交易所',dex:'美股链上交易所'};

export async function loadUsSegments(read:(segment:UsSegment)=>Promise<Snapshot>):Promise<Snapshot>{
 const startedAt=Date.now();
 const entries=await Promise.all(US_SEGMENTS.map(async segment=>{
  try{return {snapshot:await read(segment)};}
  catch(error){
   const at=Date.now();
   return {issue:{source:segmentLabels[segment],ok:false,elapsedMs:at-startedAt,at,
    detail:error instanceof Error?error.message:'行情请求失败'}};
  }
 }));
 return mergeUsSnapshots(entries.flatMap(e=>e.snapshot?[e.snapshot]:[]),entries.flatMap(e=>e.issue?[e.issue]:[]));
}
