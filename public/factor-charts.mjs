const el=(tag,text)=>{
 const node=document.createElement(tag);
 if(text!=null)node.textContent=text;
 return node;
};
const pct=n=>Number.isFinite(n)?(100*n).toFixed(2)+'%':'—';
export function stats(id,items){
 const target=document.getElementById(id);
 target.className='metrics';
 target.replaceChildren(...items.map(([label,value,share])=>{
  const box=el('div',label);
  box.append(el('b',value));
  if(Number.isFinite(share)){
   const rail=el('span'),fill=el('i');
   fill.style.width=Math.min(100,Math.max(0,100*share))+'%';
   rail.append(fill);box.append(rail);
  }
  return box;
 }));
}
export function contribution(id,entries){
 const target=document.getElementById(id);
 const max=Math.max(.00001,...entries.map(([,value])=>Math.abs(value)));
 target.replaceChildren(...entries.map(([name,value])=>{
  const row=el('div'),rail=el('span'),fill=el('i');
  row.className='delta';
  fill.style.width=50*Math.abs(value)/max+'%';
  fill.className=value>=0?'gain':'loss';
  rail.append(fill);row.append(el('b',name),rail,el('b',(value>0?'+':'')+(value*100).toFixed(2)));
  return row;
 }));
}
export function heatmap(records,metric,selected,choose){
 const grid=document.getElementById('months');
 const cells=[];
 const value=m=>metric==='excess'?m.ret-m.benchmark:m[metric];
 const max=Math.max(.00001,...records.map(r=>Math.abs(value(r))));
 const unit=metric==='excess'?' 个百分点':'%';
 const lookup=new Map(records.map(r=>[r.month,r]));
 cells.push(el('span',metric==='excess'?'百分点':'%'));
 for(let i=1;i<=12;i++)cells.push(el('span',i+'月'));
 for(const year of [...new Set(records.map(r=>r.month.slice(0,4)))].reverse()){
  const heading=el('b',year);heading.className='year';cells.push(heading);
  for(let i=1;i<=12;i++){
   const key=year+'-'+String(i).padStart(2,'0'),m=lookup.get(key);
   if(!m){cells.push(el('span','—'));continue;}
   const n=value(m),risk=metric==='drawdown',text=(n>0&&!risk?'+':'')+(100*n).toFixed(Math.abs(n)<.0005?2:1);
   const button=el('button',text);
   const level=Math.sqrt(Math.abs(n)/max);
   const alpha=level>.62?.79+(level-.62)*.5:.06+.62*level;
   button.style.backgroundColor='rgba('+(!risk&&n>=0?'15,105,80':'162,63,36')+','+alpha+')';
   button.style.color=alpha>.57?'white':'#132d23';
   button.setAttribute('aria-pressed',String(key===selected));
   button.dataset.month=key;button.dataset.label=i+'月';
   button.title=key+' · '+(100*n).toFixed(2)+unit;
   button.setAttribute('aria-label',button.title);
   button.onclick=()=>{choose(key);grid.querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
    if(matchMedia('(max-width:760px)').matches)document.getElementById('return-summary').scrollIntoView({block:'start'});};
   cells.push(button);
  }
 }
 grid.replaceChildren(...cells);
 const active=grid.querySelector('[aria-pressed=true]');
 if(active)grid.parentElement.scrollLeft=active.offsetLeft-grid.parentElement.clientWidth/2;
 const m=lookup.get(selected);
 stats('return-summary',[[m.month+' 扣费',pct(m.ret)],[document.getElementById('pool').value==='sp500'?'SPY':'QQQ',pct(m.benchmark)],['超额 · 百分点',((m.ret-m.benchmark)*100).toFixed(2)],['月内回撤',pct(m.drawdown)]]);
}
