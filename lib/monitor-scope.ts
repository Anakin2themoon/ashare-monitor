import type {Market, Snapshot} from './market-types';

// Only the spread monitor requires two verified listings. Other views need the full registry.
export function monitorScope(snapshot:Snapshot, include:(id:string)=>boolean=()=>true):Snapshot {
 const byAsset=new Map<string,Market[]>();
 for(const m of snapshot.markets){
  if(m.mapping!=='verified')continue;
  const knownListing=m.venue==='Binance'&&Number.isFinite(m.lastVerifiedListingAt)
   &&m.lastVerifiedListingAt!>0&&m.lastVerifiedListingAt!<=snapshot.at;
  const listed=m.status==='trading'||m.status==='invalid'||
   (m.status==='unavailable'&&(knownListing||m.error==='已上市，但本轮缺少盘口'));
  if(!listed)continue;
  const matches=m.venue==='Binance'&&m.symbol===m.asset+'USDT'&&m.quote==='USDT'||
   m.venue==='trade.xyz'&&m.symbol==='xyz:'+m.asset&&m.quote==='USDC';
  if(!matches)continue;
  const group=byAsset.get(m.asset)??[];
  group.push(m);
  byAsset.set(m.asset,group);
 }
 const assets=snapshot.assets.filter(a=>{
  const group=byAsset.get(a.id);
  return group?.length===2&&group[0].venue!==group[1].venue&&include(a.id);
 });
 const markets=assets.flatMap(a=>byAsset.get(a.id)!);
 const aquotes:Snapshot['aquotes']={};
 for(const a of assets)if(snapshot.aquotes[a.id])aquotes[a.id]=snapshot.aquotes[a.id];
 return {...snapshot,assets,markets,aquotes};
}
