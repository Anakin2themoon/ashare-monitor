import {historyUniverse,registeredHistoryIdentity} from './universe.mjs';
export function commonReturnAssets(binance,venues,catalog,names={},now=Date.now()){
 for(const at of [binance?.collectedAt,binance?.metaAt,venues?.collectedAt,venues?.xyz?.observedAt])if(!Number.isFinite(at)||at>now+5000||now-at>180000)throw Error('平台共有标的目录缺失或过期');
 const all=historyUniverse(binance,venues).filter(registeredHistoryIdentity),rows=[];
 for(const a of all.filter(s=>s.venue==='Binance')){
  const b=all.find(s=>s.asset===a.asset&&s.venue==='trade.xyz');if(!b)continue;
  const spec=binance.info.symbols.find(s=>s.symbol===a.symbol),xyz=venues.xyz.specs.find(s=>s.name===b.symbol);
  if(spec.status!=='TRADING'||xyz.isDelisted)continue;
  rows.push({asset:a.asset,name:names[a.asset]??a.asset,binanceSymbol:a.symbol,xyzSymbol:b.symbol,historyAvailable:!!catalog?.assets?.[a.asset]?.Binance&&!!catalog?.assets?.[a.asset]?.['trade.xyz']});
 }
 return rows.sort((a,b)=>a.asset==='CXMT'?-1:b.asset==='CXMT'?1:a.asset==='UNITREE'?-1:b.asset==='UNITREE'?1:a.asset.localeCompare(b.asset));
}
export function selectedCommonAsset(rows,requested){return rows.find(r=>r.asset===requested)?.asset??rows[0]?.asset??'';}

export function fundingDirectory(binance,venues,catalog,names={},now=Date.now()){
 try{return {rows:commonReturnAssets(binance,venues,catalog,names,now),archived:false};}
 catch{
  const rows=Object.entries(catalog?.assets??{}).filter(([asset,entry])=>
   entry?.Binance && entry?.['trade.xyz'] &&
   registeredHistoryIdentity({asset,venue:'Binance',symbol:asset+'USDT',quote:'USDT'}) &&
   registeredHistoryIdentity({asset,venue:'trade.xyz',symbol:'xyz:'+asset,quote:'USDC'})
  ).map(([asset])=>({asset,name:names[asset]??asset,binanceSymbol:asset+'USDT',xyzSymbol:'xyz:'+asset,historyAvailable:true}));
  return {rows,archived:true};
 }
}
