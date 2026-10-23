import type { Snapshot } from './market-types';
export const US_SEGMENTS=['reference','cex','dex'] as const;
export type UsSegment=typeof US_SEGMENTS[number];
export function mergeUsSnapshots(parts:Snapshot[]):Snapshot {
 if(parts.length!==US_SEGMENTS.length||parts.some(s=>s.region!=='US'||!Array.isArray(s.assets)||!s.assets.length||new Set(s.assets.map(a=>a.id)).size!==s.assets.length))throw new Error('美股分组行情不完整');
 const base=parts[0];
 if(parts.some(s=>s.assets.map(a=>a.id).join(',')!==base.assets.map(a=>a.id).join(',')))throw new Error('美股分组证券不一致');
 const markets=parts.flatMap(s=>s.markets);if(new Set(markets.map(m=>m.id)).size!==markets.length)throw new Error('美股分组市场重复');
 return {...base,at:Math.max(...parts.map(s=>s.at)),aquotes:Object.assign({},...parts.map(s=>s.aquotes)),markets,health:parts.flatMap(s=>s.health),fx:parts.find(s=>s.fx)?.fx??null};
}
