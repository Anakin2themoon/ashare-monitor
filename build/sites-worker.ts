import handler from "vinext/server/fetch-handler";
import { runWithConnectorBinding } from "../lib/connector-context";
import type { ConnectorBinding } from "../lib/connector-contract.mjs";
import { runWithMarketBinding } from '../lib/market-binding';
export { MarketGovernor } from '../workers/market-governor';

export default {
  fetch(request: Request, env: Cloudflare.Env, ctx: ExecutionContext<{ CONNECTORS?: ConnectorBinding }>) {
    const pathname=new URL(request.url).pathname;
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
