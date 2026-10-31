import type {Market,Snapshot} from './market-types.ts';
export const CAPACITY_POLICY={version:1,participation:.25,impactBps:10,maxSpreadBps:25,volumeParticipation:.001,ttlMs:150000};
const positive=(v:number|null|undefined):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>0;
const fresh=(at:number|null|undefined,now:number)=>positive(at)&&at<=now+5000&&now-at<=CAPACITY_POLICY.ttlMs;
export function capacityLevels(m:Market,buy:boolean){const rows=buy?m.asks:m.bids,top=rows[0]?.price;if(!positive(top))return [];return rows.filter(x=>positive(x.price)&&positive(x.shares)&&(buy?x.price<=top*(1+CAPACITY_POLICY.impactBps/10000):x.price>=top*(1-CAPACITY_POLICY.impactBps/10000))).map(x=>({...x,shares:x.shares*CAPACITY_POLICY.participation}));}
export function marketCapacity(m:Market,snap:Snapshot,side:'LONG'|'SHORT',budget:number,now:number,options:{limit?:boolean;reservedShares?:number}={}){
 const reasons:string[]=[],p=CAPACITY_POLICY;
 const validSide=(rows:Market['bids'],bid:boolean)=>rows.length>0&&rows.every((x,i)=>positive(x.price)&&positive(x.shares)&&(i===0||(bid?x.price<rows[i-1].price:x.price>rows[i-1].price)));
 const bookValid=validSide(m.bids,true)&&validSide(m.asks,false)&&m.bids[0].price<m.asks[0].price;
 if(!bookValid)reasons.push('订单簿缺失、无序、重复价位或交叉');
 if(!fresh(m.sourceTime,now))reasons.push('容量盘口过期/缺少源时间');
 if(m.mapping!=='verified'||m.status!=='trading')reasons.push('容量证券映射/交易状态未通过');
 const quoteFX=m.quote==='USDT'?{bid:1,ask:1}:snap.fx&&fresh(snap.fx.sourceTime,now)&&positive(snap.fx.bid)&&positive(snap.fx.ask)&&snap.fx.bid<=snap.fx.ask?{bid:snap.fx.bid,ask:snap.fx.ask}:null;
 if(!quoteFX)reasons.push('容量换汇缺失/过期');
 const bid=m.bids[0]?.price,ask=m.asks[0]?.price,spreadBps=bookValid?(ask/bid-1)*10000:null;
 if(spreadBps!==null&&spreadBps>p.maxSpreadBps)reasons.push('盘口价差超过25bps');
 const band=(bps:number)=>{
  const bids=bookValid?m.bids.filter(x=>x.price>=bid*(1-bps/10000)):[],asks=bookValid?m.asks.filter(x=>x.price<=ask*(1+bps/10000)):[];
  return {bps,bidShares:bids.reduce((n,x)=>n+x.shares,0),askShares:asks.reduce((n,x)=>n+x.shares,0),bidU:quoteFX?bids.reduce((n,x)=>n+x.price*x.shares*quoteFX.bid,0):null,askU:quoteFX?asks.reduce((n,x)=>n+x.price*x.shares*quoteFX.ask,0):null};
 };
 const bands=[5,10,25].map(band),selected=bands[1],bidShares=selected.bidShares*p.participation,askShares=selected.askShares*p.participation;
 const entryPrice=options.limit?(side==='LONG'?bid:ask):(side==='LONG'?ask:bid),entryFX=quoteFX?(side==='LONG'?quoteFX.ask:quoteFX.bid):null;
 const activity=m.activity,activityValid=!!activity&&activity.quote===m.quote&&Number.isFinite(activity.notional)&&activity.notional>=0&&fresh(activity.observedAt,now)&&['rolling24h','venue-day'].includes(activity.window)&&!!activity.source;
 const activityU=activityValid&&quoteFX?activity!.notional*Math.min(quoteFX.ask,quoteFX.bid):null;
 if(!activityValid)reasons.push('合约成交额缺失、口径未核或过期');
 const qtyLimit=options.limit?(m.limitMaxShares??m.maxShares):m.maxShares;
 if(qtyLimit==null||!Number.isFinite(qtyLimit)||qtyLimit<0)reasons.push('单笔数量上限待核');
 const basis=positive(entryPrice)&&positive(entryFX)?entryPrice*entryFX:null,bookShares=Math.min(bidShares,askShares),volumeShares=basis&&activityU!==null?activityU*p.volumeParticipation/basis:0;
 const constraints=[{name:'买盘10bps内25%深度',shares:bidShares},{name:'卖盘10bps内25%深度',shares:askShares},{name:'成交额0.1%参与上限',shares:volumeShares},{name:'单笔数量上限',shares:qtyLimit??0}];
 const bottleneck=constraints.reduce((a,b)=>b.shares<a.shares?b:a),reserved=options.reservedShares??0;
 if(!Number.isFinite(reserved)||reserved<0)reasons.push('已占用容量无效');
 const step=m.quantityStep;const raw=Math.max(0,Math.min(bookShares,volumeShares,qtyLimit??0)-(Number.isFinite(reserved)?reserved:0));
 const maxShares=positive(step)?Math.floor((raw+1e-10)/step)*step:0;
 if(!positive(step))reasons.push('容量数量步长待核');
 const rawMaxU=basis?maxShares*basis:null;
 if(!positive(budget))reasons.push('容量目标金额无效');
 const targetShares=basis&&positive(step)?Math.floor((budget/basis+1e-10)/step)*step:0;
 if(targetShares<=0||targetShares>maxShares+1e-9)reasons.push('目标金额超过保守可用容量');
 if(targetShares<(m.minShares??0)||positive(entryPrice)&&targetShares*entryPrice<(m.minNotional??0))reasons.push('容量目标不满足最小下单要求');
 const impact=(buy:boolean)=>{let rest=targetShares,value=0;const rows=buy?m.asks:m.bids;for(const x of rows){const take=Math.min(rest,x.shares*p.participation);value+=take*x.price;rest-=take;if(rest<=1e-9)break;}return targetShares>0&&rest<=1e-9?Math.abs(value/targetShares/(buy?ask:bid)-1)*10000:null;};
 const entryImpactBps=bookValid?impact(side==='LONG'):null,exitImpactBps=bookValid?impact(side!=='LONG'):null;
 if(entryImpactBps===null||exitImpactBps===null)reasons.push('25%可见深度不足以支持开仓及反向退出');
 if((entryImpactBps??Infinity)>p.impactBps||(exitImpactBps??Infinity)>p.impactBps)reasons.push('目标金额开仓/退出冲击超过10bps');
 const invalid=reasons.some(r=>/缺失|过期|待核|无序|无效|未通过|未核/.test(r));
 return {marketId:m.id,budget,targetShares,maxShares,reservedShares:reserved,levels:{bid:m.bids.length,ask:m.asks.length},bookValid,bands,spreadBps,entryImpactBps,exitImpactBps,activity:activityValid?activity:null,activityU,volumeParticipation:activityU!==null&&activityU>0?budget/activityU:null,rawMaxU,maxU:invalid?null:rawMaxU,bottleneck:bottleneck.name,eligible:reasons.length===0,reasons:[...new Set(reasons)],policy:p};
}
