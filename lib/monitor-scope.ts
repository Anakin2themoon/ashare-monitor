import type {Market, Snapshot} from './market-types';
import {venueSymbol} from '../scripts/us-universe.mjs';
import {DATA_POLICY} from '../scripts/data-policy.mjs';

function bookReady(m:Market|undefined,at:number){
 return m?.status==='trading'&&!!(m.bids[0]&&m.asks[0]&&m.bids[0].price<m.asks[0].price)&&
   m.sourceTime!==null&&m.sourceTime<=at&&at-m.sourceTime<=DATA_POLICY.quoteTtlMs;
}

// Only the spread monitor requires two verified listings. Other views need the full registry.
function listings(snapshot:Snapshot){
 const byAsset=new Map<string,Market[]>();
 for(const m of snapshot.markets){
  if(m.mapping!=='verified')continue;
  const knownListing=m.venue==='Binance'&&Number.isFinite(m.lastVerifiedListingAt)
   &&m.lastVerifiedListingAt!>0&&m.lastVerifiedListingAt!<=snapshot.at;
  const listed=m.status==='trading'||m.status==='invalid'||
   (m.status==='unavailable'&&(knownListing||m.error==='已上市，但本轮缺少盘口'));
  if(!listed)continue;
  const matches=m.venue==='Binance'&&m.symbol===m.asset+'USDT'&&m.quote==='USDT'||
   m.venue==='trade.xyz'&&m.symbol==='xyz:'+m.asset&&m.quote==='USDC'||
   m.venue==='Bitget'&&m.quote==='USDT'&&m.symbol===
    (['CXMT','UNITREE'].includes(m.asset)?m.asset+'USDT':venueSymbol(m.asset,'Bitget'));
  if(!matches)continue;
  const group=byAsset.get(m.asset)??[];
  group.push(m);
  byAsset.set(m.asset,group);
 }
 return byAsset;
}

// Stock comparisons require a verified contract on either venue, independently.
export function equityScope(snapshot:Snapshot,include:(id:string)=>boolean=()=>true):Snapshot{
 const byAsset=listings(snapshot);
 const markets=snapshot.assets.filter(a=>include(a.id)).flatMap(a=>{
  const group=byAsset.get(a.id)??[];
  return group.filter(m=>(m.venue==='Binance'||m.venue==='trade.xyz')&&group.filter(x=>x.venue===m.venue).length===1);
 });
 const ids=new Set(markets.map(m=>m.asset));
 return {...snapshot,markets,assets:snapshot.assets.filter(a=>ids.has(a.id)),
  aquotes:Object.fromEntries(Object.entries(snapshot.aquotes).filter(([id])=>ids.has(id)))};
}

export function monitorScope(snapshot:Snapshot, include:(id:string)=>boolean=()=>true):Snapshot {
 const byAsset=listings(snapshot);
 const chosen=new Map<string,Market[]>();
 for(const [asset,group] of byAsset){
  if(group.length!==new Set(group.map(m=>m.venue)).size)continue;
  const xyz=group.find(m=>m.venue==='trade.xyz');
  const binance=group.find(m=>m.venue==='Binance');
  const bitget=group.find(m=>m.venue==='Bitget');
  if(!xyz)continue;
  const aligned=(m:Market|undefined)=>bookReady(m,snapshot.at)&&bookReady(xyz,snapshot.at)&&
    Math.abs(m!.sourceTime!-xyz.sourceTime!)<=5000;
  const primary=aligned(binance)?binance:aligned(bitget)?bitget:bookReady(binance,snapshot.at)?binance:
    bookReady(bitget,snapshot.at)?bitget:binance??bitget;
  if(primary)chosen.set(asset,[primary,xyz]);
 }
 const assets=snapshot.assets.filter(a=>chosen.has(a.id)&&include(a.id));
 const markets=assets.flatMap(a=>chosen.get(a.id)!);
 const aquotes:Snapshot['aquotes']={};
 for(const a of assets)if(snapshot.aquotes[a.id])aquotes[a.id]=snapshot.aquotes[a.id];
 return {...snapshot,assets,markets,aquotes};
}
