// The only place that assembles a research panel. Every weekly script reads the
// same members, identities, prices and corporate actions through loadPanel.
import {readFile} from 'node:fs/promises';
import {gunzipSync} from 'node:zlib';
import {files,parseDataset} from '../public/ndx-data.mjs';
import {issuers,reviewedMembers,reviewedPrices,reviewedThrough} from '../public/research-corrections.mjs';

const root=new URL('../',import.meta.url);
const text=path=>readFile(new URL(path,root),'utf8');
const day=86400000;
const suffixed=/^(.+)-(\d{6})$/;

// The long panel stores a delisted security as TICKER-YYYYMM and gives the plain
// ticker to whoever uses it now. Match each member to the series trading on that date.
export function identityResolver(dates,prices,renames=[]){
 const span=new Map(),former=new Map();
 for(const [id,series] of prices){
  const first=series.findIndex(p=>p>0),last=series.findLastIndex(p=>p>0);
  if(first<0)continue;
  span.set(id,[dates[first],dates[last]]);
  const ticker=id.match(suffixed)?.[1];
  if(ticker)former.set(ticker,[...(former.get(ticker)??[]),id]);
 }
 for(const ids of former.values())ids.sort((a,b)=>span.get(a)[1].localeCompare(span.get(b)[1]));
 const alias=new Map(renames.map(r=>[r.ticker,r]));
 return (ticker,date)=>{
  const rename=alias.get(ticker);
  if(rename&&(!rename.through||date<=rename.through)&&span.has(rename.series))return rename.series;
  const current=span.get(ticker);
  for(const id of former.get(ticker)??[]){
   const [first,last]=span.get(id);
   if(first<=date&&date<=last)return id;
   // Membership can outlive the last trade by a few sessions.
   if(last<date&&Date.parse(date)-Date.parse(last)<=31*day&&!(current?.[0]<=date))return id;
  }
  return ticker;
 };
}

export async function loadNative(){
 return parseDataset(Object.fromEntries(await Promise.all(Object.entries(files).map(async([key,name])=>
  [key,await text('outputs/momentum-data/'+name)]))));
}

export async function loadPanel(pool){
 const bundle=JSON.parse(gunzipSync(await readFile(new URL('outputs/long-horizon/'+pool+'.json.gz',root))));
 const {dates}=bundle;
 const prices=new Map(Object.entries(bundle.prices).map(([id,series])=>[id,Float64Array.from(series,p=>p??NaN)]));
 let membership=bundle.membership;
 if(pool==='ndx100'){
  if(dates.at(-1)>reviewedThrough)throw Error('纳指成分只核实到 '+reviewedThrough+'，请先核对之后的指数公告，再更新 research-corrections.mjs');
  const native=await loadNative();
  const recent=new Map(native.dates.map((date,i)=>[date,native.membership[i]]));
  const {renames}=JSON.parse(await text('docs/factor-experiments/ndx-identities.json'));
  const resolve=identityResolver(dates,prices,renames);
  membership=membership.map((row,i)=>[...reviewedMembers(dates[i],recent.get(dates[i])??new Set(row))]
   .map(ticker=>resolve(ticker,dates[i])));
 }
 return reviewedPrices({dates,issuers,prices,qqq:bundle.benchmark,universe:pool.toUpperCase(),
  membership:membership.map(row=>new Set(row))});
}
