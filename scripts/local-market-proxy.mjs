import { publicMarketUrl, publicMarketHosts } from './public-market-route.mjs';
import { MarketRequestGovernor, GOVERNED_PROVIDERS } from './market-request-governor.mjs';
import {US_IDS} from './us-universe.mjs';
import {localCollectorStatus} from './local-collector-status.mjs';
import {localHistoryApi} from './funding-history/local-api.mjs';
import {portfolioQuotes} from '../lib/portfolio-quotes.mjs';
// Local development transport only. The worker fetch implementation does not
// inherit Node's Windows proxy transport; keep the public-data request in Node.
export function localMarketProxy() {
 const governor=new MarketRequestGovernor();
 const cache=new Map(),inFlight=new Map();
 const symbols=new Set(US_IDS);
 return {name:'local-public-market-transport',configureServer(server){
  for(const desk of ['dividends','crypto-funding'])server.middlewares.use('/api/'+desk,async(req,res)=>{
   res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store');
   if(req.method!=='GET'){res.statusCode=405;res.end('{}');return;}
   try{const r=await fetch('https://ashare.date/api/'+desk,{signal:AbortSignal.timeout(8000)});res.statusCode=r.status;res.end(await r.text());}
   catch{res.statusCode=502;res.end('{}');}
  });
  server.middlewares.use('/api/portfolio/quotes',async(req,res)=>{
   res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store');
   try {
    const symbols=new URL(req.url,'http://localhost').searchParams.get('symbols')??'';
    res.end(JSON.stringify(await portfolioQuotes(symbols)));
   } catch(error){res.statusCode=error instanceof RangeError?400:502;res.end(JSON.stringify({error:error.message}));}
  });
  server.middlewares.use('/api/data/status',localCollectorStatus());
  server.middlewares.use('/api/funding/history',localHistoryApi());
  server.middlewares.use('/__local/extra-venues',async(req,res)=>{
   res.setHeader('Cache-Control','no-store');res.setHeader('Content-Type','application/json');
   if(req.method!=='GET'||!['','/'].includes(req.url??'')){res.statusCode=400;res.end('{}');return;}
   try{const r=await fetch('https://ashare.date/api/venues/snapshot',{signal:AbortSignal.timeout(6000)});res.statusCode=r.status;res.end(await r.text());}catch{res.statusCode=502;res.end('{}');}
  });
  server.middlewares.use('/__local/binance-snapshot',async(req,res)=>{
   res.setHeader('Cache-Control','no-store');res.setHeader('Content-Type','application/json');
   if(req.method!=='GET'||!['','/'].includes(req.url??'')){res.statusCode=400;res.end('{"error":"invalid request"}');return;}
   try{const r=await fetch('https://ashare.date/api/binance/snapshot',{signal:AbortSignal.timeout(6000)});res.statusCode=r.status;res.end(await r.text());}
   catch{res.statusCode=502;res.end('{"error":"Binance collector unavailable"}');}
  });
  for(const [route,kind] of [['/__local/longbridge-reference','reference'],['/api/longbridge/momentum','momentum']])server.middlewares.use(route,async(req,res)=>{
   res.setHeader('Cache-Control','no-store');res.setHeader('Content-Type','application/json');
   if(req.method!=='GET'||!['','/'].includes(req.url??'')){res.statusCode=400;res.end('{"error":"invalid request"}');return;}
   try{const r=await fetch('https://ashare.date/api/longbridge/'+kind,{signal:AbortSignal.timeout(6000)});res.statusCode=r.status;res.end(await r.text());}
   catch{res.statusCode=502;res.end('{"error":"Longbridge transport unavailable"}');}
  });
  for(const provider of Object.keys(publicMarketHosts))server.middlewares.use('/__local/'+provider,async(req,res)=>{
   res.setHeader('Cache-Control','no-store');res.setHeader('Content-Type','application/json');
   const upstream=publicMarketUrl(provider,req.url);
   if(req.method!=='GET'||!upstream){res.statusCode=400;res.end('{"error":"invalid public market request"}');return;}
   if(GOVERNED_PROVIDERS.includes(provider)){const result=await governor.request(provider,req.url);res.statusCode=result.status;for(const [k,v] of Object.entries(result.headers))res.setHeader(k,v);res.end(result.body);return;}
   const ttl=/\/(exchangeInfo|fundingInfo|contracts|detail)(\?|$)/.test(upstream)?60000:0;
   try{
    let result=cache.get(upstream);
    if(!result||Date.now()-result.at>=ttl){
     let pending=inFlight.get(upstream);
     if(!pending){
      pending=(async()=>{
       const r=await fetch(upstream,{signal:AbortSignal.timeout(6000),headers:{Accept:'application/json'}});
       const body=await r.text();
       if(!r.ok){let detail='';try{const e=JSON.parse(body);detail=` ${e.code??e.label??''} ${e.msg??e.message??''}`.slice(0,200);}catch{}const error=new Error(`${provider} ${new URL(upstream).pathname}: HTTP ${r.status}${detail}`);error.status=r.status;error.retryAfter=r.headers.get('retry-after');throw error;}
       const data=JSON.parse(body);return {at:Date.now(),body:JSON.stringify(data)};
      })().finally(()=>inFlight.delete(upstream));inFlight.set(upstream,pending);
     }
     result=await pending;if(ttl)cache.set(upstream,result);
    }
    res.end(result.body);
   }catch(e){res.statusCode=e.status>=400&&e.status<=599?e.status:502;if(e.retryAfter)res.setHeader('Retry-After',e.retryAfter);res.end(JSON.stringify({error:e.message}));}
  });
  server.middlewares.use('/__local/us-chart',async(req,res)=>{
   const symbol=new URL(req.url??'','http://localhost').searchParams.get('symbol');
   res.setHeader('Cache-Control','no-store');res.setHeader('Content-Type','application/json');
   if(req.method!=='GET'||!symbols.has(symbol)){res.statusCode=400;res.end('{"error":"invalid request"}');return;}
   try {
    const r=await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${symbol}?interval=1m&range=1d&includePrePost=true`,{signal:AbortSignal.timeout(5000)});
    if(!r.ok)throw new Error(`upstream HTTP ${r.status}`);
    const data=await r.json();res.end(JSON.stringify(data));
   }catch(e){res.statusCode=502;res.end(JSON.stringify({error:e.message}));}
  });
 }};
}
