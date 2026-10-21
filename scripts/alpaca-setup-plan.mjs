export function alpacaDeployConfig(config){
 if(config.name!=='ashare-monitor'||!config.routes?.some(r=>r.pattern==='ashare.date'&&r.custom_domain))throw new Error('部署目标不符，预期ashare-monitor / ashare.date');
 if(config.vars?.ALPACA_API_KEY||config.vars?.ALPACA_API_SECRET)throw new Error('真实密钥不能放在普通vars中，请改用Worker Secrets');
 return {...config,vars:{...config.vars,US_CASH_PROVIDER:'alpaca',ALPACA_DAY_FEED:'sip',ALPACA_NIGHT_FEED:'boats'}};
}
export function redactSecrets(text,values){let out=String(text??'');for(const value of values)if(value)out=out.split(value).join('[REDACTED]');return out;}
export function assertAlpacaCoverage(result,symbols){
 if(result.health.length!==2||result.health.some(h=>!h.ok)||symbols.some(s=>!result.aquotes[s]||result.aquotes[s].delayed||!result.aquotes[s].source.startsWith('Alpaca ')))throw new Error('SIP/BOATS授权或20只证券覆盖不完整，未切换数据源');
}
