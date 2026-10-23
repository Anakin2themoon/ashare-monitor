import type {Market} from './market-types';
export function marketDataStatus(m:Market,now:number,ttl:number){
 if(m.mapping!=='verified')return '映射待核';
 if(!m.bids.length||!m.asks.length)return '盘口缺失';
 if(!m.sourceTime)return '源时间缺失';
 if(m.sourceTime>now+5000)return '源时钟异常';
 if(now-m.sourceTime>ttl*1000)return '盘口过期';
 return m.status==='trading'?'有效快照':'交易状态受限';
}
