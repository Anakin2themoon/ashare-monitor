import fs from 'node:fs';
import {DATA_POLICY,nextSampleDelay,sampleDue} from './data-policy.mjs';
import path from 'node:path';
import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import {fetchUsdtUsd} from '../lib/usdt-usd-reference.ts';
import {SECURITIES,US_SECURITIES} from '../lib/registry.ts';
import {dailyCollector} from './momentum-closes.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const config=JSON.parse(fs.readFileSync(path.join(root,'.sites-runtime/longbridge-collector.json'),'utf8'));
if(config.endpoint!=='https://ashare.date/api/longbridge/reference'||typeof config.ingestKey!=='string'||config.ingestKey.length<32)throw Error('Collector configuration invalid');
const lockPath=path.join(root,'.sites-runtime/longbridge-collector.pid');
if(fs.existsSync(lockPath)){const pid=Number(fs.readFileSync(lockPath,'utf8'));try{process.kill(pid,0);console.log('Collector already running');process.exit(0);}catch{}}
fs.writeFileSync(lockPath,String(process.pid));
process.on('exit',()=>{try{if(fs.readFileSync(lockPath,'utf8')===String(process.pid))fs.unlinkSync(lockPath);}catch{}});
const benchmarks=['QQQ.US','SPY.US'];
const symbols=[...US_SECURITIES.map(s=>s.code),'3308.HK',...benchmarks];
const cnSymbols=SECURITIES.map(s=>s.code).filter(code=>/\.(SH|SZ)$/.test(code));
const updateCloses=dailyCollector(config);
const execute=promisify(execFile);let hkdFx=null,lastFxAttempt=0;
async function sampleFx(){
 if(!sampleDue(lastFxAttempt,DATA_POLICY.fxMs))return;lastFxAttempt=Date.now();
 try{
  const [fx,t]=await Promise.all([execute(config.cli,['exchange-rate','--format','json'],{windowsHide:true,timeout:10000,maxBuffer:1000000}),fetchUsdtUsd()]);
  const rate=JSON.parse(fx.stdout).exchanges?.find(x=>x.base_currency==='USD'&&x.other_currency==='HKD'),usdPerHkd=Number(rate?.average_rate),now=Date.now();
  if(!Number.isFinite(usdPerHkd)||usdPerHkd<=0)throw Error('Invalid HKD conversion');
  hkdFx={usdPerHkd,hkdObservedAt:now,usdPerUsdtBid:t.bid,usdPerUsdtAsk:t.ask,usdtObservedAt:t.observedAt,usdtTradeTime:t.tradeTime,usdtSource:t.source};
 }catch(e){console.error('HK reference FX unavailable: '+e.message);}
}
let child,seq=0,pending=new Map(),stopping=false;
function connect(){
 child=spawn(config.cli,['serve'],{windowsHide:true,env:{...process.env,LONGBRIDGE_ENABLE_OVERNIGHT:'true'},stdio:['pipe','pipe','pipe']});
 const lines=createInterface({input:child.stdout});
 lines.on('line',line=>{try{const msg=JSON.parse(line),job=pending.get(msg.id);if(job){pending.delete(msg.id);clearTimeout(job.timer);msg.error?job.reject(Error('Longbridge quote request failed')):job.resolve(msg.result);}}catch{}});
 child.stderr.on('data',()=>{});
 child.stdin.on('error',()=>{});
 child.on('error',()=>{});
 child.on('exit',()=>{child=null;for(const job of pending.values()){clearTimeout(job.timer);job.reject(Error('Longbridge connection exited'));}pending.clear();});
}
function quote(batch){return new Promise((resolve,reject)=>{
 if(!child)connect();const id=++seq;
 const timer=setTimeout(()=>{pending.delete(id);reject(Error('Longbridge quote timeout'));child?.kill();},20000);
 pending.set(id,{resolve,reject,timer});
 child.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method:'quote.quote',params:{symbols:batch}})+'\n',e=>{if(e){clearTimeout(timer);pending.delete(id);reject(Error('Longbridge input failed'));}});
});}
async function sample(){
 await sampleFx();
 const rows=[],errors=[];for(let i=0;i<symbols.length;i+=50){try{const result=await quote(symbols.slice(i,i+50));if(!Array.isArray(result))throw Error('Invalid quote result');rows.push(...result);await new Promise(r=>setTimeout(r,300));}catch(e){errors.push('batch '+Math.floor(i/50)+': '+e.message);}}
 let cnRows=[];
 try{
  const result=await quote(cnSymbols);
  cnRows=result.filter(r=>cnSymbols.includes(r.symbol)).map(({symbol,last_done,timestamp})=>({symbol,last_done,timestamp}));
 }catch{errors.push('A-share quote unavailable');}
 if(!rows.length)throw Error('No valid cash coverage');
 const trim=q=>q?{last_done:q.last_done,timestamp:q.timestamp}:null;
 const clean=rows.filter(r=>symbols.includes(r.symbol)).map(r=>({symbol:r.symbol,...trim(r),pre_market_quote:trim(r.pre_market_quote),post_market_quote:trim(r.post_market_quote),overnight_quote:trim(r.overnight_quote)}));
 const payload={cnRows,rows:clean.filter(r=>!benchmarks.includes(r.symbol)),benchmarks:clean.filter(r=>benchmarks.includes(r.symbol)),collectedAt:Date.now(),hkdFx};
 const response=await fetch(config.endpoint,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+config.ingestKey},body:JSON.stringify(payload),signal:AbortSignal.timeout(12000)});
 if(!response.ok){if(response.status===400)fs.writeFileSync(path.join(root,'.sites-runtime/longbridge-rejected-public.json'),JSON.stringify(payload));throw Error('Cash upload HTTP '+response.status+' '+(await response.text()).slice(0,200));}
 const receipt=await response.json();console.log(new Date().toISOString()+' Longbridge upload '+receipt.count+'/'+US_SECURITIES.length+' US + '+clean.filter(r=>r.symbol==='3308.HK').length+' HK'+(errors.length?' partial '+errors.join(';'):''));
}
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{stopping=true;child?.stdin.end();});
do{const start=Date.now();try{await sample();}catch(e){console.error(new Date().toISOString()+' '+e.message);}
 if(process.argv.includes('--once'))break;
 updateCloses();
 if(!stopping)await new Promise(resolve=>setTimeout(resolve,nextSampleDelay(DATA_POLICY.collectorMs)));
}while(!stopping);
child?.stdin.end();
