// Hyperliquid's published maximum market order value by the asset's maximum leverage.
// https://hyperliquid.gitbook.io/hyperliquid-docs/trading/contract-specifications
// The info endpoint {type:'maxMarketOrderNtls',dex:'xyz'} returned the same tiers on 2026-12-25.
const tiers=[[25,30_000_000],[20,5_000_000],[10,2_000_000],[0,500_000]];

// Without a leverage field the lowest tier applies, which holds for every asset.
export function xyzOrderLimits(spec,price){
 if(!(price>0)||!Number.isFinite(price)||!Number.isInteger(spec?.szDecimals))return {maxShares:null,limitMaxShares:null};
 const leverage=Number.isFinite(spec.maxLeverage)?spec.maxLeverage:0;
 const usd=tiers.find(([from])=>leverage>=from)[1],scale=10**spec.szDecimals;
 const shares=value=>Math.floor(value/price*scale)/scale;
 return {maxShares:shares(usd),limitMaxShares:shares(10*usd)};
}
