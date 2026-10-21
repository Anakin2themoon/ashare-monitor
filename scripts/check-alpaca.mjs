import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadAlpacaReference } from '../lib/alpaca-reference.ts';
import { US_SECURITIES } from '../lib/registry.ts';
const file=fileURLToPath(new URL('../.dev.vars',import.meta.url));
if(existsSync(file))process.loadEnvFile(file);
const config={key:process.env.ALPACA_API_KEY,secret:process.env.ALPACA_API_SECRET,dayFeed:process.env.ALPACA_DAY_FEED??'sip',nightFeed:process.env.ALPACA_NIGHT_FEED??'boats'};
if(!config.key||!config.secret){
 console.error('尚未配置ALPACA_API_KEY/ALPACA_API_SECRET。请在本机.dev.vars或当前进程环境中填写；不要发送到聊天。此次未发出认证请求。');
 process.exitCode=2;
}else{
 const r=await loadAlpacaReference(config,US_SECURITIES.map(a=>a.id));
 console.log(JSON.stringify({checkedAt:new Date().toISOString(),feeds:r.health.map(h=>({source:h.source,ok:h.ok,detail:h.detail})),references:Object.entries(r.aquotes).map(([symbol,q])=>({symbol,source:q.source,session:q.session,sourceTime:new Date(q.sourceTime).toISOString(),ageSeconds:Math.round((Date.now()-q.sourceTime)/1000),delayed:q.delayed})),notice:'此命令只做一次授权读取，不切换线上或本地数据源；成功响应不代表四个时段均已实测。'},null,2));
 if(r.health.some(h=>!h.ok))process.exitCode=1;
}
