import {binanceShadowId} from '../workers/binance-shadow';
import {edgePublicRead} from '../lib/public-read-cache';
import {releaseVersion} from '../lib/release-version';
import handler from "vinext/server/fetch-handler";
import { runWithConnectorBinding } from "../lib/connector-context";
import type { ConnectorBinding } from "../lib/connector-contract.mjs";
import { runWithMarketBinding } from '../lib/market-binding';
import {marketRoute} from '../lib/market-route';
import {historyRoute} from '../lib/funding-history-storage';
export { MarketGovernor } from '../workers/market-governor';

export default {
  async scheduled(event:ScheduledController,env:Cloudflare.Env,ctx:ExecutionContext){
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
    // The release build bakes the commit in, so this cannot go missing with a static file.
    if(pathname==='/version.json'){
      const version=releaseVersion(import.meta.env.VITE_RELEASE_COMMIT);
      return Response.json(version??{error:'本次构建没有版本信息'},{status:version?200:404,headers:{'Cache-Control':'no-store'}});
    }
    if(pathname==='/api/dividend-pairs'){
      if(!env.MARKET_GOVERNOR)return new Response('Storage unavailable',{status:503});
      if(!['GET','POST'].includes(request.method))return new Response('Method not allowed',{status:405});
      if(request.method==='POST'&&(!env.VENUES_INGEST_KEY||request.headers.get('Authorization')!=='Bearer '+env.VENUES_INGEST_KEY))return new Response('Unauthorized',{status:401});
      return env.MARKET_GOVERNOR.get(env.MARKET_GOVERNOR.idFromName('dividend-pairs-v1')).fetch(new Request('https://internal/dividend-pairs',{method:request.method,...(request.method==='POST'?{body:request.body,duplex:'half'}:{})} as RequestInit));
    }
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
    if(/^\/api\/(paper|live)(\/|$)/.test(pathname))return Response.json({error:'交易模块已下线'},{status:410,headers:{'Cache-Control':'no-store'}});
    if(pathname==='/api/venues/snapshot'){
      if(!env.MARKET_GOVERNOR)return new Response('Storage unavailable',{status:503});
      if(!['GET','POST'].includes(request.method))return new Response('Method not allowed',{status:405});
      if(request.method==='POST'&&(!env.VENUES_INGEST_KEY||request.headers.get('Authorization')!=='Bearer '+env.VENUES_INGEST_KEY))return new Response('Unauthorized',{status:401});
      return env.MARKET_GOVERNOR.get(env.MARKET_GOVERNOR.idFromName('extra-venues-v1')).fetch(new Request('https://internal/venues',{method:request.method,...(request.method==='POST'?{body:request.body,duplex:'half'}:{})} as RequestInit));
    }
    if(pathname==='/api/crypto-funding'||pathname==='/api/dividends'||pathname==='/api/binance/snapshot'||pathname==='/api/binance/diagnostics'){
      if(!env.MARKET_GOVERNOR)return Response.json({error:'行情存储未配置'},{status:503});
      if(pathname.endsWith('diagnostics')){
        if(request.method!=='GET')return new Response('GET only',{status:405});
        return env.MARKET_GOVERNOR.get(env.MARKET_GOVERNOR.idFromName('binance')).fetch('https://internal/diagnostics?provider=binance');
      }
      if(!['GET','POST'].includes(request.method))return new Response('Method not allowed',{status:405});
      if(request.method==='POST'&&(!env.BINANCE_INGEST_KEY||request.headers.get('Authorization')!=='Bearer '+env.BINANCE_INGEST_KEY))return new Response('Unauthorized',{status:401});
      const desk=pathname==='/api/crypto-funding'?'crypto-funding':pathname==='/api/dividends'?'dividends':null;
      return env.MARKET_GOVERNOR.get(env.MARKET_GOVERNOR.idFromName(desk?desk+'-v1':'binance-public-snapshot-v1')).fetch(new Request(desk?'https://internal/'+desk:'https://internal/binance',{method:request.method,...(request.method==='POST'?{body:request.body,duplex:'half'}:{})} as RequestInit));
    }
    const momentum=new URL(request.url).pathname==='/api/longbridge/momentum';
    if(momentum||new URL(request.url).pathname==='/api/longbridge/reference'){
      if(!env.MARKET_GOVERNOR)return Response.json({error:'长桥存储未配置'},{status:503});
      if(request.method!=='GET'&&request.method!=='POST')return new Response('Method not allowed',{status:405});
      if(request.method==='POST'&&(!env.LONGBRIDGE_INGEST_KEY||request.headers.get('Authorization')!=='Bearer '+env.LONGBRIDGE_INGEST_KEY))return new Response('Unauthorized',{status:401});
      const stub=env.MARKET_GOVERNOR.get(env.MARKET_GOVERNOR.idFromName('longbridge-cash-v1'));
      return stub.fetch(new Request(momentum?'https://internal/momentum':'https://internal/cash',{method:request.method,...(request.method==='POST'?{body:request.body,duplex:'half'}:{} )} as RequestInit));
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
