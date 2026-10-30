import fs from 'node:fs';
const action=process.argv[2]??'status';
if(!['status','pause','resume'].includes(action))throw Error('Only paper status / pause / resume supported');
const origin='https://ashare.date';
let response;
if(action==='status')response=await fetch(origin+'/api/paper/status',{signal:AbortSignal.timeout(12000)});
else{
 const config=JSON.parse(fs.readFileSync(new URL('../.sites-runtime/paper-control.json',import.meta.url),'utf8'));
 if(config.origin!==origin||typeof config.key!=='string'||config.key.length<32)throw Error('Invalid paper-only operator configuration');
 response=await fetch(origin+'/api/paper/control',{method:'POST',headers:{Authorization:'Bearer '+config.key,'Content-Type':'application/json'},body:JSON.stringify({mode:'paper',action}),signal:AbortSignal.timeout(30000)});
 if(!response.ok)throw Error('Paper operator HTTP '+response.status);
 response=await fetch(origin+'/api/paper/status',{signal:AbortSignal.timeout(12000)});
}
if(!response.ok)throw Error('Paper operator HTTP '+response.status);
const data=await response.json(),state=data.state??data;
console.log(JSON.stringify({mode:state.mode,legacyEnabled:state.enabled,halted:state.halted,balance:state.balance,equity:state.equity,ticks:state.ticks,lastTick:state.lastTick,open:state.positions?.filter(p=>p.status==='OPEN').length,suite:data.suite?{enabled:data.suite.enabled,lastTick:data.suite.lastTick,ticks:data.suite.ticks,books:Object.values(data.suite.books).map(b=>({id:b.id,enabled:b.enabled,halted:b.halted,equity:b.equity,open:b.positions.filter(p=>p.status==='OPEN').length}))}:null,nextAlarm:data.nextAlarm,liveOrdersAllowed:false}));
