// Offline design study. Read-only, with no dependency on accounts, network or the weekly publisher.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const mean=x=>x.reduce((a,b)=>a+b,0)/x.length;
function check(ok,msg){if(!ok)throw Error(msg);}
const compound=x=>x.reduce((v,r)=>v*(1+r),1);
function score(a){
 const m=mean(a),sigma=Math.sqrt(a.reduce((s,v)=>s+(v-m)**2,0)/(a.length-1));
 check(sigma>0&&Number.isFinite(sigma),'Undefined Sharpe');
 return m/sigma;
}
function validate(matrix){
 const keys=Object.keys(matrix).sort(),length=matrix[keys[0]]?.length;
 check(keys.length>=2&&length>=4&&keys.every(k=>matrix[k].length===length&&
  matrix[k].every(v=>Number.isFinite(v)&&v>=-1)),'Unaligned or missing returns');
 return {keys,length};
}
function winner(keys,scores){
 return keys.reduce((best,k)=>scores[k]>scores[best]?k:best);
}
export function cscv(matrix,blocks){
 const {keys,length}=validate(matrix);
 check(Number.isInteger(blocks)&&blocks>=2&&blocks<=16&&blocks%2===0&&length%blocks===0,'Invalid block count');
 const size=length/blocks;
 let splits=0,failures=0;
 const ranks=Array(keys.length).fill(0);
 for(let mask=1;mask<2**blocks;mask++){
  if(mask.toString(2).split('1').length-1!==blocks/2)continue;
  const train={},test={};
  for(const k of keys){
   const a=[],b=[];
   matrix[k].forEach((v,i)=>(mask&(1<<Math.floor(i/size))?a:b).push(v));
   train[k]=score(a);test[k]=score(b);
  }
  const selected=test[winner(keys,train)],all=Object.values(test);
  const rank=all.filter(v=>v<selected).length+(1+all.filter(v=>v===selected).length)/2;
  const w=rank/(keys.length+1);
  if(Math.log(w/(1-w))<=0)failures++;
  ranks[Math.ceil(rank)-1]++;splits++;
 }
 return {blocks,size,splits,failures,pbo:failures/splits,ranks};
}
export function rolling(matrix,months){
 const {keys,length}=validate(matrix);
 check(length===months.length&&length>=72&&(length-60)%12===0,'Incomplete folds');
 const folds=[];
 for(let i=60;i<length;i+=12){
  const train=Object.fromEntries(keys.map(k=>[k,score(matrix[k].slice(i-60,i))]));
  const k=winner(keys,train);
  const ret=name=>compound(matrix[name].slice(i,i+12))-1;
  folds.push({trainEnd:months[i-1],from:months[i],through:months[i+11],winner:k,ret:ret(k),control:ret('momentum')});
 }
 return {wins:folds.filter(f=>f.ret>f.control).length,folds};
}
function closestPair(matrix){
 let best={r:-1};
 const keys=Object.keys(matrix);
 for(const [i,k] of keys.entries())for(const j of keys.slice(i+1)){
  const center=a=>{const m=mean(a);return a.map(x=>x-m);};
  const a=center(matrix[k]),b=center(matrix[j]);
  const dot=(x,y)=>x.reduce((s,v,l)=>s+v*y[l],0);
  const r=dot(a,b)/Math.sqrt(dot(a,a)*dot(b,b));
  if(r>best.r)best={r,a:k,b:j};
 }
 return best;
}
export function report(){
 const hashes={};
 function read(path){
  const raw=readFileSync(new URL('../'+path,import.meta.url));
  hashes[path]=createHash('sha256').update(raw).digest('hex');return raw.toString('utf8');
 }
 const snap=JSON.parse(read('public/factor-lab/V0010/snapshot.json'));
 const keys=Object.keys(snap.labels).filter(k=>k!=='adaptive').sort();
 check(keys.length===18,'Unexpected candidate universe');
 const pools={};
 for(const pool of ['sp500','ndx100']){
  const source=snap.pools[pool];
  const [head,...lines]=read('outputs/long-horizon/'+pool+'-nav.csv').trim().split(/\r?\n/);
  const columns=head.split(','),ends=new Map();
  let last='';
  for(const line of lines){
   const cells=line.split(','),date=cells[0];
   check(date>last&&date<='2026-11-30'&&cells.length===columns.length,'Unexpected NAV date or shape');
   last=date;ends.set(date.slice(0,7),cells);
  }
  const months=Array.from({length:203},(_,i)=>new Date(Date.UTC(2010,i,1)).toISOString().slice(0,7));
  check(last==='2026-11-30'&&[...ends.keys()].join()===months.join(),'Missing calendar month');
  const stress=JSON.parse(read('outputs/long-horizon/'+pool+'-cost30.json'));
  const base={};
  for(const k of keys){
   const nav=[1,...Array.from(ends.values(),row=>Number(row[columns.indexOf(k)]))];
   check(nav.every(v=>Number.isFinite(v)&&v>0)&&stress[k].length===months.length,'Bad NAV');
   base[k]=months.map((_,i)=>nav[i+1]/nav[i]-1);
   for(const [matrix,label] of [[base,'baseline'],[stress,'cost30']]){
    check(Math.abs(compound(matrix[k])-1-source.cases[label][k].totalReturn)<1e-7,'Snapshot differs: '+pool+'/'+label+'/'+k);
   }
  }
  const cases={};
  for(const [bps,matrix] of [[10,base],[30,stress]]){
   const recent=Object.fromEntries(keys.map(k=>[k,matrix[k].slice(-192)]));
   cases[bps]={primary:cscv(recent,12),sensitivity:cscv(recent,8),rolling:rolling(recent,months.slice(-192)),closest:closestPair(recent)};
  }
  const {ic,coverage,months:labels}=source.after2010.find(x=>x.factor===snap.candidate);
  pools[pool]={cases,ic,coverage,labels,status:snap.status[pool]};
 }
 return {source:snap.version,from:'2010-12',through:'2026-11',candidates:keys,hashes,pools};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))console.log(JSON.stringify(report(),null,2));
