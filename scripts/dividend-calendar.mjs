import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {watch,validCalendar,DAY} from '../lib/dividend-calendar.mjs';
const execute=promisify(execFile);
const cache=new URL('../.sites-runtime/dividend-calendar.json',import.meta.url);
const state={};
try{
 const saved=JSON.parse(fs.readFileSync(cache,'utf8'));
 if(validCalendar(saved,Date.now()))Object.assign(state,saved);
}catch{}
export function normalize(k,list,at){
 if(!Array.isArray(list)||!list.length)throw Error('missing distribution history');
 const events=list.slice(0,30).map(e=>{
  const m=/^每股(特别)?派息\s*([\d.]+)\s+USD$/.exec(e.desc);
  if(e.symbol!==k+'.US'||!m)throw Error('unsupported amount or identifier');
  return [e.ex_date.replaceAll('.','-'),Number(m[2]),!!m[1]];
 });
 const record={at,events};
 if(!validCalendar({[k]:record},at))throw Error('invalid record');
 return record;
}
const attempts={};
export function calendarSnapshot(){
 const now=Date.now();
 return Object.fromEntries(Object.entries(state).filter(([,v])=>v.at<=now&&now-v.at<DAY));
}
export async function refreshCalendar(){
 const now=Date.now();
 const k=watch.find(s=>(!state[s]||now-state[s].at>=DAY/4)&&now-(attempts[s]??0)>900000);
 if(!k)return false;
 attempts[k]=now;
 try{
  const {stdout}=await execute('longbridge',['dividend',k+'.US','--lang','zh-CN','--format','json'],{
   timeout:12000,windowsHide:true,env:{...process.env,LONGBRIDGE_REGION:'global'}});
  state[k]=normalize(k,JSON.parse(stdout).list,Date.now());
  fs.writeFileSync(cache,JSON.stringify(state));
  console.log('Distribution calendar '+k+' '+state[k].events.length);
 }catch(e){console.warn('Distribution unavailable '+k+' '+(e.code??e.message.split('\n')[0]));}
 return true;
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 for(let i=0;i<watch.length&&await refreshCalendar();i++)await new Promise(r=>setTimeout(r,1850));
}
