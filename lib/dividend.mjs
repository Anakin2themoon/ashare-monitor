import {watch,validCalendar} from './dividend-calendar.mjs';
export const MIN=60000;
export const defaults={qty:10,bFee:4,xFee:0.9,slip:2,fx:1,threshold:0.5};
export const symbols=['EWY','EWT','EWZ','ARTY','COST','SKHY','BX'];
export const estimates={EWY:[12.462,16.0816],EWT:[6.7098,7.4519],ARTY:[7.8158,7.477]};
export const announced=Date.parse('2026-12-14T13:03Z'),revised=Date.parse('2026-12-15T00:00Z');
export const valid=o=>Object.keys(defaults).every(k=>Number.isFinite(o[k])&&o[k]>=0)&&o.qty>0&&o.fx>0&&Math.max(o.bFee,o.xFee,o.slip)<5000;
export const estimateAt=(ticker,time)=>time>=announced?estimates[ticker]?.[time>=revised?1:0]??null:null;
export function costs(b0,x0,b1,x1,o){
 return ((b0+b1)*(o.bFee+o.slip)+(x0+x1)*o.fx*(o.xFee+o.slip))/10000;
}
export function series(d,fx){
 const other=new Map(d.x.map(row=>[row[0],row]));
 return d.b.map(([at,b,volume,trades])=>{
  const x=other.get(at);
  const active=x&&x[1]>0&&x[2]>0&&x[3]>0&&b>0&&volume>0&&trades>0;
  return {at,b,x:x?.[1],vol:active?Math.min(volume,x[2]):0,gap:active?b-x[1]*fx:null};
 });
}
export function replay(d,points,entry,exit,o){
 if(!valid(o))return {reason:'参数无效'};
 if(!d.x.length)return {reason:'XYZ 无对应合约数据'};
 if(!(entry<exit))return {reason:'退出须晚于入场'};
 const a=points.find(p=>p.at===entry),b=points.find(p=>p.at===exit);
 const span=d.step*MIN,T=d.special;
 if(!a||!b)return {reason:'缺同步 K 线'};
 if(entry<T+MIN&&entry+span>T-30*MIN)return {reason:'只减仓 · 禁开'};
 if(a.gap==null||b.gap==null)return {reason:'零成交或缺价'};
 const start=entry+span-1,end=exit+span-1;
 const inside=([t])=>t>start&&t<=end;
 const special=d.bf.filter(e=>inside(e)&&e[3]==='Special');
 const regular=d.bf.filter(e=>inside(e)&&e[3]==='Regular');
 const xyz=d.xf.filter(inside);
 const crossed=start<T&&end>=T;
 if(special.length!==Number(crossed)||special.some(([t])=>Math.abs(t-T)>5000))return {reason:'特殊费未核实'};
 // Restrict coverage to the hourly grid for each archived US dividend window.
 for(let t=Math.ceil(start/3600000)*3600000;t<=end;t+=3600000){
  const atHour=([ts])=>ts>=t&&ts<t+MIN;
  if(xyz.filter(atHour).length!==1)return {reason:'XYZ 资金费缺口'};
  if((t>=T-4*3600000&&t<=T||t%28800000===0)&&regular.filter(atHour).length!==1)return {reason:'Binance 资金费缺口'};
 }
 const sp=special.reduce((s,[,rate,mark])=>s-rate*mark,0);
 let ordinary=regular.reduce((s,[,rate,mark])=>s-rate*mark,0);
 for(const [ts,rate] of xyz){
  const oracle=d.i[Math.floor(ts/MIN)*MIN-MIN];
  if(!(oracle>0))return {reason:'预言机代理缺失'};
  ordinary+=rate*oracle*o.fx;
 }
 const cost=costs(a.b,a.x,b.b,b.x,o),change=b.gap-a.gap;
 const gross=change+sp+ordinary;
 if(!Number.isFinite(gross))return {reason:'结算异常'};
 const volume=Math.min(a.vol,b.vol);
 return {reason:null,sp,ordinary,cost,change,up:gross-cost,down:-gross-cost,volume,thin:volume<o.qty,entry:a.gap,exit:b.gap};
}
export function windows(d,ticker){
 const T=d.special,m=MIN,step=d.step;
 if(step===1)return [
  [ticker==='EWZ'?'早段':'首估后',-716,5],[ticker==='EWZ'?'T−61':'修订前',-61,5],[ticker==='EWZ'?'T−45':'修订后',-45,5],['只减仓',-1,5],['结算分钟',0,5],
  ['恢复开仓',1,5],['延后 1 分',2,5],['延后 2 分',3,5],
 ].map(([label,a,b])=>({label,entry:T+a*m,exit:T+b*m}));
 return [['早段',-360],['结算前',-120],['临近限制',-60],['限制检验',-step],['恢复后',step]].map(([label,a])=>({label,entry:T+a*m,exit:T+(step===60?60:step*2)*m})).filter(w=>w.entry<w.exit);
}
// A rule fixed before the next bar. Execution price and later funding are never signal inputs.
export function decision(ticker,d,points,offset,o){
 if(![-716,-46,1].includes(offset))return {reason:'非观察时点'};
 const signal=d.special+offset*MIN;
 const p=points.find(v=>v.at===signal);
 if(d.step!==1||!p||p.gap==null||p.vol<o.qty||!valid(o))return {reason:'信号量价不足'};
 const dividend=offset<0?estimateAt(ticker,signal+MIN-1):0;
 if(dividend==null)return {reason:'缺当时公告'};
 const entry=signal+MIN,exit=d.special+5*MIN;
 if(entry<d.special+MIN&&entry>=d.special-30*MIN)return {reason:'只减仓'};
 const edge=dividend-p.gap,dir=edge>=0?1:-1;
 const expected=Math.abs(edge)-costs(p.b,p.x,p.x*o.fx,p.x,o);
 if(expected<o.threshold)return {reason:'未达门槛',expected};
 const result=replay(d,points,entry,exit,o);
 return {signal,entry,exit,dir,dividend,expected,result,reason:result.reason??(result.thin?'量不足 · 不计结果':null)};
}
export function vwap(levels,qty){
 let total=0,left=qty;
 for(const [price,size] of levels){
  if(!Number.isFinite(price)||!Number.isFinite(size)||price<=0||size<=0)return null;
  const take=Math.min(size,left);
  total+=take*price;left-=take;
  if(left<=1e-9)return total/qty;
 }
 return null;
}
export function bookIssue(book,now){
 if(!book||book.error)return book?.error??'等待快照';
 if(!book.trading)return '交易状态待核';
 const {b,x}=book;
 for(const side of [b,x]){
  if(!Number.isSafeInteger(side?.at)||side.at>now||now-side.at>90000)return '源时间异常或过期';
  if(!(side.bids?.[0]?.[0]>0&&side.asks?.[0]?.[0]>side.bids[0][0]))return '盘口异常';
 }
 if(Math.abs(b.at-x.at)>5000)return '双边时差超过 5 秒';
 return null;
}
export function projection(book,now,o,dir){
 const issue=bookIssue(book,now);
 if(issue||!valid(o))return {reason:issue??'参数无效'};
 const {b,x,minutes}=book;
 const prices=[b.asks,b.bids,x.asks,x.bids].map(levels=>vwap(levels,o.qty));
 if(prices.some(p=>p==null))return {reason:'目标数量深度不足'};
 const [ba,bb,xa,xb]=prices;
 const B=dir===1?ba:bb,X=dir===1?xb:xa;
 if(o.qty<book.min||o.qty>book.max||o.qty*B<book.notional||o.qty*X<10||
    [book.step,book.xyzStep].some(z=>!(z>0)||Math.abs(o.qty/z-Math.round(o.qty/z))>1e-6))return {reason:'数量步长或名义限制'};
 const current=(ba+bb-(xa+xb)*o.fx)/2;
 const anchor=Math.min(b.at,x.at);
 const points=minutes.filter(([t])=>t+MIN<=anchor).map(([at,p,q])=>({at,gap:p-q*o.fx}));
 const lookup=new Map(points.map(p=>[p.at,p.gap]));
 const last=points.at(-1)?.at,changes=[];
 if(last&&anchor-last<3*MIN){
  for(let end=last;end>=last-170*MIN;end-=10*MIN){
   const hi=lookup.get(end),lo=lookup.get(end-10*MIN);
   if(Number.isFinite(hi)&&Number.isFinite(lo))changes.push(hi-lo);
  }
 }
 const entry=B-X*o.fx,exitX=dir===1?xa:xb,exitB=dir===1?bb:ba;
 const net=delta=>dir*(exitB+delta-exitX*o.fx-entry)-costs(B,X,exitB+delta,exitX,o);
 const required=(o.threshold-net(0))/(dir-(o.bFee+o.slip)/10000);
 const boundary=current+required;
 const base={B,X,current,entry,boundary,points,n:changes.length,exitX,exitB};
 if(changes.length<6)return {...base,reason:'有效样本不足 6 段',scenarios:undefined};
 changes.sort((a,b)=>a-b);
 const scenarios=[.1,.5,.9].map(q=>{
  const i=(changes.length-1)*q,delta=changes[Math.floor(i)]+(i%1)*(changes[Math.ceil(i)]-changes[Math.floor(i)]);
  return {gap:current+delta,price:exitB+delta,net:net(delta)};
 });
 return {...base,reason:null,scenarios};
}

export function validateFeed(data,now=Date.now()){
 if(!Number.isSafeInteger(data?.at)||data.at>now||now-data.at>90000||!data.rows||!Object.keys(data.rows).length)return false;
 if(data.calendar!==undefined&&!validCalendar(data.calendar,data.at))return false;
 const positive=v=>Number.isFinite(v)&&v>0;
 return Object.entries(data.rows).every(([ticker,r])=>{
  if(!watch.includes(ticker)||!r)return false;
  if(r.error)return typeof r.error==='string'&&r.error.length<80;
  return typeof r.trading==='boolean'&&[r.min,r.max,r.step,r.xyzStep,r.notional].every(positive)&&
   [r.b,r.x].every(side=>Number.isSafeInteger(side?.at)&&side.at<=data.at&&[side.bids,side.asks].every(levels=>
    Array.isArray(levels)&&levels.length<=15&&levels.every(l=>Array.isArray(l)&&l.length===2&&l.every(positive))))&&
   Array.isArray(r.minutes)&&r.minutes.length<=182&&r.minutes.every(([t,b,x],i)=>Number.isSafeInteger(t)&&t%MIN===0&&t+MIN<=data.at&&
     (!i||t>r.minutes[i-1][0])&&positive(b)&&positive(x));
 });
}

// Assumed exit quotes for a hypothetical future distribution. No historic dividend is carried forward.
export function plan(live,o,dir,T,now,amount,gap,carry){
 if(!valid(o)||![T,amount,gap,carry].every(Number.isFinite)||amount<=0||T<=now)return {reason:'请填写未来结算时间与预估金额'};
 if(now>=T-30*MIN)return {reason:'进入假设只减仓期，停止跨结算测算'};
 const clock=[-46,-45,-30,0,1,5].map(m=>T+m*MIN);
 if(!live?.B)return {clock,reason:'等待有效盘口'};
 const {B,X,exitX,entry}=live,price=exitX*o.fx+gap;
 if(price<=0)return {clock,reason:'目标价格须大于零'};
 const unit=dir*(gap-entry+amount+carry)-costs(B,X,price,exitX,o);
 const slope=dir-(o.bFee+o.slip)/10000;
 const breakEven=gap-unit/slope;
 const limit=B+(unit-o.threshold)/(dir+(o.bFee+o.slip)/10000);
 return {clock,unit,price,breakEven,limit,reason:null};
}
