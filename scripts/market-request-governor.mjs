import { publicMarketUrl,compactPublicPayload } from './public-market-route.mjs';
import {BINANCE_COLLECTION as BINANCE,DATA_POLICY,referenceInterval} from './data-policy.mjs';
export const GOVERNED_PROVIDERS=['binance','bitget','mexc','gate','tencent'];
const fromBinance=provider=>provider==='binance'||provider==='binance-spot';
export function retryAfterMs(value,now){
 if(!value)return 0;
 if(/^\d+(\.\d+)?$/.test(value))return Math.ceil(Number(value)*1000);
 const date=Date.parse(value);return Number.isFinite(date)?Math.max(0,date-now):0;
}
export function binanceBanUntil(status, detail, now){
 if(status!==418)return 0;
 const expiry=Number(/banned until (\d{13})/i.exec(detail??'')?.[1]);
 return Number.isSafeInteger(expiry)&&expiry>now?expiry:0;
}
export function requestPolicy(provider,url,now=Date.now()){
 const u=new URL(url),p=u.pathname,meta=/\/(exchangeInfo|fundingInfo|fundingRate|tradingSchedule|contracts|detail)$/.test(p);
 if(provider==='binance-spot')return {interval:BINANCE.requestSpacingMs,ttl:DATA_POLICY.fxMs,weight:2,funding:null};
 if(provider==='binance')return binancePolicy(u);
 const ttl=provider==='tencent'?referenceInterval(now):p.endsWith('/detail')?DATA_POLICY.staticMs:meta?DATA_POLICY.fundingMs:['gate','mexc'].includes(provider)?DATA_POLICY.collectorMs:DATA_POLICY.snapshotMs;
 return {interval:provider==='mexc'?5000:provider==='tencent'?1000:250,ttl,weight:1,funding:null};
}

function binancePolicy(url){
 const path=url.pathname,limit=Number(url.searchParams.get('limit')),single=url.searchParams.has('symbol');
 const policy={interval:BINANCE.requestSpacingMs,ttl:DATA_POLICY.snapshotMs};
 switch(path){
  case '/fapi/v1/exchangeInfo': return {...policy,ttl:BINANCE.metadataMs,weight:1,funding:null};
  case '/fapi/v1/fundingInfo': return {...policy,ttl:BINANCE.metadataMs,weight:0,funding:'shared'};
  case '/fapi/v1/fundingRate': return {...policy,ttl:BINANCE.supplementalMs,weight:0,funding:limit>200?'large':'shared'};
  case '/fapi/v1/tradingSchedule': return {...policy,ttl:BINANCE.supplementalMs,weight:5,funding:null};
  case '/fapi/v1/ticker/24hr': return {...policy,weight:single?1:40,funding:null};
  case '/fapi/v1/ticker/bookTicker': return {...policy,weight:single?2:5,funding:null};
  case '/fapi/v1/premiumIndex': return {...policy,weight:single?1:10,funding:null};
  case '/fapi/v1/assetIndex': return {...policy,weight:single?1:10,funding:null};
  case '/fapi/v1/openInterest': return {...policy,ttl:BINANCE.openInterestMs,weight:1,funding:null};
  case '/fapi/v1/depth': return {...policy,weight:limit<=50?2:limit<=100?5:limit<=500?10:20,funding:null};
  case '/fapi/v1/klines': return {...policy,weight:limit<100?1:limit<500?2:limit<=1000?5:10,funding:null};
  default: throw Error('Missing Binance weight policy for '+path);
 }
}

function binanceUsage(state,now){
 const recent=state.events.filter(e=>now-e.at>=0&&now-e.at<60_000);
 const local=recent.reduce((sum,e)=>sum+e.weight,0);
 const upstream=state.weightHeader;
 const sameMinute=upstream&&upstream.at<=now&&Math.floor(upstream.at/60_000)===Math.floor(now/60_000);
 const estimated=sameMinute?upstream.used+recent.filter(e=>e.at>upstream.requestAt).reduce((sum,e)=>sum+e.weight,0):0;
 return Math.max(local,estimated);
}

function fundingLimit(group){return BINANCE.fundingBudget.collector[group];}
function fundingEvents(state,group,now){
 return state.events.filter(e=>now-e.at>=0&&now-e.at<BINANCE.fundingWindowMs&&(e.funding===group||e.funding===true));
}
export class MarketRequestGovernor {
 diagnostics(provider){
  const s=this.state[provider],now=this.clock();
  if(!s)return {provider,requests:0,cacheHits:0,cooling:false};
  return {provider,requests:s.requests,cacheHits:s.cacheHits??0,lastStart:s.lastStart,retryAt:s.until,status:s.status,
   reason:s.reason,detail:s.detail??'',evidence:s.evidence??null,weightLimit:s.weightLimit,cooling:s.until>now,
   estimatedWeight:fromBinance(provider)?binanceUsage(s,now):null,
   fundingRequests:provider==='binance'?{shared:fundingEvents(s,'shared',now).length,large:fundingEvents(s,'large',now).length}:null};
 }
 constructor({fetcher=(url,options)=>fetch(url,options),clock=Date.now,sleep=ms=>new Promise(r=>setTimeout(r,ms)),state={},save=async(_state)=>{},loadCache=async(_key)=>/** @type {any} */(undefined),saveCache=async(_key,_value)=>{}}={}){
  this.fetcher=fetcher;this.clock=clock;this.sleep=sleep;this.state=state;this.save=save;this.cache=new Map();this.pending=new Map();this.queues=new Map();
  this.loadCache=loadCache;this.saveCache=saveCache;
 }
 async request(provider,target){
  const url=publicMarketUrl(provider,target);
  if((!GOVERNED_PROVIDERS.includes(provider)&&provider!=='binance-spot')||!url)return {status:400,body:JSON.stringify({error:'invalid governed public request'}),headers:{}};
  const key=url;
  if(this.pending.has(key))return this.pending.get(key);
  const task=(this.queues.get(provider)??Promise.resolve()).catch(()=>{}).then(()=>this.execute(provider,url));
  this.queues.set(provider,task);this.pending.set(key,task);
  try{return await task;}finally{this.pending.delete(key);}
 }
 async execute(provider,url){
  let now=this.clock();const policy=requestPolicy(provider,url,now);
  const s=this.state[provider]??={lastStart:0,until:0,status:0,reason:'',failures:0,events:[],requests:0,weightLimit:BINANCE.bootstrapWeightLimit};
  // A host-wide circuit takes precedence over cached values: never serve old
  // prices as recovery after an upstream refusal.
  const upstreamBan=provider==='binance'?binanceBanUntil(s.status,s.detail,now):0;
  if(upstreamBan>s.until){s.until=upstreamBan;await this.save(this.state);}
  if(s.until>now)return this.blocked(provider,s,now);
  const cached=this.cache.get(url)??await this.loadCache(url);if(cached&&cached.at<=now&&now-cached.at<policy.ttl){this.cache.set(url,cached);s.cacheHits=(s.cacheHits??0)+1;return {...cached.result,headers:{...cached.result.headers,'X-Market-Cache':'HIT','X-Market-Observed-At':String(cached.at)}};}
  await this.sleep(Math.max(0,s.lastStart+policy.interval-now));now=this.clock();
  s.events=s.events.filter(e=>now-e.at<BINANCE.fundingWindowMs);
  if(fromBinance(provider)){
   const window=policy.funding&&s.fundingCooldowns?.[policy.funding];
   if(window?.until>now)return this.blocked(provider,window,now);
   if(policy.funding){
    const events=fundingEvents(s,policy.funding,now),limit=fundingLimit(policy.funding);
    if(events.length>=limit){
     const until=events[events.length-limit].at+BINANCE.fundingWindowMs;
     return this.blocked(provider,{...s,until,status:429,reason:'local-budget',detail:'资金费 '+policy.funding+' 请求额度'},now);
    }
   }
   if(binanceUsage(s,now)+policy.weight>s.weightLimit)
    return this.blocked(provider,{...s,until:now+60000,status:429,reason:'local-budget',detail:'IP 请求权重额度'},now);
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
   const failureAt=this.clock();
   const detail=String(data?.msg??data?.message??body??'').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').slice(0,180);
   const until=Math.max(failureAt+delay,failureAt+retryAfterMs(response.headers.get('retry-after'),failureAt),binanceBanUntil(status,detail,failureAt));
   // Binance documents separate endpoint quotas for funding history. A 429
   // there must not pause unrelated live price reads below the IP weight cap.
   if(provider==='binance'&&status===429&&policy.funding&&binanceUsage(s,failureAt)<s.weightLimit){
    const cooldown={...s,until,status,reason:'rate-limit',detail};
    (s.fundingCooldowns??={})[policy.funding]={until,status,reason:'rate-limit',requests:s.requests,detail};
    await this.save(this.state);return this.blocked(provider,cooldown,failureAt);
   }
   s.until=until;
   s.status=status;s.reason=status===451?'eligibility-restricted':status===403?'access-denied':status===429?'rate-limit':status===418?'ip-ban':'upstream';
   s.detail=detail;
   await this.save(this.state);return this.blocked(provider,s,this.clock());
  }
  if(provider==='tencent'?!/v_(sh|sz)\d{6}=/.test(body):!data||data.success===false||data.code&&!['00000',0,200].includes(data.code)){
   s.until=this.clock()+30000;s.status=502;s.reason='invalid-response';await this.save(this.state);return this.blocked(provider,s,this.clock());
  }
  s.failures=0;s.until=0;s.status=0;s.reason='';s.detail='';
  if(fromBinance(provider)&&Array.isArray(data.rateLimits)){
   const live=data.rateLimits.find(x=>x.rateLimitType==='REQUEST_WEIGHT'&&x.interval==='MINUTE'&&x.intervalNum===1);
   if(Number(live?.limit)>0)s.weightLimit=Math.min(BINANCE.bootstrapWeightLimit,Math.floor(Number(live.limit)*BINANCE.ipBudgetFraction));
  }
  // bookTicker's X-MBX-USED-WEIGHT-1M is explicitly documented as inaccurate.
  const rawWeight=response.headers.get('x-mbx-used-weight-1m');
  const responseAt=this.clock();
  if(fromBinance(provider)&&!url.includes('/bookTicker')&&rawWeight!==null&&/^\d+$/.test(rawWeight)){
   const used=Number(rawWeight);
   s.weightHeader={used,at:responseAt,requestAt:now};
   if(used>=s.weightLimit){s.until=responseAt+60000;s.status=429;s.reason='observed-weight';}
  }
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
 if(Number.isFinite(diagnostics.estimatedWeight))return diagnostics.estimatedWeight<(diagnostics.weightLimit??BINANCE.bootstrapWeightLimit)*.70;
 const evidence=diagnostics.evidence;
 if(!evidence||now-evidence.at>60000||evidence.path?.includes('/bookTicker'))return true;
 const used=Number(evidence.usedWeight);
 return !Number.isFinite(used)||used<(diagnostics.weightLimit??1200)*.70;
}
