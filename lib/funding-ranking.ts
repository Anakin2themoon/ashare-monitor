export type SortDirection='asc'|'desc';
type Value=number|string|null|undefined;
const present=(value:Value)=>value!==null&&value!==undefined&&(typeof value!=='number'||Number.isFinite(value));
// Missing values stay at the bottom in either direction. Optional quality
// priority never promotes a theoretical APR above a verifiable combination.
export function sortFundingRows<T>(rows:readonly T[],read:(row:T)=>Value,direction:SortDirection,isValid?:(row:T)=>boolean):T[]{
 return rows.map((row,index)=>({row,index})).sort((a,b)=>{
  if(isValid){const quality=Number(isValid(b.row))-Number(isValid(a.row));if(quality)return quality;}
  const av=read(a.row),bv=read(b.row),ap=present(av),bp=present(bv);if(ap!==bp)return ap?-1:1;if(!ap)return a.index-b.index;
  const delta=typeof av==='number'&&typeof bv==='number'?av-bv:String(av).localeCompare(String(bv),'zh-CN');
  return (direction==='asc'?delta:-delta)||a.index-b.index;
 }).map(x=>x.row);
}
export function topAnnualExamples<T extends {asset:string;netApr:number|null;reasons:string[]}>(pairs:readonly T[],limit=3):T[]{
 const seen=new Set<string>(),result:T[]=[];
 for(const p of sortFundingRows(pairs.filter(p=>!p.reasons.length&&typeof p.netApr==='number'&&Number.isFinite(p.netApr)&&p.netApr>0),p=>p.netApr,'desc')){
  if(seen.has(p.asset))continue;seen.add(p.asset);result.push(p);if(result.length>=limit)break;
 }
 return result;
}
