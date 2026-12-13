const sum = a => a.reduce((s,x)=>s+x,0);
const mean = a => sum(a)/a.length;
const sd = a => {const avg=mean(a);return Math.sqrt(sum(a.map(x=>(x-avg)**2))/(a.length-1));};
const clamp = (x,lo,hi)=>Math.max(lo,Math.min(hi,x));
const month = day=>day.date.slice(0,7);
const need = (ok,msg)=>{if(!ok)throw Error(msg);};
const positive = x=>Number.isFinite(x)&&x>0;

export function project(raw){
 if(raw.length===1)return [.5];
 if(!raw.length)return [];
 // Project a scaled ADV vector onto the capped simplex. Scaling is the
 // multiplier of the quadratic concentration constraint in the KKT system.
 function simplex(scale){
  let lo=-1,hi=1;
  for(let k=0;k<55;k++){
   const shift=(lo+hi)/2;
   if(sum(raw.map(x=>clamp(x*scale-shift,0,.5)))>1)lo=shift;else hi=shift;
  }
  return raw.map(x=>clamp(x*scale-(lo+hi)/2,0,.5));
 }
 const limit=1/Math.min(raw.length,3),risk=w=>sum(w.map(x=>x*x));
 if(raw.length<=3)return raw.map(()=>1/raw.length);
 const w=simplex(1);if(risk(w)<=limit)return w;
 let lo=0,hi=1;
 for(let k=0;k<55;k++){const m=(lo+hi)/2;if(risk(simplex(m))>limit)hi=m;else lo=m;}
 return simplex(lo);
}

export function basket(days,{skipRecentMonth=false}={}){
 const months=[...new Set(days.map(month))].slice(-12);
 need(months.length===12,'缺少十二个完整自然月');
 const window=days.filter(d=>months.includes(month(d))),last=window.at(-1);
 const slices=n=>window.filter(d=>month(d)>=months.at(-n));
 const six=slices(6),three=slices(3),one=slices(1);
 const growth=a=>a.reduce((v,r)=>v*(1+r),1);
 const q6=six.map(d=>d.qqqReturn),q12=window.map(d=>d.qqqReturn);
 // Only the momentum numerator skips a month. Risk, liquidity and membership
 // still use all data available at the signal close.
 const momentumGrowth=returns=>growth(skipRecentMonth?returns.slice(0,-one.length):returns);
 const qGrowth6=momentumGrowth(q6),qGrowth12=momentumGrowth(q12);
 const excluded=[], ranked=[];
 for(const id of last.members){
  const bars=window.map(d=>d.bars[id]);
  if(bars.some(b=>!b||!Number.isFinite(b.ret)||b.ret<=-1||!positive(b.close)||!positive(b.high)||b.high<b.close||!Number.isFinite(b.volume)||b.volume<0)){excluded.push(id);continue;}
  const r12=bars.map(b=>b.ret),r6=r12.slice(-six.length);
  const vol6=sd(r6)*Math.sqrt(252),vol12=sd(r12)*Math.sqrt(252);
  if(!(vol6+vol12>0)){excluded.push(id);continue;}
  const a6=momentumGrowth(r6)-qGrowth6,a12=momentumGrowth(r12)-qGrowth12;
  let index=1,peak=0;
  for(const b of bars.slice(-three.length)){index*=1+b.ret;peak=Math.max(peak,index*b.high/b.close);}
  const monthly=months.map(m=>mean(window.filter(d=>month(d)===m).map(d=>d.bars[id].close*d.bars[id].volume))).sort((a,b)=>a-b);
  const adv=(monthly[5]+monthly[6])/2;
  const avgQ=mean(q6),varQ=sum(q6.map(x=>(x-avgQ)**2));
  need(varQ>0,'QQQ 波动数据无效');
  const avgStock=mean(r6);const beta=sum(r6.map((r,i)=>(r-avgStock)*(q6[i]-avgQ)))/varQ;
  ranked.push({id,issuer:last.bars[id].issuer,ticker:last.bars[id].ticker,a6,a12,vol6,vol12,score:(a6+a12)/(vol6+vol12),dd:1-index/peak,adv,beta});
 }
 ranked.sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id));ranked.forEach((r,i)=>r.rank=i+1);
 const issuers=new Set(),top=[];
 for(const row of [...ranked.filter(r=>r.dd<=.125),...ranked.filter(r=>r.dd>.125)]){
  if(!issuers.has(row.issuer)){top.push(row);issuers.add(row.issuer);}
  if(top.length===10)break;
 }
 const total=sum(top.map(r=>r.adv));
 const survivors=top.filter(r=>{r.raw=total?r.adv/total:0;return r.raw>=.05&&(r.rank<=20||r.raw<=1/top.length);});
 const weights=project(survivors.map(r=>r.adv/sum(survivors.map(v=>v.adv))));
 survivors.forEach((r,i)=>r.weight=weights[i]);
 const downside=top.length?Math.sqrt(252*mean(one.map(d=>Math.min(0,mean(top.map(r=>d.bars[r.id].ret)))**2))):null;
 return {date:last.date,top,survivors,excluded,downside};
}
