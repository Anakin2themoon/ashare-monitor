import {readFileSync,writeFileSync,renameSync,mkdirSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {retryAfterMs} from './market-request-governor.mjs';

const MINUTE=60_000,HOUR=60*MINUTE;
const url='https://api.hyperliquid.xyz/info';
const defaultDir=fileURLToPath(new URL('../.sites-runtime/hyperliquid/',import.meta.url));

// Independent supervised processes share an egress IP. Each caller gets a
// partition so backfill cannot consume the capacity reserved for live books.
export const HYPERLIQUID_LIMITS={ipWeight:1200,budgets:{books:140,crypto:220,dividends:420,archive:220}};
const types={
 books:['metaAndAssetCtxs','l2Book'],
 crypto:['metaAndAssetCtxs','l2Book','fundingHistory'],
 dividends:['meta','l2Book','candleSnapshot'],
 archive:['fundingHistory'],
};
const roles=Object.keys(types);
const unit=body=>body.type==='fundingHistory'?20:body.type==='candleSnapshot'?60:0;

export function hyperliquidWeight(body,count){
 if(body.type==='l2Book')return 2;
 const per=unit(body);
 if(!per)return 20;
 if(!Number.isSafeInteger(count)||count<0)throw Error('Invalid Hyperliquid response allowance');
 return 20+Math.ceil(count/per);
}

function reservation(body){
 if(body.type==='fundingHistory'||body.type==='candleSnapshot'){
  const request=body.req??body;
  const step=body.type==='fundingHistory'?HOUR:MINUTE;
  const span=request.endTime-request.startTime;
  if(!Number.isSafeInteger(span)||span<0||span>94*24*HOUR||
    (body.type==='candleSnapshot'&&(request.interval!=='1m'||span>200*MINUTE)))throw Error('Invalid Hyperliquid time range');
  return hyperliquidWeight(body,Math.ceil(span/step)+2);
 }
 return hyperliquidWeight(body);
}

const readState=file=>{
 try{return JSON.parse(readFileSync(file,'utf8'));}catch(e){if(e.code==='ENOENT')return null;throw e;}
};

export function hyperliquidUsage(now=Date.now(),directory=defaultDir){
 return Object.fromEntries(roles.map(role=>{
  const state=readState(path.join(directory,role+'.json'));
  const usedWeight=(state?.events??[]).filter(e=>e.at<=now&&now-e.at<MINUTE).reduce((sum,e)=>sum+e.weight,0);
  return [role,{budget:HYPERLIQUID_LIMITS.budgets[role],usedWeight,requests:state?.requests??0,
   status:state?.status??0,retryAt:state?.until>now?state.until:null,lastSuccess:state?.lastSuccess??null}];
 }));
}

export function createHyperliquidReader(role,{
 fetcher=(...args)=>fetch(...args),clock=Date.now,sleep=ms=>new Promise(r=>setTimeout(r,ms)),directory=defaultDir,
}={}){
 if(!roles.includes(role))throw Error('Unknown Hyperliquid caller');
 const file=name=>path.join(directory,name+'.json');
 if(directory)mkdirSync(directory,{recursive:true});
 const state=directory&&readState(file(role))||{events:[],requests:0,until:0,status:0,failures:0};
 const save=()=>{
  if(!directory)return;
  const target=file(role),pending=target+'.'+process.pid+'.tmp';
  writeFileSync(pending,JSON.stringify(state));renameSync(pending,target);
 };
 const ceiling=HYPERLIQUID_LIMITS.budgets[role];
 const trim=now=>{state.events=state.events.filter(e=>e.at<=now&&now-e.at<MINUTE);};
 const used=()=>state.events.reduce((sum,e)=>sum+e.weight,0);
 const retryAt=now=>{
  const global=directory?roles.filter(name=>name!==role).map(name=>readState(file(name))).filter(s=>s&&[403,418,429,451].includes(s.status)):[];
  return Math.max(now,state.until,...global.map(s=>s.until));
 };
 const read=async(body,{signal,waitMs=0,timeoutMs=5000}={})=>{
  if(!types[role].includes(body?.type))throw Error('Unsupported Hyperliquid info request');
  const reserved=reservation(body),deadline=clock()+waitMs;
  // Keep enough headroom for the next directory read, including a restart
  // inside the same minute and before earlier depth reservations expire.
  const budget=role==='books'&&body.type==='l2Book'?ceiling-20:ceiling;
  let event;
  for(;;){
   signal?.throwIfAborted();
   const now=clock(),until=retryAt(now);
   if(until>now)throw Error('Hyperliquid 冷却至 '+new Date(until).toISOString());
   trim(now);
   let total=used();
   if(total+reserved<=budget){
    event={at:now,weight:reserved};
    state.events.push(event);
    state.requests++;
    save();
    break;
   }
   let release=now+MINUTE;
   for(const row of state.events){
    total-=row.weight;
    if(total+reserved<=budget){release=row.at+MINUTE;break;}
   }
   if(reserved>budget||release>deadline||signal)throw Error('Hyperliquid '+role+' 本地权重预算');
   await sleep(Math.max(1,release-now));
  }
  const timeout=AbortSignal.timeout(timeoutMs);
  let response;
  try{
   response=await fetcher(url,{method:'POST',headers:{Accept:'application/json','Content-Type':'application/json'},
    body:JSON.stringify(body),signal:signal?AbortSignal.any([timeout,signal]):timeout});
   if(!response.ok)throw Error('Hyperliquid HTTP '+response.status);
   const data=await response.json();
   if(!data||data.error||(unit(body)&&!Array.isArray(data)))throw Error('Hyperliquid 返回格式异常');
   event.weight=hyperliquidWeight(body,Array.isArray(data)?data.length:0);
   state.failures=0;
   state.lastSuccess=Math.max(state.lastSuccess??0,clock());
   if(state.until<=clock()){state.status=0;state.until=0;}
   save();
   return data;
  }catch(error){
   // A caller deadline should not put the shared exchange into cooldown.
   if(signal?.aborted&&!response)throw error;
   if(!response?.ok&&response){
    const status=response.status,now=clock();
    if([403,418,429,451].includes(status)||status>=500){
     state.failures++;
     const base=status===451?24*HOUR:[403,418].includes(status)?5*MINUTE:MINUTE;
     state.until=Math.max(state.until,now+Math.max(Math.min(24*HOUR,base*2**Math.min(state.failures-1,4)),retryAfterMs(response.headers.get('Retry-After'),now)));
     state.status=status;
    }
   }
   save();
   throw error;
  }
 };
 return {read,diagnostics(){const now=clock();trim(now);return {role,budget:ceiling,usedWeight:used(),requests:state.requests,status:state.status,retryAt:retryAt(now),lastSuccess:state.lastSuccess??0};}};
}
