import {US_SEGMENTS,type UsSegment} from './snapshot-parts.ts';
export function marketRoute(url:string){
 const q=new URL(url).searchParams,region=q.get('region')??'CN',segment=q.get('segment');
 if([...q.keys()].some(k=>!['region','segment'].includes(k))||new Set(q.keys()).size!==[...q.keys()].length)return null;
 if(!['CN','US'].includes(region)||segment!==null&&(region!=='US'||!US_SEGMENTS.includes(segment as UsSegment))||region==='US'&&segment===null)return null;
 return {region:region as 'CN'|'US',segment:segment as UsSegment|null,key:region+(segment?':'+segment:'')};
}
