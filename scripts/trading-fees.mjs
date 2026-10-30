// Public tier-zero scenarios, not a signed account commission query.
export const FEE_EVIDENCE={binance:'https://www.binance.com/en/fee/futureFee',binanceTradfi:'https://www.binance.com/en/fee/tradFiFee',gate:'https://www.gate.com/zh-tw/announcements/article/50390',xyz:'https://hyperliquid.gitbook.io/hyperliquid-docs/trading/fees',lighter:'https://docs.lighter.xyz/trading/trading-fees',bitget:'https://www.bitget.com/asia/support/articles/12560603847596'};
const valid=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=.1;
export function xyzTradingFee(spec){
 // Old compact catalogs dropped these fields. Never guess a growth discount without live metadata.
 const raw=spec?.deployerFeeScale;if(raw===null||raw===undefined||raw==='')return null;
 const scale=Number(raw),growth=spec.growthMode==='enabled';
 if(!Number.isFinite(scale)||scale<0||scale>3||growth&&scale>1||spec.growthMode!==undefined&&!['enabled','disabled'].includes(spec.growthMode))return null;
 const multiplier=scale<1?1+scale:2*scale,factor=multiplier*(growth?.1:1);
 return {taker:.00045*factor,maker:.00015*factor,note:`HIP-3 Tier 0；${growth?'growth mode开启':'标准模式'}；deployerFeeScale=${scale}；未计质押/推荐/VIP折扣或额外builder费`,evidence:FEE_EVIDENCE.xyz};
}
export function tradingFee(m,fallback=.0009){
 if(valid(m.fee))return {rate:m.fee,estimated:false,note:m.feeNote??(m.venue==='Gate'?'公开合约目录费率；点卡与账户VIP费率未核':m.venue==='Lighter'?'公开目录；以Standard普通订单情景估算，账户类型未核':'公开合约目录；账户费率未核'),evidence:m.feeEvidence??({Gate:FEE_EVIDENCE.gate,Bitget:FEE_EVIDENCE.bitget,Lighter:FEE_EVIDENCE.lighter,'trade.xyz':FEE_EVIDENCE.xyz}[m.venue]??null)};
 if(m.venue==='Binance')return valid(fallback)&&Math.abs(fallback-.0009)>1e-12?{rate:fallback,estimated:true,note:'用户设置的未知费率估计，未取得账户费率',evidence:null}:{rate:.0005,estimated:true,note:'标准USDT-M非优惠费率参照；TradFi专属优惠及账户费率待核，未使用已过期促销',evidence:FEE_EVIDENCE.binance};
 return {rate:valid(fallback)?fallback:.0009,estimated:true,note:'缺少费率，使用保守设置估计；并非账户实收手续费',evidence:null};
}
export function positionFeeAudit(p){
 const legs=p.legs.map(l=>{const openFee=l.notional*l.feeRate,estimatedCloseFee=l.qty*l.lastPrice*l.lastFX*l.feeRate;return {venue:l.venue,side:l.side,rate:l.feeRate,notional:l.notional,openFee,estimatedCloseFee,note:l.feeNote??'旧版入场费率快照，账户费率未核'};});
 const openFees=legs.reduce((n,l)=>n+l.openFee,0),closeFees=p.status==='CLOSED'?p.fees-openFees:0,estimatedCloseFees=p.status==='OPEN'?legs.reduce((n,l)=>n+l.estimatedCloseFee,0):0;
 return {legs,openFees,closeFees,debitedFees:p.fees,estimatedCloseFees,roundTripScenario:p.fees+estimatedCloseFees};
}
