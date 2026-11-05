type Governor={provider:string;requests:number;cacheHits?:number;cooling:boolean;reason?:string;retryAt?:number};
export type CollectorStatus={at:number;storage?:Record<string,{mode:string;error:string|null;cacheError?:string|null;retryAt?:number|null}|undefined>;collectors:{source:string;ageSeconds:number|null;lastUpload:number|null;online:boolean;detail:string;error:string|null}[];localGovernors:Governor[];governors:(Governor|null)[]};
export function validCollectorStatus(d:unknown):d is CollectorStatus{
 if(!d||typeof d!=='object')return false;
 const s=d as CollectorStatus;
 return Number.isFinite(s.at)&&s.at>0&&Array.isArray(s.collectors)&&s.collectors.length<=20&&s.collectors.every(c=>!!c&&typeof c.source==='string'&&typeof c.online==='boolean'&&typeof c.detail==='string'&&(c.error===null||typeof c.error==='string')&&(c.ageSeconds===null||Number.isFinite(c.ageSeconds)&&c.ageSeconds>=0)&&(c.lastUpload===null||Number.isFinite(c.lastUpload)&&c.lastUpload>0))&&Array.isArray(s.localGovernors)&&Array.isArray(s.governors);
}
