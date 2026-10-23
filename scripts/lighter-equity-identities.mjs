import evidence from '../data/lighter-equity-identities.json' with {type:'json'};
export const LIGHTER_EQUITY_EVIDENCE=evidence;
export const verifiedLighterEquity=(s)=>evidence.identities[s.symbol]===s.market_id&&s.market_type==='perp'&&Number(s.multiplier)===1;
