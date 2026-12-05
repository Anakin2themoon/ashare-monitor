import {binanceShadowId} from '../workers/binance-shadow';
import {edgePublicRead} from '../lib/public-read-cache';
import {validPaperControl} from '../lib/paper-reset';
import handler from "vinext/server/fetch-handler";
import { runWithConnectorBinding } from "../lib/connector-context";
import type { ConnectorBinding } from "../lib/connector-contract.mjs";
import { runWithMarketBinding } from '../lib/market-binding';
import {LIVE_STATUS} from '../lib/trading-modes';
import {marketRoute} from '../lib/market-route';
import {historyRoute} from '../lib/funding-history-storage';
export { MarketGovernor } from '../workers/market-governor';

export default {
  async scheduled(event:ScheduledController,env:Cloudflare.Env,ctx:ExecutionContext){
    if(env.MARKET_GOVERNOR)ctx.waitUntil(env.MARKET_GOVERNOR.get(env.MARKET_GOVERNOR.idFromName('paper-engine-v1')).fetch(new Request('https://internal/paper/tick',{method:'POST'})).then(()=>{}));
    if(env.MARKET_GOVERNOR)ctx.waitUntil(env.MARKET_GOVERNOR.get(env.MARKET_GOVERNOR.idFromName('paper-suite-engine-v1')).fetch(new Request('https://internal/paper/suite-tick',{method:'POST'})).then(()=>{}));
    if(env.MARKET_GOVERNOR){
      const shadow=env.MARKET_GOVERNOR.get(env.MARKET_GOVERNOR.idFromName(binanceShadowId));
      ctx.waitUntil(shadow.fetch('https://internal/binance-shadow?scheduledAt='+event.scheduledTime,{method:'POST'}).then(r=>{
        if(!r.ok)throw Error('Binance shadow status '+r.status);
      }));
    }
    if(env.MARKET_GOVERNOR){
      const streamTrial=env.MARKET_GOVERNOR.get(env.MARKET_GOVERNOR.idFromName('binance-stream-shadow-v2'));
      ctx.waitUntil(streamTrial.fetch('https://internal/binance-stream-shadow?scheduledAt='+event.scheduledTime,{method:'POST'}).then(r=>{
        if(!r.ok)throw Error('Binance stream probe status '+r.status);
      }));
    }
  },
  fetch(request: Request, env: Cloudflare.Env, ctx: ExecutionContext<{ CONNECTORS?: ConnectorBinding }>) {
    const pathname=new URL(request.url).pathname;
    if(pathname==='/api/binance/stream-shadow'){
      if(request.method!=='GET')return new Response('GET only',{status:405});
      if(!env.MARKET_GOVERNOR)return new Response('Storage unavailable',{status:503});
      return env.MARKET_GOVERNOR.get(env.MARKET_GOVERNOR.idFromName('binance-stream-shadow-v2')).fetch('https://internal/binance-stream-shadow');
    }
    if(pathname==='/api/binance/shadow'){
      if(request.method!=='GET')return new Response('GET only',{status:405});
      if(!env.MARKET_GOVERNOR)return new Response('Storage unavailable',{status:503});
      return env.MARKET_GOVERNOR.get(env.MARKET_GOVERNOR.idFromName(binanceShadowId)).fetch('https://internal/binance-shadow');
    }
    if(pathname==='/api/funding/history'){
      if(!['GET','POST'].includes(request.method))return new Response('Method not allowed',{status:405});
      if(request.method==='GET'&&!historyRoute(request.url))return new Response('Invalid history selection',{status:400});
      if(request.method==='POST'&&(!env.VENUES_INGEST_KEY||request.headers.get('Authorization')!=='Bearer '+env.VENUES_INGEST_KEY))return new Response('Unauthorized',{status:401});
      if(new URL(request.url).hostname!=='ashare.date'&&request.method==='GET')return fetch('https://ashare.date'+pathname+new URL(request.url).search,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(15000)});
      if(!env.MARKET_GOVERNOR)return new Response('History storage unavailable',{status:503});
      const history=()=>env.MARKET_GOVERNOR!.get(env.MARKET_GOVERNOR!.idFromName('funding-history-v1')).fetch(new Request('https://internal/funding/history'+new URL(request.url).search,{method:request.method,...(request.method==='POST'?{body:request.body,duplex:'half'}:{})} as RequestInit));
      if(request.method==='GET'&&!historyRoute(request.url)?.asset)return edgePublicRead('history-index-two-venues',(caches as unknown as {default:Cache}).default,p=>ctx.waitUntil(p),history);
      return history();
    }
    if((pathname==='/api/markets'||pathname==='/api/data/status')&&!import.meta.env.DEV){
      if(request.method!=='GET')return new Response('GET only',{status:405});
      const route=pathname==='/api/markets'?marketRoute(request.url):null;
      if(pathname==='/api/markets'&&!route)return Response.json({error:'请使用CN或US的reference、cex、dex分组'},{status:400});
      // All publications consume the canonical data plane. Visitors and Sites
      // versions cannot create a second set of exchange polling loops.
      if(new URL(request.url).hostname!=='ashare.date')return fetch('https://ashare.date'+pathname+new URL(request.url).search,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(25000)});
      if(!env.MARKET_GOVERNOR)return Response.json({error:'共享行情存储不可用'},{status:503});
      const origin=()=>env.MARKET_GOVERNOR!.get(env.MARKET_GOVERNOR!.idFromName(pathname==='/api/markets'?'shared-market-snapshots-v2':'data-health-v2')).fetch('https://internal/'+(pathname==='/api/markets'?'snapshot'+new URL(request.url).search:'data/status'));
      return edgePublicRead('two-venues:'+(route?.key??'status'),(caches as unknown as {default:Cache}).default,p=>ctx.waitUntil(p),origin);
    }
    if(pathname==='/api/live/status')return request.method==='GET'?Response.json(LIVE_STATUS,{headers:{'Cache-Control':'no-store'}}):new Response('Live execution disabled',{status:403});
    if(pathname.startsWith('/api/live/'))return new Response('Live execution disabled',{status:403});
    if(pathname==='/api/paper/status'||pathname==='/api/paper/control'){
      if(pathname.endsWith('/status')){
        if(request.method!=='GET')return new Response('GET only',{status:405});
        // The private Sites publication reads the canonical Cloudflare account, never starts another paper account.
        if(new URL(request.url).hostname!=='ashare.date')return fetch('https://ashare.date/api/paper/status',{headers:{Accept:'application/json'},signal:AbortSignal.timeout(8000)});
      }else if(request.method!=='POST'||!env.PAPER_CONTROL_KEY||request.headers.get('Authorization')!=='Bearer '+env.PAPER_CONTROL_KEY)return new Response('Unauthorized',{status:401});
      if(!env.MARKET_GOVERNOR)return new Response('Paper storage unavailable',{status:503});
      const stub=env.MARKET_GOVERNOR.get(env.MARKET_GOVERNOR.idFromName('paper-engine-v1'));
      const suite=env.MARKET_GOVERNOR.get(env.MARKET_GOVERNOR.idFromName('paper-suite-engine-v1'));
      if(request.method==='POST')return (async()=>{const text=await request.text();let body;try{body=JSON.parse(text);}catch{return new Response('Invalid JSON',{status:400});}if(!validPaperControl(body))return new Response('Invalid paper control',{status:400});
       // Legacy positions remain under their existing account; retire entries without erasing the journal.
       const old=await stub.fetch(new Request('https://internal/paper/control',{method:'POST',body:JSON.stringify({mode:'paper',action:'pause'})}));if(!old.ok)return old;
       const result=await suite.fetch(new Request('https://internal/paper/suite-control',{method:'POST',body:text}));if(!result.ok)return result;const receipt=await result.json() as Record<string,unknown>;return Response.json({mode:'paper',...receipt,enabled:body.action!=='pause',liveOrdersAllowed:false});})();
      return (async()=>{const [old,next]=await Promise.all([stub.fetch('https://internal/paper/status'),suite.fetch('https://internal/paper/suite-status')]);if(!old.ok)return old;if(!next.ok)return next;const a=await old.json() as Record<string,unknown>,b=await next.json() as Record<string,unknown>;return Response.json({...a,...b,nextAlarm:b.suiteNextAlarm,legacyNextAlarm:a.nextAlarm},{headers:{'Cache-Control':'no-store'}});})();
    }
    if(pathname.startsWith('/api/paper/'))return new Response('Unsupported paper operation',{status:403});
    if(pathname==='/api/venues/snapshot'){
      if(!env.MARKET_GOVERNOR)return new Response('Storage unavailable',{status:503});
      if(!['GET','POST'].includes(request.method))return new Response('Method not allowed',{status:405});
      if(request.method==='POST'&&(!env.VENUES_INGEST_KEY||request.headers.get('Authorization')!=='Bearer '+env.VENUES_INGEST_KEY))return new Response('Unauthorized',{status:401});
      return env.MARKET_GOVERNOR.get(env.MARKET_GOVERNOR.idFromName('extra-venues-v1')).fetch(new Request('https://internal/venues',{method:request.method,...(request.method==='POST'?{body:request.body,duplex:'half'}:{})} as RequestInit));
    }
    if(pathname==='/api/binance/snapshot'||pathname==='/api/binance/diagnostics'){
      if(!env.MARKET_GOVERNOR)return Response.json({error:'行情存储未配置'},{status:503});
      if(pathname.endsWith('diagnostics')){
        if(request.method!=='GET')return new Response('GET only',{status:405});
        return env.MARKET_GOVERNOR.get(env.MARKET_GOVERNOR.idFromName('binance')).fetch('https://internal/diagnostics?provider=binance');
      }
      if(!['GET','POST'].includes(request.method))return new Response('Method not allowed',{status:405});
      if(request.method==='POST'&&(!env.BINANCE_INGEST_KEY||request.headers.get('Authorization')!=='Bearer '+env.BINANCE_INGEST_KEY))return new Response('Unauthorized',{status:401});
      return env.MARKET_GOVERNOR.get(env.MARKET_GOVERNOR.idFromName('binance-public-snapshot-v1')).fetch(new Request('https://internal/binance',{method:request.method,...(request.method==='POST'?{body:request.body,duplex:'half'}:{})} as RequestInit));
    }
    if(new URL(request.url).pathname==='/api/longbridge/reference'){
      if(!env.MARKET_GOVERNOR)return Response.json({error:'长桥存储未配置'},{status:503});
      if(request.method!=='GET'&&request.method!=='POST')return new Response('Method not allowed',{status:405});
      if(request.method==='POST'&&(!env.LONGBRIDGE_INGEST_KEY||request.headers.get('Authorization')!=='Bearer '+env.LONGBRIDGE_INGEST_KEY))return new Response('Unauthorized',{status:401});
      const stub=env.MARKET_GOVERNOR.get(env.MARKET_GOVERNOR.idFromName('longbridge-cash-v1'));
      return stub.fetch(new Request('https://internal/cash',{method:request.method,...(request.method==='POST'?{body:request.body,duplex:'half'}:{} )} as RequestInit));
    }
    let binding = ctx.props?.CONNECTORS;
    // Local preview emulates the same request-scoped capability. This branch and
    // the auxiliary service binding are absent from production builds.
    if (import.meta.env.DEV && !binding && env.CONNECTORS) {
      const preview = env.CONNECTORS;
      const expiresAt = Date.now() + 60_000;
      binding = {
        async getContext() {
          if (Date.now() >= expiresAt) return { status: "request_context_expired" };
          return preview.getContext?.() ?? { status: "binding_unavailable" };
        },
        async invoke(connectorId, actionName, args) {
          if (Date.now() >= expiresAt) {
            return { status: "request_context_expired", message: "This request has expired. Please try again." };
          }
          return preview.invoke(connectorId, actionName, args);
        },
      };
    }
    return runWithMarketBinding(env.MARKET_GOVERNOR, () => runWithConnectorBinding(binding, () => handler.fetch(request, env, ctx)),{provider:env.US_CASH_PROVIDER,key:env.ALPACA_API_KEY,secret:env.ALPACA_API_SECRET,dayFeed:env.ALPACA_DAY_FEED,nightFeed:env.ALPACA_NIGHT_FEED});
  },
};
