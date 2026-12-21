import {DATA_POLICY} from '../scripts/data-policy.mjs';
export type Venue = 'Gate' | 'Binance' | 'Bitget' | 'MEXC' | 'trade.xyz' | 'Lighter';
export type Level = { price: number; shares: number };
export type Security = { id: string; name: string; code: string; gate: string; sector: string; region?: 'CN'|'US'|'HK'; currency?:'CNY'|'USD'|'HKD'; kind?:'COMMON'|'ADS'; notes?:string };
export type AQuote = { price: number; bid: number | null; ask: number | null; sourceTime: number; receivedAt: number; source: string; currency?:'CNY'|'USD'|'HKD'; session?:string; priceKind?:'trade'|'minute-close'; delayed?:boolean };
export type HkdFx={usdPerHkd:number;hkdObservedAt:number;usdPerUsdtBid:number;usdPerUsdtAsk:number;usdtObservedAt:number;usdtTradeTime:number|null;usdtSource?:'Kraken'|'Coinbase'};
export type UsdFx={bid:number;ask:number;observedAt:number;tradeTime:number|null;source:'Kraken'|'Coinbase'};
export type Market = {
  lastVerifiedListingAt?: number;
  researchBook?:{bids:Level[];asks:Level[];sourceAt:number;source:string;timeVerified?:boolean};
  openInterest?:{shares:number;observedAt:number;source:string;convention:string};
  id: string; asset: string; venue: Venue; symbol: string; quote: 'USDT' | 'USDC';
  bids: Level[]; asks: Level[]; sourceTime: number | null; receivedAt: number;
  status: string; mapping: 'verified' | 'pending'; fee: number | null;
  feeNote?:string; feeEvidence?:string; feeObservedAt?:number;
  makerFee?:number|null;
  activity?:{notional:number;quote:'USDT'|'USDC';observedAt:number;window:'rolling24h'|'venue-day';source:string};
  funding: number | null; fundingHours: number | null; mark: number | null; index: number | null;
  fundingObservedAt?:number|null; fundingNext?:number|null; fundingKind?:'predicted'|'historical'; fundingLast?:number|null; fundingBase?:'mark'|'index';
  error?: string; evidence: string; quantityStep: number | null;
  minShares?: number | null; minNotional?: number | null; maxShares?: number | null;
  limitMaxShares?:number|null; priceTick?:number|null;
};
export type Health = { source: string; ok: boolean; elapsedMs: number; detail: string; at: number };
export type Snapshot = {
  at: number; assets: Security[]; aquotes: Record<string, AQuote>; markets: Market[]; health: Health[];
  fx: { bid: number; ask: number; sourceTime: number | null; receivedAt: number; source: string; referenceOnly?: boolean } | null;
  mode: 'live'; pollingSeconds: number;
  region?:'CN'|'US'|'ALL';
  hkdFx?:HkdFx|null;
  usdFx?:UsdFx|null;
};
export type Settings = { fx: number; usdPerUsdt:number; usdFxMode:'live'|'manual'; dataPolicyVersion:number; budget: number; holdHours: number; residualBps: number; exitBps: number; bufferBps: number; feeBps: number; minGapPct: number; ttlSeconds: number; actualFx: number | null };
export const DEFAULT_SETTINGS: Settings = { fx: 6.66, usdPerUsdt:1, usdFxMode:'live', dataPolicyVersion:DATA_POLICY.version, budget: 500, holdHours: 8, residualBps: 10, exitBps: 20, bufferBps: 10, feeBps: 9, minGapPct: 0, ttlSeconds: DATA_POLICY.quoteTtlMs/1000, actualFx: null };
export function normalizeSettings(value:unknown):Settings {
  const out={...DEFAULT_SETTINGS};
  if(!value||typeof value!=='object'||Array.isArray(value))return out;
  const data=value as Record<string,unknown>;
  if(data.usdFxMode==='manual')out.usdFxMode='manual';
  for(const key of Object.keys(out) as (keyof Settings)[]){
    if(key==='usdFxMode'||key==='dataPolicyVersion')continue;
    const n=data[key];
    if(typeof n!=='number'||!Number.isFinite(n)||n<0)continue;
    if(key==='actualFx'||key==='fx'||key==='usdPerUsdt'){if(n>0&&n<=1000)out[key]=n;}
    else if(key==='ttlSeconds'){if(n>=1&&n<=300)out[key]=data.dataPolicyVersion!==DATA_POLICY.version&&n===30?DATA_POLICY.quoteTtlMs/1000:n;}
    else if(n<=10_000_000)out[key]=n;
  }
  return out;
}
