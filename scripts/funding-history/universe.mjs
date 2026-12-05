import {isActiveVenue} from '../active-venues.mjs';
import {US_MARKETS} from '../us-universe.mjs';
import {CN_GATE_IDS,CN_XYZ_IDS} from '../public-market-route.mjs';
import {BINANCE_SYMBOLS} from '../binance-symbols.mjs';
import {verifiedLighterEquity} from '../lighter-equity-identities.mjs';
import lighterEvidence from '../../data/lighter-equity-identities.json' with {type:'json'};
export function registeredHistoryIdentity(s){
 if(!s||typeof s.asset!=='string'||typeof s.symbol!=='string')return false;
 if(s.venue==='Binance')return s.symbol===s.asset+'USDT'&&BINANCE_SYMBOLS.includes(s.symbol)&&s.quote==='USDT';
 if(s.venue==='Gate')return s.quote==='USDT'&&(US_MARKETS[s.asset]?.Gate===s.symbol||CN_GATE_IDS.includes(s.asset)&&s.symbol===s.asset+'_USDT');
 if(s.venue==='Bitget')return s.quote==='USDT'&&(US_MARKETS[s.asset]?.Bitget===s.symbol||['CXMT','UNITREE'].includes(s.asset)&&s.symbol===s.asset+'USDT');
 if(s.venue==='trade.xyz')return s.quote==='USDC'&&(US_MARKETS[s.asset]?.['trade.xyz']===s.symbol||CN_XYZ_IDS.includes(s.asset)&&s.symbol==='xyz:'+s.asset);
 if(s.venue==='Lighter')return s.quote==='USDC'&&s.symbol===s.asset&&(US_MARKETS[s.asset]?.Lighter===s.symbol||['CXMT','UNITREE'].includes(s.asset))&&lighterEvidence.identities[s.symbol]===s.marketId;
 return false;
}
export function historyUniverse(binance,venues){
 const result=[],add=(asset,venue,symbol,extra={})=>result.push({asset,venue,symbol,quote:venue==='trade.xyz'||venue==='Lighter'?'USDC':'USDT',...extra});
 for(const s of binance?.info?.symbols??[])if(BINANCE_SYMBOLS.includes(s.symbol)&&s.contractType==='TRADIFI_PERPETUAL')add(s.symbol.replace(/USDT$/,''),'Binance',s.symbol);
 for(const s of venues?.gate?.specs??[]){const asset=s.name?.replace(/_USDT$/,'');if(s.contract_type==='stocks'&&(US_MARKETS[asset]?.Gate===s.name||CN_GATE_IDS.includes(asset)))add(asset,'Gate',s.name);}
 for(const s of venues?.bitget?.specs??[]){const asset=Object.keys(US_MARKETS).find(id=>US_MARKETS[id].Bitget===s.symbol)??(['CXMTUSDT','UNITREEUSDT'].includes(s.symbol)?s.symbol.replace(/USDT$/,''):null);if(asset&&s.isRwa==='YES')add(asset,'Bitget',s.symbol);}
 for(const s of venues?.xyz?.specs??[]){const asset=s.name?.replace(/^xyz:/,'');if(US_MARKETS[asset]?.['trade.xyz']===s.name||CN_XYZ_IDS.includes(asset))add(asset,'trade.xyz',s.name);}
 for(const s of venues?.lighter?.details??[]){if(verifiedLighterEquity(s)&&(US_MARKETS[s.symbol]?.Lighter===s.symbol||['CXMT','UNITREE'].includes(s.symbol)))add(s.symbol,'Lighter',s.symbol,{marketId:s.market_id});}
 return result.filter(s=>isActiveVenue(s.venue));
}
