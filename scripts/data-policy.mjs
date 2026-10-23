// Monitoring cadence is independent of execution freshness. Never re-stamp
// source times or expand quote TTLs merely to make a slower feed look live.
export const DATA_POLICY={version:2,browserMs:30000,snapshotMs:10000,collectorMs:20000,fundingMs:60000,catalogMs:120000,staticMs:300000,fxMs:30000};
export function nextSampleDelay(period,now=Date.now()){return Math.max(1000,period-now%period);}
export function referenceInterval(now=Date.now()){
 const d=new Date(now+8*3600000),day=d.getUTCDay(),minute=d.getUTCHours()*60+d.getUTCMinutes();
 return day!==0&&day!==6&&(minute>=565&&minute<=695||minute>=775&&minute<=905)?30000:300000;
}
export const SOURCE_POLICIES=[
 {source:'Binance',transport:'本机批量 REST → 共享存储',quotes:'20秒',funding:'标记/费率20秒；周期、日程与已结算历史60秒',rules:'IP权重动态读取；独立资金费预算100次/5分钟；403与429分别退避'},
 {source:'Bitget',transport:'本机批量 REST → 共享存储',quotes:'20秒',funding:'60秒；目录120秒',rules:'本机最多4次/秒；current-fund-rate保留原生周期与requestTime'},
 {source:'Gate',transport:'A股与美股共用一条公共 WS',quotes:'推送；20秒上传',funding:'合约目录含动态资金费，每60秒',rules:'全市场共用订阅；不再由每位访问者逐股轮询'},
 {source:'trade.xyz',transport:'A股与美股共用一条公共 WS',quotes:'推送；20秒上传',funding:'metaAndAssetCtxs每60秒',rules:'单连接复用；失败指数退避，遵守REST权重与WS订阅限额'},
 {source:'Lighter',transport:'一条公共 WS：ticker＋market_stats',quotes:'推送；20秒上传',funding:'WS推送；目录120秒',rules:'订阅发送间隔500毫秒，重连退避，200条客户端消息/分钟内留余量'},
 {source:'MEXC',transport:'Worker共享请求治理器',quotes:'CXMT观察盘口10秒缓存',funding:'未取得可靠资金费和证券映射，继续待核',rules:'目录缓存300秒；所有REST间隔至少5秒；403不能视为单纯频率超限'},
 {source:'长桥',transport:'单个CLI serve长连接，50只一批串行',quotes:'20秒批量；逐股保留实际成交时间',funding:'不适用；汇率30秒',rules:'盘前/盘中/盘后/夜盘按源时间择新；账户权限缺失不补造'},
 {source:'A股公开参考',transport:'腾讯批量只读快照，所有访问者共享',quotes:'交易窗口30秒；其他时段300秒',funding:'不适用',rules:'未公布可依赖的开放API额度；保守调用、失败退避、仅作参考'},
 {source:'USDC/USDT',transport:'Gate公共REST，共享治理器',quotes:'10秒缓存',funding:'不适用',rules:'与合约价格分别保留源时间；过期阻断跨币种组合'},
];
