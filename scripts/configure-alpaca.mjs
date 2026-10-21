import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {parseEnv} from 'node:util';
import {loadAlpacaReference} from '../lib/alpaca-reference.ts';
import {US_SECURITIES} from '../lib/registry.ts';
import {alpacaDeployConfig,redactSecrets,assertAlpacaCoverage} from './alpaca-setup-plan.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));process.chdir(root);
const args=new Set(process.argv.slice(2)),configPath=path.join(root,'wrangler.cloudflare.json');
let credentials={},original='',changed=false,secrets=[];
function run(argv,input){
 const env={...process.env};delete env.ALPACA_API_KEY;delete env.ALPACA_API_SECRET;
 env.NO_PROXY=[env.NO_PROXY,'localhost,127.0.0.1,::1'].filter(Boolean).join(',');env.WRANGLER_SEND_METRICS='false';
 if(env.HTTPS_PROXY)env.NODE_USE_ENV_PROXY='1';
 const r=spawnSync(process.execPath,argv,{cwd:root,env,input,encoding:'utf8',maxBuffer:16*1024*1024});
 process.stdout.write(redactSecrets(r.stdout,secrets));process.stderr.write(redactSecrets(r.stderr,secrets));
 if(r.status!==0||r.error)throw new Error(`命令未成功：${argv[0]}（退出${r.status??'unknown'}）`);
}
async function main(){
 original=fs.readFileSync(configPath,'utf8');const active=alpacaDeployConfig(JSON.parse(original));
 if(args.has('--stdin')){let input='';for await(const chunk of process.stdin){input+=chunk;if(input.length>16384)throw new Error('凭据输入过长');}credentials=JSON.parse(input);}
 else{const file=path.join(root,'.dev.vars');credentials={...(fs.existsSync(file)?parseEnv(fs.readFileSync(file,'utf8')):{}),...Object.fromEntries(Object.entries(process.env).filter(([k])=>k.startsWith('ALPACA_')))};}
 const key=credentials.ALPACA_API_KEY,secret=credentials.ALPACA_API_SECRET;
 secrets=[key,secret].filter(Boolean);
 if(!key||!secret){console.log('配置预检：部署目标正确，但Alpaca Key/Secret缺失。未请求行情、未写Secrets、未改开关、未发布。');process.exitCode=2;return;}
 if(args.has('--preflight')){console.log('配置预检：目标和凭据字段齐备；未访问上游或修改配置。');return;}
 console.log('验证SIP与BOATS的20只美股覆盖（只读）……');
 const result=await loadAlpacaReference({key,secret,dayFeed:'sip',nightFeed:'boats'},US_SECURITIES.map(a=>a.id));
 for(const h of result.health)console.log(redactSecrets(`${h.source}: ${h.ok?'OK':'FAIL'} ${h.detail}`,secrets));
 assertAlpacaCoverage(result,US_SECURITIES.map(a=>a.id));
 if(args.has('--verify-only')){console.log('真实授权检查通过；未改配置或发布。');return;}
 run(['--experimental-strip-types','--test',...fs.readdirSync('tests').filter(f=>f.endsWith('.test.ts')).map(f=>'tests/'+f)]);
 run(['node_modules/typescript/bin/tsc','--noEmit']);
 run(['scripts/run-framework.mjs','build']);
 console.log('通过stdin安全写入Cloudflare Worker Secrets……');
 run(['node_modules/wrangler/bin/wrangler.js','secret','bulk','--config',configPath],JSON.stringify({ALPACA_API_KEY:key,ALPACA_API_SECRET:secret}));
 fs.writeFileSync(configPath,JSON.stringify(active,null,2)+'\n');changed=true;
 run(['node_modules/wrangler/bin/wrangler.js','deploy','--config',configPath]);
 const response=await fetch('https://ashare.date/api/markets?region=US&segment=reference',{signal:AbortSignal.timeout(30000)});
 if(!response.ok)throw new Error('线上行情API验证失败');
 const snapshot=await response.json();
 assertAlpacaCoverage({aquotes:snapshot.aquotes,health:snapshot.health.filter(h=>['Alpaca日间正股','Alpaca夜盘正股'].includes(h.source))},US_SECURITIES.map(a=>a.id));
 console.log('配置、发布、线上来源验收通过：https://ashare.date。当前数据来自Alpaca；四时段实时推进仍需在对应交易时段观察。');
}
try{await main();}
catch(e){
 console.error(redactSecrets(e.message,secrets));
 if(changed){
  fs.writeFileSync(configPath,original);console.error('恢复原provider配置，并尝试回退部署……');
  try{run(['node_modules/wrangler/bin/wrangler.js','deploy','--config',configPath]);console.error('已回退原数据源；上传的Secrets保留但不启用。');}
  catch{console.error('自动回退部署未成功：请保留原配置并重新运行Wrangler部署。');}
 }
 process.exitCode=1;
}
