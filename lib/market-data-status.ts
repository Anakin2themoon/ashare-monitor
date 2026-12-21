import type {Market,Snapshot} from './market-types';
import {DATA_POLICY} from '../scripts/data-policy.mjs';
export function marketDataStatus(m:Market,now:number,ttl:number){
 if(m.mapping!=='verified')return '映射待核';
 if(!m.bids.length||!m.asks.length)return '盘口缺失';
 if(!m.sourceTime)return '源时间缺失';
 if(m.sourceTime>now+5000)return '源时钟异常';
 if(now-m.sourceTime>ttl*1000)return '盘口过期';
 return m.status==='trading'?'有效快照':'交易状态受限';
}

export function fxHealth(fx: Snapshot['fx'], now: number) {
 if (!fx || !Number.isFinite(fx.bid) || !Number.isFinite(fx.ask) || fx.bid <= 0 || fx.ask < fx.bid) return '汇率缺失';
 const at = fx.referenceOnly ? fx.receivedAt : fx.sourceTime;
 if (!at || at > now) return fx.referenceOnly ? '接收时间待核' : '源时间待核';
 if (now - at > DATA_POLICY.fxTtlMs) return '汇率已过期';
 return fx.referenceOnly ? '仅估值 · 跨币种测算暂停' : '双边报价有效';
}
