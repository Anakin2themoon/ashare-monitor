import { DurableObject } from 'cloudflare:workers';
import { MarketRequestGovernor } from '../scripts/market-request-governor.mjs';
import { longbridgeQuotes } from '../lib/longbridge-reference';
import { US_SECURITIES } from '../lib/registry';
import { validateBinanceSnapshot } from '../lib/binance-snapshot';
import {validateExtraVenues} from '../lib/extra-venues';
export class MarketGovernor extends DurableObject<Cloudflare.Env> {
 private governor!:MarketRequestGovernor;
 constructor(ctx:DurableObjectState,env:Cloudflare.Env){
  super(ctx,env);
  ctx.blockConcurrencyWhile(async()=>{
   const state=await ctx.storage.get<Record<string,any>>('state')??{};
   this.governor=new MarketRequestGovernor({state,save:async value=>{await ctx.storage.put('state',value);}});
  });
 }
 async fetch(request:Request):Promise<Response>{
  const path=new URL(request.url).pathname;
  if(path==='/venues'){
   if(request.method==='POST'){
    const text=await request.text();if(text.length>250000)return new Response('Payload too large',{status:413});
    try{const data=JSON.parse(text);if(!validateExtraVenues(data))return new Response('Invalid snapshot',{status:400});const old=await this.ctx.storage.get<{collectedAt:number}>('venues');if(old&&old.collectedAt>=data.collectedAt)return new Response('Out of order',{status:409});await this.ctx.storage.put('venues',data);return Response.json({ok:true});}catch{return new Response('Invalid snapshot',{status:400});}
   }
   const data=await this.ctx.storage.get('venues');return data?Response.json(data,{headers:{'Cache-Control':'no-store'}}):new Response('Not collected yet',{status:503});
  }
  if(path==='/diagnostics')return Response.json(this.governor.diagnostics(new URL(request.url).searchParams.get('provider')??'binance'),{headers:{'Cache-Control':'no-store'}});
  if(path==='/binance'){
   if(request.method==='POST'){
    const text=await request.text();if(text.length>200000)return new Response('Payload too large',{status:413});
    try{const data=JSON.parse(text);if(!validateBinanceSnapshot(data))return new Response('Invalid Binance snapshot',{status:400});
     const previous=await this.ctx.storage.get<{collectedAt:number}>('binance');if(previous&&previous.collectedAt>=data.collectedAt)return new Response('Out of order',{status:409});
     await this.ctx.storage.put('binance',data);return Response.json({ok:true,count:data.info.symbols.length});
    }catch{return new Response('Invalid snapshot',{status:400});}
   }
   const data=await this.ctx.storage.get('binance');return data?Response.json(data,{headers:{'Cache-Control':'no-store'}}):Response.json({error:'Binance公共采集尚未上传'},{status:503});
  }
  if(new URL(request.url).pathname==='/cash'){
   if(request.method==='POST'){
    const text=await request.text();if(text.length>100000)return new Response('Payload too large',{status:413});
    try{
     const data=JSON.parse(text),symbols=US_SECURITIES.map(a=>a.id),aquotes=longbridgeQuotes(data.rows,symbols);
     if(!Number.isFinite(data.collectedAt)||Math.abs(Date.now()-data.collectedAt)>60000||Object.keys(aquotes).length!==symbols.length)return new Response('Invalid or incomplete quotes',{status:400});
     const previous=await this.ctx.storage.get<{collectedAt:number}>('cash');
     if(previous&&previous.collectedAt>=data.collectedAt)return new Response('Out of order',{status:409});
     const rows=data.rows.map((r:any)=>({symbol:r.symbol,last_done:r.last_done,timestamp:r.timestamp,pre_market_quote:r.pre_market_quote,post_market_quote:r.post_market_quote,overnight_quote:r.overnight_quote}));
     await this.ctx.storage.put('cash',{rows,collectedAt:data.collectedAt});return Response.json({ok:true,count:symbols.length});
    }catch{return new Response('Invalid quotes',{status:400});}
   }
   const data=await this.ctx.storage.get('cash');return data?Response.json(data,{headers:{'Cache-Control':'no-store'}}):Response.json({error:'长桥采集尚未上传'},{status:503});
  }
  if(request.method!=='GET')return new Response('GET only',{status:405});
  const u=new URL(request.url),provider=u.searchParams.get('provider')??'',target=u.searchParams.get('target')??'';
  const r=await this.governor.request(provider,target);return new Response(r.body,{status:r.status,headers:r.headers});
 }
}
