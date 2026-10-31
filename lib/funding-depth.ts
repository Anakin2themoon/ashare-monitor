import type {Market,Snapshot,Level} from './market-types.ts';
const good=(x:unknown):x is number=>typeof x==='number'&&Number.isFinite(x)&&x>0;
export function fundingDepth(m:Market,snap:Snapshot,now:number,budget=5000){
 const b=m.researchBook??{bids:m.bids,asks:m.asks,sourceAt:m.sourceTime??0,source:'现有可见盘口',timeVerified:true};
 const validSide=(r:Level[],bid:boolean)=>r.length>0&&r.every((x,i)=>good(x.price)&&good(x.shares)&&(!i||(bid?x.price<r[i-1].price:x.price>r[i-1].price)));
 const valid=validSide(b.bids,true)&&validSide(b.asks,false)&&b.bids[0].price<b.asks[0].price;
 const fresh=good(b.sourceAt)&&now-b.sourceAt<=150000&&b.sourceAt<=now+5000;
 const mid=valid?(b.bids[0].price+b.asks[0].price)/2:null;
 const fx=m.quote==='USDT'?1:snap.fx&&good(snap.fx.bid)&&good(snap.fx.ask)&&snap.fx.bid<=snap.fx.ask&&good(snap.fx.sourceTime)&&now-snap.fx.sourceTime<=150000&&snap.fx.sourceTime<=now+5000?Math.min(snap.fx.bid,snap.fx.ask):null;
 const observable=valid&&fresh&&m.mapping==='verified'&&m.status==='trading';
 const trusted=observable&&b.timeVerified!==false;
 const side=(buy:boolean)=>{
  const rows=buy?b.asks:b.bids,within=mid?rows.filter(x=>buy?x.price<=mid*1.005:x.price>=mid*.995):[];
  const covered=!!mid&&rows.some(x=>buy?x.price>mid*1.005:x.price<mid*.995);
  const shares=observable?within.reduce((n,l)=>n+l.shares,0):null;
  const native=observable?within.reduce((n,l)=>n+l.price*l.shares,0):null;
  const sideFX=fx===null?null:m.quote==='USDT'?1:buy?snap.fx!.ask:snap.fx!.bid;
  const amountU=native!==null&&sideFX?native*sideFX:null;
  let remaining=sideFX?budget/sideFX:Infinity,qty=0,value=0;
  for(const l of within){const take=Math.min(l.shares,remaining/l.price);qty+=take;value+=take*l.price;remaining-=take*l.price;if(remaining<1e-7)break;}
  const targetCovered=trusted&&fx!==null&&remaining<1e-7&&qty>0;
  const vwap=targetCovered?value/qty:null,slippage=vwap!==null&&mid?(buy?vwap/mid-1:1-vwap/mid):null;
  return {shares,native,amountU,covered,lowerBound:!covered,targetCovered,vwap,slippage,targetShares:targetCovered?qty:null};
 };
 const oi=m.openInterest,oiFresh=oi&&now-oi.observedAt<=150000&&oi.observedAt<=now+5000;
 const oiU=oiFresh&&good(oi.shares)&&good(m.mark)&&fx?oi.shares*m.mark*fx:null;
 return {buy:side(true),sell:side(false),mid,fx,valid,fresh,trusted,sourceAt:b.sourceAt,source:b.source,levels:{bid:b.bids.length,ask:b.asks.length},oiU,oiShare:oiU?budget/oiU:null,oi:oiFresh?oi:null,reasons:[...(b.timeVerified===false?['上游未返回盘口源时间，仅接收时刻参考']:[]),...(!valid?['盘口缺失/无序/交叉']:[]),...(!fresh?['盘口过期']:[]),...(m.mapping!=='verified'?['证券映射待核']:[]),...(m.status!=='trading'?['交易状态未通过']:[]),...(fx===null?['U换算待核']:[])]};
}
export function fundingPairDepth(long:Market,short:Market,snap:Snapshot,now:number){
 const l=fundingDepth(long,snap,now),s=fundingDepth(short,snap,now);
 const min=(v:(number|null)[])=>v.every(x=>x!==null)?Math.min(...v as number[]):null;
 return {long:l,short:s,entry:min([l.buy.amountU,s.sell.amountU]),exit:min([l.sell.amountU,s.buy.amountU]),entryLowerBound:l.buy.lowerBound||s.sell.lowerBound,exitLowerBound:l.sell.lowerBound||s.buy.lowerBound,commonShares:min([l.buy.shares,l.sell.shares,s.buy.shares,s.sell.shares]),synchronized:l.trusted&&s.trusted&&Math.abs(l.sourceAt-s.sourceAt)<=5000};
}
