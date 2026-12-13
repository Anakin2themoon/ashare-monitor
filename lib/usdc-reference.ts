import {DATA_POLICY} from '../scripts/data-policy.mjs';
import type {Snapshot} from './market-types';

type SpotFx = NonNullable<Snapshot['fx']>;
let cached:SpotFx|null=null;
let pending:Promise<SpotFx>|null=null;
let retryAt=0;

export function parseKrakenUsdcQuote(value:unknown,observedAt:number):SpotFx|null{
 const data=value as {error?:unknown[];result?:{USDCUSDT?:{a?:string[];b?:string[]}}}|null;
 if(!Array.isArray(data?.error)||data.error.length)return null;
 const row=data.result?.USDCUSDT;
 const bid=Number(row?.b?.[0]),ask=Number(row?.a?.[0]);
 if(!Number.isFinite(bid)||!Number.isFinite(ask)||bid<=0||ask<bid)return null;
 return {bid,ask,sourceTime:null,receivedAt:observedAt,source:'Kraken USDC/USDT',referenceOnly:true};
}

export async function loadKrakenUsdcReference():Promise<SpotFx>{
 const now=Date.now();
 if(cached&&now-cached.receivedAt<DATA_POLICY.fxMs)return cached;
 if(pending)return pending;
 if(now<retryAt)throw Error('Kraken USDC/USDT 等待重试');
 pending=(async()=>{
  const response=await fetch('https://api.kraken.com/0/public/Ticker?pair=USDCUSDT',{signal:AbortSignal.timeout(4000)});
  if(!response.ok)throw Error('Kraken USDC/USDT HTTP '+response.status);
  const quote=parseKrakenUsdcQuote(await response.json(),Date.now());
  if(!quote)throw Error('Kraken USDC/USDT 双边报价缺失');
  cached=quote;
  return quote;
 })().catch(error=>{
  retryAt=Date.now()+DATA_POLICY.fxMs;
  throw error;
 }).finally(()=>{pending=null;});
 return pending;
}
