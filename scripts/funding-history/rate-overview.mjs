const number=v=>v===null||v===undefined||v===''||!Number.isFinite(Number(v))?null:Number(v);
export function currentPairRates(asset,binance,venues,now=Date.now()){
 const p=binance?.premium?.find(p=>p.symbol===asset+'USDT'),f=binance?.funding?.find(f=>f.symbol===asset+'USDT'),x=venues?.xyz?.contexts?.['xyz:'+asset];
 const read=(rate,hours,at,next,kind)=>{const observedAt=number(at),rawRate=number(rate),h=number(hours);const fresh=rawRate!==null&&observedAt!==null&&observedAt>0&&observedAt<=now+5000&&now-observedAt<=150000;return {rate:fresh?rawRate:null,rawRate,hours:h!==null&&h>0?h:null,observedAt,nextAt:number(next),fresh,kind};};
 return {binance:read(p?.lastFundingRate,f?.fundingIntervalHours,p?.time,p?.nextFundingTime,'当前周期预估参考'),xyz:read(x?.funding,1,venues?.xyz?.observedAt,venues?.xyz?.observedAt?(Math.floor(venues.xyz.observedAt/3600000)+1)*3600000:null,'当前小时运行估计，时刻按规则推导')};
}
export function fundingRateOverview(matches,catalog,binance,venues,{days=7,desc=true,positiveOnly=false,now=Date.now()}={}){
 if(![7,30].includes(days))throw Error('Invalid annual comparison period');
 const cutoff=Math.max(0,...matches.flatMap(m=>(catalog?.assets?.[m.asset]?.fixedPairWindows??[]).map(r=>r.end??0)));
 const window=(asset,period)=>{const r=catalog?.assets?.[asset]?.fixedPairWindows?.find(r=>r.days===period),valid=r?.complete===true&&r.end===cutoff;return {raw:r??null,current:valid,apr:valid&&Number.isFinite(r.bestApr)?r.bestApr:null,binanceApr:valid&&Number.isFinite(r.binanceRate)?r.binanceRate*365/period:null,xyzApr:valid&&Number.isFinite(r.xyzRate)?r.xyzRate*365/period:null,difference:valid?r.difference:null};};
 const rows=matches.map(m=>({...m,week:window(m.asset,7),month:window(m.asset,30),rates:currentPairRates(m.asset,binance,venues,now)}));
 const value=r=>days===7?r.week.apr:r.month.apr;
 return {cutoff,rows:rows.filter(r=>!positiveOnly||(value(r)??0)>0).sort((a,b)=>{const x=value(a),y=value(b);return x==null?y==null?a.asset.localeCompare(b.asset):1:y==null?-1:(x-y)*(desc?-1:1)||a.asset.localeCompare(b.asset);})};
}
