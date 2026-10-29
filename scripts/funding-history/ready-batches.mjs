import {cacheKey} from './cache.mjs';
export function readyHistoryBatches(instruments,byKey){
 const groups=new Map();for(const item of instruments){const group=groups.get(item.asset)??[];group.push(item);groups.set(item.asset,group);}
 const ready=[],pending=[];
 for(const [asset,expected] of groups){
  const rows=expected.map(item=>byKey[cacheKey(item)]);
  if(rows.some(s=>!s)||rows.some(s=>s.start!==rows[0].start||s.end!==rows[0].end)){pending.push(asset);continue;}
  ready.push({asset,expectedVenues:expected.map(s=>s.venue),series:rows});
 }
 return {ready,pending};
}
