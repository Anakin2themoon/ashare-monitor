import data from '../data/us-universe.json' with {type:'json'};
export const US_UNIVERSE=data;
export const US_IDS=[...data.securities.map(s=>s.id),'BABA','TSM','CRCL'];
/** @type {Record<string,Record<string,string>>} */
export const US_MARKETS={...data.markets,...Object.fromEntries(['BABA','TSM','CRCL'].map(id=>[id,{Binance:id+'USDT',Gate:id+'_USDT',Bitget:id+'USDT','trade.xyz':'xyz:'+id,Lighter:id}]))};
export const canonicalUsTicker=t=>({'BRK.B':'BRKB','BRK-B':'BRKB','BF.B':'BFB','BF-B':'BFB'}[t]??t);
export const bitgetBase=id=>({ACN:'ACNSTOCK',STX:'STXSTOCK',RTX:'RTXSTOCK'}[id]??id);
export const venueSymbol=(id,venue)=>US_MARKETS[id]?.[venue]??null;
