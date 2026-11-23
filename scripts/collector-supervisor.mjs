import fs from 'node:fs';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';

// Child stderr is diagnostic data, not a PowerShell NativeCommandError.
/** @param {{launch:()=>any,log?:(text:string)=>void,save?:(state:any)=>void,now?:()=>number,delay?:(fn:()=>void,ms:number)=>any,cancel?:(timer:any)=>void,stallMs?:number,retryMs?:number}} options */
export function createCollectorSupervisor({launch,log=()=>{},save=()=>{},now=Date.now,delay=(fn,ms)=>setTimeout(fn,ms),cancel=clearTimeout,stallMs=180000,retryMs=10000}){
 let child=null,retry=null,stopped=false,terminating=false,startedAt=0,lastUpload=0,lastActivity=0,restarts=0,lastExit=null;
 const state=()=>({pid:child?.pid??null,startedAt,lastUpload,lastActivity,restarts,lastExit,stopped,terminating});
 const persist=()=>save(state());
 function start(){if(stopped||child)return;startedAt=now();lastUpload=0;lastActivity=now();terminating=false;const proc=launch();child=proc;log('supervisor start '+proc.pid);persist();
  proc.stdout.on('data',bytes=>{lastActivity=now();const text=String(bytes);log(text);if(/Binance upload \d|Longbridge upload \d|\d{4}-\d\d-\d\dT\S+ Bitget /.test(text))lastUpload=now();persist();});
  proc.stderr.on('data',bytes=>{lastActivity=now();log('stderr '+String(bytes));persist();});
  proc.on('error',error=>log('child process error '+error.message));
  proc.on('close',(code,signal)=>{if(child!==proc)return;child=null;lastExit={at:now(),code,signal};persist();log('supervisor child closed; retry in '+retryMs+'ms');if(!stopped){restarts++;retry=delay(start,retryMs);}});
 }
 function tick(){if(child&&!terminating&&now()-Math.max(lastActivity,lastUpload,startedAt)>stallMs){terminating=true;log('supervisor no activity for '+stallMs+'ms; restarting owned child '+child.pid);child.kill();}persist();}
 function stop(){stopped=true;if(retry)cancel(retry);child?.kill();persist();}
 return {start,tick,stop,state};
}
function main(){
 const name=process.argv[2];if(!['binance','extra-venues','longbridge'].includes(name))throw Error('Known collector name required');
 const root=fileURLToPath(new URL('../',import.meta.url)),dir=path.join(root,'.sites-runtime'),lock=path.join(dir,name+'-supervisor.pid');
 if(fs.existsSync(lock)){try{process.kill(Number(fs.readFileSync(lock,'utf8')),0);return;}catch{}}
 fs.writeFileSync(lock,String(process.pid));
 const append=text=>fs.appendFileSync(path.join(dir,name+'-supervisor.log'),new Date().toISOString()+' '+text.trimEnd()+'\n');
 const supervisor=createCollectorSupervisor({launch:()=>spawn(process.execPath,[...(name==='longbridge'?['--experimental-strip-types']:[]),path.join(root,'scripts',name+'-collector.mjs')],{cwd:root,env:process.env,windowsHide:true,stdio:['ignore','pipe','pipe']}),log:append,save:s=>fs.writeFileSync(path.join(dir,name+'-supervisor.json'),JSON.stringify({...s,routeId:process.env.ASHARE_ROUTE_ID??null,supervisorPid:process.pid,updatedAt:Date.now()}))});
 supervisor.start();const timer=setInterval(supervisor.tick,15000);
 for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{clearInterval(timer);supervisor.stop();});
 process.on('exit',()=>{try{if(fs.readFileSync(lock,'utf8')===String(process.pid))fs.unlinkSync(lock);}catch{}});
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href)main();
