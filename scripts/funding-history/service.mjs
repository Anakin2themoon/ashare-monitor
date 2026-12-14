import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';import {spawn} from 'node:child_process';
import {nextRun} from './freshness.mjs';
import {publishCachedHistory} from './publish.mjs';
const scriptDir=path.dirname(fileURLToPath(import.meta.url)),root=path.resolve(scriptDir,'../..'),directory=path.join(root,'.sites-runtime/funding-history');
fs.mkdirSync(directory,{recursive:true});
const serviceLock=path.join(directory,'service.lock');let handle;
try{handle=fs.openSync(serviceLock,'wx');fs.writeFileSync(handle,JSON.stringify({pid:process.pid,at:Date.now()}));}catch{throw Error('History service already has a lock; inspect its owning process');}
let child=null,stop=false,nextBackfill=0;
const cleanup=()=>{try{fs.closeSync(handle);fs.unlinkSync(serviceLock);}catch{}};
process.on('exit',cleanup);for(const sig of ['SIGINT','SIGTERM'])process.on(sig,()=>{stop=true;child?.kill(sig);});
const log=message=>fs.appendFileSync(path.join(directory,'service.log'),new Date().toISOString()+' '+message+'\n');
try{
 while(!stop){
  if(!child&&Date.now()>=nextBackfill){
   const lockFile=path.join(directory,'backfill.lock');
   if(!fs.existsSync(lockFile)){
    const output=fs.openSync(path.join(directory,'backfill.log'),'a');child=spawn(process.execPath,[path.join(scriptDir,'backfill.mjs')],{cwd:root,windowsHide:true,stdio:['ignore',output,output]});fs.closeSync(output);
    log('started backfill '+child.pid);child.once('exit',code=>{log('backfill exited '+code);child=null;nextBackfill=nextRun(Date.now(),code===0);});
   }else{
    // Never infer death from a heartbeat age. Only an OS-confirmed missing
    // PID allows reclaiming this single owned lock file.
    try{const owner=JSON.parse(fs.readFileSync(lockFile,'utf8'));if(Number.isSafeInteger(owner.pid)&&owner.pid>0){try{process.kill(owner.pid,0);}catch(e){if(e.code==='ESRCH'){fs.unlinkSync(lockFile);log('removed lock for OS-confirmed exited PID '+owner.pid);}}}}catch(e){log('backfill lock inspection '+e.message);}
   }
  }
  try{const receipt=await publishCachedHistory();if(receipt.uploaded||receipt.errors?.length)log('published '+JSON.stringify(receipt));}catch(e){log('publish '+e.message);}
  fs.writeFileSync(path.join(directory,'service-status.json'),JSON.stringify({pid:process.pid,updatedAt:Date.now(),childPid:child?.pid??null,nextBackfill}));
  if(!stop)await new Promise(r=>setTimeout(r,child?15000:60000));
 }
}finally{cleanup();}
