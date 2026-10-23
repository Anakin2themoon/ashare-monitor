import fs from 'node:fs';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import {US_SECURITIES} from '../lib/registry.ts';
const root=fileURLToPath(new URL('../',import.meta.url));
const config=JSON.parse(fs.readFileSync(path.join(root,'.sites-runtime/longbridge-collector.json'),'utf8'));
if(config.endpoint!=='https://ashare.date/api/longbridge/reference'||typeof config.ingestKey!=='string'||config.ingestKey.length<32)throw Error('Collector configuration invalid');
const lockPath=path.join(root,'.sites-runtime/longbridge-collector.pid');
if(fs.existsSync(lockPath)){const pid=Number(fs.readFileSync(lockPath,'utf8'));try{process.kill(pid,0);console.log('Collector already running');process.exit(0);}catch{}}
fs.writeFileSync(lockPath,String(process.pid));
process.on('exit',()=>{try{if(fs.readFileSync(lockPath,'utf8')===String(process.pid))fs.unlinkSync(lockPath);}catch{}});
const symbols=US_SECURITIES.map(s=>s.code);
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
 const rows=[],errors=[];for(let i=0;i<symbols.length;i+=50){try{const result=await quote(symbols.slice(i,i+50));if(!Array.isArray(result))throw Error('Invalid quote result');rows.push(...result);}catch(e){errors.push('batch '+Math.floor(i/50)+': '+e.message);}}
 if(!rows.length)throw Error('No valid cash coverage');
 const trim=q=>q?{last_done:q.last_done,timestamp:q.timestamp}:null;
 const clean=rows.filter(r=>symbols.includes(r.symbol)).map(r=>({symbol:r.symbol,...trim(r),pre_market_quote:trim(r.pre_market_quote),post_market_quote:trim(r.post_market_quote),overnight_quote:trim(r.overnight_quote)}));
 const response=await fetch(config.endpoint,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+config.ingestKey},body:JSON.stringify({rows:clean,collectedAt:Date.now()}),signal:AbortSignal.timeout(12000)});
 if(!response.ok)throw Error('Cash upload HTTP '+response.status);
 const receipt=await response.json();console.log(new Date().toISOString()+' Longbridge upload '+receipt.count+'/'+symbols.length+(errors.length?' partial '+errors.join(';'):''));
}
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{stopping=true;child?.stdin.end();});
do{const start=Date.now();try{await sample();}catch(e){console.error(new Date().toISOString()+' '+e.message);}
 if(process.argv.includes('--once'))break;
 if(!stopping)await new Promise(resolve=>setTimeout(resolve,Math.max(1000,10000-(Date.now()-start))));
}while(!stopping);
child?.stdin.end();
