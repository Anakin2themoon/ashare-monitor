import {COLLECTOR_SOURCES} from './active-venues.mjs';
import {DATA_POLICY} from './data-policy.mjs';

// Each check returns the reasons a response is unusable. An empty list is a pass.
const recent=(t,now,limit=DATA_POLICY.quoteTtlMs)=>Number.isFinite(t)&&t>0&&t<=now+5000&&now-t<=limit;
const books=(data,venues,now)=>venues.filter(venue=>!data.markets?.some(m=>m.venue===venue&&recent(m.sourceTime,now)
 &&m.bids?.[0]?.price>0&&m.asks?.[0]?.price>=m.bids[0].price)).map(venue=>venue+' 没有时效内的双边报价');
const fresh=(label,at,now,limit)=>recent(at,now,limit)?[]:[label+'缺失或过期'];

export const checks=[
 ['/api/data/status',(data,now)=>COLLECTOR_SOURCES.flatMap(source=>{
  const c=data.collectors?.find(row=>row.source===source);
  if(!c)return [source+' 不在健康表'];
  if(!c.online)return [source+' 离线'+(c.error?' · '+c.error:'')];
  return fresh(source+' 上传',c.lastUpload,now,DATA_POLICY.collectorTtlMs);
 })],
 ['/api/markets?region=CN',(data,now)=>[...books(data,['Binance','Bitget'],now),
  ...fresh('HKD/USD',data.hkdFx?.hkdObservedAt,now),...fresh('USDT/USD',data.hkdFx?.usdtObservedAt,now)]],
 ['/api/markets?region=US&segment=reference',(data,now)=>[
  ...(Object.keys(data.aquotes??{}).length?[]:['没有美股参考价']),...fresh('USDT/USD',data.usdFx?.observedAt,now)]],
 ['/api/markets?region=US&segment=cex',(data,now)=>books(data,['Binance','Bitget'],now)],
 ['/api/markets?region=US&segment=dex',(data,now)=>books(data,['trade.xyz'],now)],
 ['/api/funding/history',(data,now)=>Object.values(data.assets??{}).some(asset=>Object.values(asset)
  .some(series=>series?.count>0&&recent(series.updatedAt,now,7_200_000)))?[]:['两小时内没有更新的资金费历史']],
];
