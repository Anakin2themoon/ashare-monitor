import {DATA_POLICY} from '../scripts/data-policy.mjs';

type Governor={provider:string;requests:number;cacheHits?:number;cooling:boolean;reason?:string;retryAt?:number;lastStart?:number};
type Collector={source:string;ageSeconds:number|null;lastUpload:number|null;online:boolean;detail:string;error:string|null;lastFailure?:number|null;retryAt?:number|null;failureStatus?:number|null};
export type DependentFeed={source:string;lastUpload:number|null;ttlMs:number};
export type CollectorStatus={at:number;storage?:Record<string,{mode:string;error:string|null;cacheError?:string|null;retryAt?:number|null}|undefined>;collectors:Collector[];dependentFeeds?:DependentFeed[];localGovernors:Governor[];governors:(Governor|null)[]};
export function validCollectorStatus(d:unknown):d is CollectorStatus{
 if(!d||typeof d!=='object')return false;
 const s=d as CollectorStatus;
 const timestamp=(value:number|null)=>value===null||Number.isFinite(value)&&value>0;
 return Number.isFinite(s.at)&&s.at>0&&Array.isArray(s.collectors)&&s.collectors.length<=20&&s.collectors.every(c=>!!c&&typeof c.source==='string'&&typeof c.online==='boolean'&&typeof c.detail==='string'&&(c.error===null||typeof c.error==='string')&&(c.ageSeconds===null||Number.isFinite(c.ageSeconds)&&c.ageSeconds>=0)&&timestamp(c.lastUpload))&&Array.isArray(s.localGovernors)&&Array.isArray(s.governors)
  &&(s.dependentFeeds===undefined||Array.isArray(s.dependentFeeds)&&s.dependentFeeds.length<=10&&s.dependentFeeds.every(feed=>
   feed&&typeof feed.source==='string'&&timestamp(feed.lastUpload)&&Number.isFinite(feed.ttlMs)&&feed.ttlMs>0));
}

export function collectorState(collector:Collector, now:number, staleReport=false){
 if(staleReport)return '上次记录';
 if(collector.retryAt&&collector.retryAt>now){
  if(collector.failureStatus===451||collector.error?.includes('HTTP 451'))return '访问受限 · HTTP 451';
  return collector.failureStatus?'等待重试 · HTTP '+collector.failureStatus:'等待重试';
 }
 if(collector.error)return '采集异常';
 if(!collector.lastUpload)return '等待首轮上传';
 return collector.online&&collector.lastUpload<=now&&now-collector.lastUpload<=DATA_POLICY.collectorTtlMs?'上传正常':'上传过期';
}

export function dependentFeedState(feed:DependentFeed,now:number){
 if(!feed.lastUpload)return '暂无快照';
 if(feed.lastUpload>now)return '快照时间异常';
 return now-feed.lastUpload<=feed.ttlMs?'快照已更新':'快照已过期';
}
