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
 const restricted=failed.find(h=>h.source.split(' · ').at(-1)==='Binance'&&/HTTP (418|451)/.test(h.detail??''));
 if(restricted){
  const retry=restricted.detail.match(/(?:采集器计划重试|下次允许重试) ([^；]+)/)?.[1];
  return {all,names,title:'Binance 报价暂停',detail:restricted.detail.includes('HTTP 418')?'Binance REST 暂时封禁。'+(retry?'预计重试 '+retry+'。':'')+'已有独立报价的标的显示 Bitget。':'官方接口返回 HTTP 451（地区或资格限制）。'+(retry?'采集器计划于 '+retry+' 重试。':'')+'已有独立报价的标的显示 Bitget。'};
 }
 return {all,names,title:all?'合约行情采集已中断':'部分合约行情源不可用',detail:all?'接口可响应，但采集数据未通过时效或来源校验。旧盘口已停用；请查看数据健康中的最后上传时间。':'以下来源本轮不可用：'+names.join('、')+'。其他来源仍独立校验，缺失数据不会补造。'};
}
