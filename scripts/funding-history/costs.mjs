import {DATA_POLICY} from '../data-policy.mjs';
import {makerTradingFee} from '../trading-fees.mjs';
const valid=n=>typeof n==='number'&&Number.isFinite(n);
export function historyCostIssue(long,short,settings,now=Date.now()){
 if(!long||!short)return '当前市场快照缺少一腿';
 if(long.asset!==short.asset||long.venue===short.venue)return '双腿证券或平台身份不匹配';
 if(long.mapping!=='verified'||short.mapping!=='verified')return '证券映射待核';
 if(long.status!=='trading'||short.status!=='trading')return '当前交易状态不满足';
 const ttl=Math.min(settings.ttlSeconds*1000,DATA_POLICY.quoteTtlMs);
 if(!valid(ttl)||ttl<=0||[settings.residualBps,settings.exitBps,settings.bufferBps].some(x=>!valid(x)||x<0))return '成本参数无效';
 for(const m of [long,short]){
  if(!['USDC','USDT'].includes(m.quote))return '报价币种未支持';
  if(!valid(m.sourceTime)||now-m.sourceTime>ttl||m.sourceTime>now+3000)return '当前盘口缺少时间或已过期';
  const bid=m.bids?.[0]?.price,ask=m.asks?.[0]?.price;
  if(!valid(bid)||!valid(ask)||bid<=0||ask<bid)return '当前双边盘口缺失或无效';
 }
 if(Math.abs(long.sourceTime-short.sourceTime)>5000)return '双腿盘口时间差超过5秒，待同步报价';
 return null;
}
export function historyMakerCosts(long,short,settings,now=Date.now()){
 const issue=historyCostIssue(long,short,settings,now);if(issue)return null;
 const legs=[long,short].map(m=>{const f=makerTradingFee(m);return {venue:m.venue,rate:f.rate,note:f.note,fee:10000*f.rate};});
 const fees=legs.reduce((s,l)=>s+l.fee,0),reserve=5000*(settings.residualBps+settings.exitBps+settings.bufferBps)/10000;
 return {fees,reserve,total:fees+reserve,legs,basis:'四笔post-only限价均成交、每笔5000原币名义情景；不赚取盘口价差，不代表成交保证或历史实付成本'};
}
// An unchanged-top-of-book round trip, not an execution guarantee. Each leg
// opens at 5000 native quote units; cross-currency totals assume 1:1 parity.
export function historyCosts(long,short,settings,now=Date.now()){
 if(!long||!short||long.asset!==short.asset||long.venue===short.venue||long.status!=='trading'||short.status!=='trading'||!valid(long.sourceTime)||!valid(short.sourceTime)||Math.abs(long.sourceTime-short.sourceTime)>5000)return null;
 const ttl=Math.min(settings.ttlSeconds*1000,DATA_POLICY.quoteTtlMs);
 if(!valid(ttl)||ttl<=0||[settings.residualBps,settings.exitBps,settings.bufferBps].some(x=>!valid(x)||x<0))return null;
 const legs=[];
 for(const [side,m] of [['long',long],['short',short]]){
  const bid=m.bids?.[0]?.price,ask=m.asks?.[0]?.price;
  if(m.mapping!=='verified'||!['USDC','USDT'].includes(m.quote)||!valid(m.fee)||m.fee<0||m.fee>.1||!valid(bid)||!valid(ask)||bid<=0||ask<bid||!valid(m.sourceTime)||now-m.sourceTime>ttl||m.sourceTime>now+3000)return null;
  const openPrice=side==='long'?ask:bid,closePrice=side==='long'?bid:ask,quantity=5000/openPrice,closeNotional=quantity*closePrice;
  legs.push({side,venue:m.venue,quote:m.quote,bid,ask,sourceTime:m.sourceTime,quantity,openNotional:5000,closeNotional,openFee:5000*m.fee,closeFee:closeNotional*m.fee,spread:side==='long'?5000-closeNotional:closeNotional-5000});
 }
 const fees=legs.reduce((sum,l)=>sum+l.openFee+l.closeFee,0),spread=legs.reduce((sum,l)=>sum+l.spread,0),reserve=5000*(settings.residualBps+settings.exitBps+settings.bufferBps)/10000;
 return {fees,spread,reserve,total:fees+spread+reserve,legs,currencyAssumption:long.quote===short.quote?long.quote:'USDC/USDT=1:1原币等值情景',basis:'当前盘口不变的开平成本情景；每腿5000原币名义，未模拟深度或数量步长'};
}
