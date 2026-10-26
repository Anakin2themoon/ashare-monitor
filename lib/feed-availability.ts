import type {Snapshot} from './market-types';
const contracts=['Binance','Bitget','Gate','trade.xyz','Lighter'];
export function feedAvailability(snapshot:Snapshot|null){
 if(!snapshot)return null;
 const sources=snapshot.health.filter(h=>contracts.includes(h.source.split(' · ').at(-1)!));
 if(!sources.length)return null;
 const failed=sources.filter(h=>!h.ok);
 if(!failed.length)return null;
 const names=[...new Set(failed.map(h=>h.source.split(' · ').at(-1)!))];
 const all=failed.length===sources.length;
 return {all,names,title:all?'合约行情采集已中断':'部分合约行情源不可用',detail:all?'接口可响应，但采集数据未通过时效或来源校验。旧盘口已停用；请查看数据健康中的最后上传时间。':'以下来源本轮不可用：'+names.join('、')+'。其他来源仍独立校验，缺失数据不会补造。'};
}
