import {DAY,settlement,watch} from './dividend-calendar.mjs';
import {MIN,projection,plan,costs} from './dividend.mjs';

const quantile=(values,p)=>{
 const a=[...values].sort((x,y)=>x-y),i=(a.length-1)*p;
 return a[Math.floor(i)]+(i%1)*(a[Math.ceil(i)]-a[Math.floor(i)]);
};
const date=t=>new Date(t).toISOString().slice(0,10);
const ishares=['EWY','EWT','EWZ','ARTY'];
const funds=[...ishares,'SMH','XLE'];
const schedule={
 EWY:['2027-12-14'],EWT:['2027-12-14'],
 EWZ:['2027-06-10','2027-12-14','2028-06-13'],ARTY:['2027-06-10','2027-12-14','2028-06-13'],
 XLE:['2026-12-21'],SMH:['2026-12-21']
};
export const sources={
 ishares:'https://www.ishares.com/us/literature/shareholder-letters/isharesandblackrocketfsdistributionschedule.pdf',
 XLE:'https://www.ssga.com/library-content/products/fund-data/etfs/us/distribution/SPDR_Dividend_Distribution_Schedule.pdf#page=3',
 SMH:'https://www.vaneck.com/us/en/vaneck-etfs-yearend-capital-gain-distributions-2026.pdf#page=3',
 AVGO:'https://www.sec.gov/Archives/edgar/data/1730168/000173016826000089/avgo-20261209.htm'
};
function history(k,events,now){
 const seen=new Set(),rows=[];
 for(const [ex,value,special] of events){
  if(settlement(ex)>now||value<=0||special&&k!=='BX')continue;
  if(ishares.includes(k)&&ex.slice(5,7)==='12'&&+ex.slice(-2)>24)continue;
  // Where the feed does not distinguish capital gains, exclude same-date splits.
  if(events.filter(e=>e[0]===ex).length>1||seen.has(ex))continue;
  seen.add(ex);rows.push({ex,value});
 }
 return rows.sort((a,b)=>b.ex.localeCompare(a.ex));
}
export function nextDividend(k,record,now){
 const unavailable=reason=>({k,reason,T:Infinity,ex:undefined,kind:undefined,known:false,source:undefined,at:0,sample:[],amounts:undefined});
 if(!watch.includes(k)||!record||record.at>now||now-record.at>=DAY)return unavailable('派息数据待更新');
 const next=record.events.filter(e=>settlement(e[0])>now).sort((a,b)=>a[0].localeCompare(b[0]));
 const prior=history(k,record.events,now);
 const announced=next[0]?.[0];
 const scheduled=schedule[k]?.find(ex=>settlement(ex)>now);
 const known=announced&&(!scheduled||announced<=scheduled);
 let ex=known?announced:scheduled;
 let kind=known?'派息记录':scheduled?'基金日历':'周期估算';
 if(!ex){
  if(funds.includes(k)||prior.length<5||k==='SKHY')return unavailable('缺少可靠周期');
  const gaps=prior.slice(1,6).map((p,i)=>(Date.parse(prior[i].ex)-Date.parse(p.ex))/DAY);
  if(gaps.some(n=>n<65||n>116))return unavailable('派息周期不稳');
  const center=Date.parse(prior[0].ex)+Math.round(quantile(gaps,.5))*DAY;
  ex=date(center);
  if(settlement(ex)<=now)return unavailable('估计日已过，待更新');
 }
 const T=settlement(ex);
 const sample=prior.filter(p=>!ishares.includes(k)||p.ex.slice(5,7)===ex.slice(5,7)).slice(0,['SMH'].includes(k)?3:k==='XLE'?4:5);
 let amounts,stepped=false;
 if(known){
  const sum=next.filter(e=>e[0]===ex).reduce((s,e)=>s+e[1],0);
  if(sum>0)amounts=[sum,sum,sum];
 }else if(sample.length>=3){
  const values=sample.map(r=>r.value);
  amounts=[.25,.5,.75].map(p=>quantile(values,p));
  // A fixed quarterly dividend stays at its new level after a raise. A median would
  // keep quoting the old amount for two more quarters.
  stepped=!funds.includes(k)&&new Set(values).size<=2;
  if(stepped)amounts=[Math.min(amounts[0],values[0]),values[0],Math.max(amounts[2],values[0])];
 }
 if(k==='AVGO'&&known&&ex==='2026-12-21'&&amounts?.[1]===.72)kind='公司公告';
 const source=ishares.includes(k)?sources.ishares:kind==='公司公告'||!known?sources[k]:undefined;
 return {k,ex,T,kind,source,at:record.at,known:!!known,stepped,sample,amounts,reason:amounts?null:'金额样本不足'};
}
export function calendarList(records,now){
 return watch.map(k=>nextDividend(k,records?.[k],now)).sort((a,b)=>a.T-b.T);
}
// All amounts are scenarios for the special payment, never a promise of settlement.
export function compare(event,row,now,o,gap,carry){
 if(event.reason||!event.amounts)return {reason:event.reason||'无派息估计'};
 const {T,amounts}=event;
 if(now>=T-30*MIN)return {reason:now>=T?'已过结算':'只减仓 · 禁开'};
 if(![gap,carry].every(Number.isFinite))return {reason:'请补齐退出基差和普通费'};
 const sides=[];
 for(const dir of [1,-1]){
  const live=projection(row,now,o,dir);
  if(!live.B)return {reason:live.reason};
  const sim=plan(live,o,dir,T,now,amounts[1],gap,carry);
  if(sim.unit==null)return {reason:sim.reason};
  const cost=costs(live.B,live.X,sim.price,live.exitX,o);
  const nets=amounts.map(d=>sim.unit+dir*(d-amounts[1]));
  const worst=Math.min(...nets);
  const slope=dir+(o.bFee+o.slip)/10000;
  const trigger=live.entry+(worst-o.threshold)/slope;
  const target=sim.breakEven+o.threshold/(dir-(o.bFee+o.slip)/10000);
  sides.push({...sim,unit:sim.unit,dir,entry:live.entry,B:live.B,X:live.X,exitX:live.exitX,cost,nets,target,
   maxGap:sim.limit-live.X*o.fx,change:dir*(gap-live.entry),funding:dir*carry,cash:dir*amounts[1],
   trigger,slope,worst,without:sim.unit-dir*amounts[1]});
 }
 const best=sides[0].worst>=sides[1].worst?sides[0]:sides[1];
 const passes=best.worst>=o.threshold&&best.worst>0;
 const reason=!passes?'未达门槛':now<T-46*MIN?'等待观察窗口':'待核币安结算与双边状态';
 return {sides,best,passes,reason};
}
