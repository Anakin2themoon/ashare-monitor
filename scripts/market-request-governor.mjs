import { publicMarketUrl,compactPublicPayload } from './public-market-route.mjs';
import {DATA_POLICY,referenceInterval} from './data-policy.mjs';
export const GOVERNED_PROVIDERS=['binance','bitget','mexc','gate','tencent'];
export function retryAfterMs(value,now){
 if(!value)return 0;
 if(/^\d+(\.\d+)?$/.test(value))return Math.ceil(Number(value)*1000);
 const date=Date.parse(value);return Number.isFinite(date)?Math.max(0,date-now):0;
}
export function requestPolicy(provider,url,now=Date.now()){
 const u=new URL(url),p=u.pathname,meta=/\/(exchangeInfo|fundingInfo|fundingRate|tradingSchedule|contracts|detail)$/.test(p);
 const funding=p.endsWith('/fundingInfo')||p.endsWith('/fundingRate');
 const weight=provider!=='binance'?1:funding?0:p.endsWith('/klines')?2:p.endsWith('/24hr')?40:p.endsWith('/bookTicker')?5:p.endsWith('/premiumIndex')?(u.searchParams.has('symbol')?1:10):p.endsWith('/depth')?(['5','10','20','50'].includes(u.searchParams.get('limit'))?2:5):p.endsWith('/tradingSchedule')?5:1;
 const ttl=provider==='tencent'?referenceInterval(now):p.endsWith('/detail')?DATA_POLICY.staticMs:meta?DATA_POLICY.fundingMs:['gate','mexc'].includes(provider)?DATA_POLICY.collectorMs:DATA_POLICY.snapshotMs;
 return {interval:provider==='mexc'?5000:provider==='tencent'?1000:250,ttl,weight,funding};
}
export class MarketRequestGovernor {
 diagnostics(provider){const s=this.state[provider];return s?{provider,requests:s.requests,cacheHits:s.cacheHits??0,lastStart:s.lastStart,retryAt:s.until,status:s.status,reason:s.reason,detail:s.detail??'',evidence:s.evidence??null,weightLimit:s.weightLimit,cooling:s.until>this.clock()}: {provider,requests:0,cacheHits:0,cooling:false};}
 constructor({fetcher=(url,options)=>fetch(url,options),clock=Date.now,sleep=ms=>new Promise(r=>setTimeout(r,ms)),state={},save=async(_state)=>{},loadCache=async(_key)=>/** @type {any} */(undefined),saveCache=async(_key,_value)=>{}}={}){
  this.fetcher=fetcher;this.clock=clock;this.sleep=sleep;this.state=state;this.save=save;this.cache=new Map();this.pending=new Map();this.queues=new Map();
  this.loadCache=loadCache;this.saveCache=saveCache;
 }
 async request(provider,target){
  const url=publicMarketUrl(provider,target);
  if(!GOVERNED_PROVIDERS.includes(provider)||!url)return {status:400,body:JSON.stringify({error:'invalid governed public request'}),headers:{}};
  const key=url;
  if(this.pending.has(key))return this.pending.get(key);
  const task=(this.queues.get(provider)??Promise.resolve()).catch(()=>{}).then(()=>this.execute(provider,url));
  this.queues.set(provider,task);this.pending.set(key,task);
  try{return await task;}finally{this.pending.delete(key);}
 }
 async execute(provider,url){
  let now=this.clock();const policy=requestPolicy(provider,url,now);
  const s=this.state[provider]??={lastStart:0,until:0,status:0,reason:'',failures:0,events:[],requests:0,weightLimit:1200};
  // A host-wide circuit takes precedence over cached values: never serve old
  // prices as recovery after an upstream refusal.
  if(s.until>now)return this.blocked(provider,s,now);
  const cached=this.cache.get(url)??await this.loadCache(url);if(cached&&cached.at<=now&&now-cached.at<policy.ttl){this.cache.set(url,cached);s.cacheHits=(s.cacheHits??0)+1;return {...cached.result,headers:{...cached.result.headers,'X-Market-Cache':'HIT','X-Market-Observed-At':String(cached.at)}};}
  await this.sleep(Math.max(0,s.lastStart+policy.interval-now));now=this.clock();
  s.events=s.events.filter(e=>now-e.at<300000);
  const weight=s.events.filter(e=>now-e.at<60000).reduce((sum,e)=>sum+e.weight,0),funding=s.events.filter(e=>e.funding).length;
  if(provider==='binance'&&(weight+policy.weight>s.weightLimit||policy.funding&&funding>=100)){
   s.until=now+60000;s.status=429;s.reason='local-budget';await this.save(this.state);return this.blocked(provider,s,now);
  }
  s.lastStart=now;s.requests++;s.events.push({at:now,weight:policy.weight,funding:policy.funding});await this.save(this.state);
  let response,body,data;
  try{response=await this.fetcher(url,{signal:AbortSignal.timeout(6000),headers:{Accept:'application/json'}});body=await response.text();try{data=JSON.parse(body);}catch{}}
  catch(error){s.failures++;s.until=this.clock()+Math.min(300000,30000*2**Math.min(s.failures-1,4));s.status=502;s.reason='network';s.detail=String(error?.message??'network error').slice(0,140);await this.save(this.state);return this.blocked(provider,s,this.clock());}
  let status=response.status;
  s.evidence={at:this.clock(),path:new URL(url).pathname+new URL(url).search,httpStatus:status,contentType:response.headers.get('content-type'),server:response.headers.get('server'),retryAfter:response.headers.get('retry-after'),usedWeight:response.headers.get('x-mbx-used-weight-1m'),businessCode:data?.code??null};
  if(response.ok&&data&&[-1003,429,510].includes(Number(data.code)))status=429;
  if(status>=400&&status<500&&![403,418,429,451].includes(status)){
   await this.save(this.state);return {status,body:JSON.stringify({error:`${provider} 请求参数或标的错误 HTTP ${status} · ${String(data?.msg??data?.message??'').slice(0,180)}`,reason:'request-error',upstreamStatus:status,code:data?.code??null}),headers:{'Content-Type':'application/json','Cache-Control':'no-store'}};
  }
  if(status>=400){
   s.failures++;
   const base=status===451?86400000:status===403?300000:status===418?120000:status===429?60000:30000;
   const delay=Math.min(status===451?86400000:status===403?3600000:900000,base*2**Math.min(s.failures-1,6));
   s.until=this.clock()+Math.max(delay,retryAfterMs(response.headers.get('retry-after'),this.clock()));
   s.status=status;s.reason=status===451?'eligibility-restricted':status===403?'access-denied':status===429?'rate-limit':status===418?'ip-ban':'upstream';
   const detail=String(data?.msg??data?.message??body??'').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').slice(0,180);s.detail=detail;
   await this.save(this.state);return this.blocked(provider,s,this.clock());
  }
  if(provider==='tencent'?!/v_(sh|sz)\d{6}=/.test(body):!data||data.success===false||data.code&&!['00000',0,200].includes(data.code)){
   s.until=this.clock()+30000;s.status=502;s.reason='invalid-response';await this.save(this.state);return this.blocked(provider,s,this.clock());
  }
  s.failures=0;s.until=0;s.status=0;s.reason='';s.detail='';
  if(provider==='binance'&&Array.isArray(data.rateLimits)){
   const live=data.rateLimits.find(x=>x.rateLimitType==='REQUEST_WEIGHT'&&x.interval==='MINUTE'&&x.intervalNum===1);
   if(Number(live?.limit)>0)s.weightLimit=Math.min(1200,Math.floor(Number(live.limit)*.5));
  }
  // bookTicker's X-MBX-USED-WEIGHT-1M is explicitly documented as inaccurate.
  const used=Number(response.headers.get('x-mbx-used-weight-1m'));
  if(provider==='binance'&&!url.includes('/bookTicker')&&used>=s.weightLimit){s.until=this.clock()+60000;s.status=429;s.reason='observed-weight';}
  await this.save(this.state);
  if(provider==='mexc')body=JSON.stringify(compactPublicPayload(provider,url,data));
  const result={status:200,body,headers:{'Content-Type':provider==='tencent'?'text/plain; charset=utf-8':'application/json','Cache-Control':'no-store','X-Market-Cache':'MISS','X-Market-Observed-At':String(this.clock()),'X-Market-Upstream-Requests':String(s.requests)}};
  const entry={at:this.clock(),result};if(policy.ttl>=30000)await this.saveCache(url,entry);this.cache.set(url,entry);return result;
 }
 blocked(provider,s,now){
  const seconds=Math.max(1,Math.ceil((s.until-now)/1000));
  const label=s.reason==='eligibility-restricted'?'上游451地区或资格限制，停止请求':s.reason==='access-denied'?'上游403访问拒绝，不能判定为频率超限':s.reason==='rate-limit'?'上游429限流':s.reason==='ip-ban'?'上游418封禁':s.reason==='local-budget'?'本地权重预算保护':s.reason==='observed-weight'?'上游权重接近上限':'上游异常';
  return {status:s.status||503,body:JSON.stringify({error:`${provider} ${label}；冷却${seconds}秒后再试；上游累计请求${s.requests}次${s.detail?'；'+s.detail:''}`,provider,reason:s.reason,retryAt:s.until}),headers:{'Content-Type':'application/json','Cache-Control':'no-store','Retry-After':String(seconds),'X-Market-Cache':'BLOCKED','X-Market-Upstream-Requests':String(s.requests)}};
 }
}

// Optional research must leave room for the next minute's market snapshot.
// Ignore bookTicker headers, which can report inaccurate usage.
export function researchBudgetAvailable(diagnostics,now=Date.now()){
 if(diagnostics.cooling)return false;
 const evidence=diagnostics.evidence;
 if(!evidence||now-evidence.at>60000||evidence.path?.includes('/bookTicker'))return true;
 const used=Number(evidence.usedWeight);
 return !Number.isFinite(used)||used<(diagnostics.weightLimit??1200)*.70;
}
