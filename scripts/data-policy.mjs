// Minute monitoring is user-selected. Source times remain unchanged; these
// explicit observation windows do not change paper execution requirements.
export const DATA_POLICY={version:3,browserMs:60000,snapshotMs:10000,collectorMs:60000,fundingMs:60000,catalogMs:120000,staticMs:300000,fxMs:60000,collectorTtlMs:90000,quoteTtlMs:150000,fxTtlMs:150000,fundingTtlMs:150000};
export function nextSampleDelay(period,now=Date.now()){return Math.max(1000,period-now%period);}
// Use clock slots so a few milliseconds of network jitter cannot skip the
// next minute and accidentally turn a 60-second job into a 120-second job.
export function sampleDue(observedAt,period,now=Date.now()){return !observedAt||Math.floor(now/period)>Math.floor(observedAt/period);}
export function referenceInterval(_now=Date.now()){return DATA_POLICY.collectorMs;}
export const SOURCE_POLICIES=[
 {source:'Binance',transport:'本机批量 REST → 共享存储',quotes:'60秒',funding:'标记/费率60秒；周期、日程与已结算历史60秒',rules:'IP权重动态读取；独立资金费预算100次/5分钟；403与429分别退避'},
 {source:'Bitget',transport:'本机批量 REST → 共享存储',quotes:'60秒',funding:'60秒；目录120秒',rules:'本机最多4次/秒；current-fund-rate保留原生周期与requestTime'},
 {source:'Gate',transport:'A股与美股共用一条公共 WS',quotes:'推送；60秒上传',funding:'合约目录含动态资金费，每60秒',rules:'全市场共用订阅；不再由每位访问者逐股轮询'},
 {source:'trade.xyz',transport:'A股与美股共用一条公共 WS',quotes:'推送；60秒上传',funding:'metaAndAssetCtxs每60秒',rules:'单连接复用；失败指数退避，遵守REST权重与WS订阅限额'},
 {source:'Lighter',transport:'一条公共 WS：ticker＋market_stats',quotes:'推送；60秒上传',funding:'WS推送；目录120秒',rules:'订阅发送间隔500毫秒，重连退避，200条客户端消息/分钟内留余量'},
 {source:'MEXC',transport:'Worker共享请求治理器',quotes:'CXMT观察盘口60秒缓存',funding:'未取得可靠资金费和证券映射，继续待核',rules:'目录缓存300秒；所有REST间隔至少5秒；403不能视为单纯频率超限'},
 {source:'长桥',transport:'单个CLI serve长连接，50只一批串行',quotes:'60秒批量；逐股保留实际成交时间',funding:'不适用；汇率60秒',rules:'盘前/盘中/盘后/夜盘按源时间择新；账户权限缺失不补造'},
 {source:'A股公开参考',transport:'腾讯批量只读快照，所有访问者共享',quotes:'全市场60秒',funding:'不适用',rules:'未公布可依赖的开放API额度；保守调用、失败退避、仅作参考'},
 {source:'USDC/USDT',transport:'Gate公共REST，共享治理器',quotes:'60秒缓存',funding:'不适用',rules:'与合约价格分别保留源时间；过期阻断跨币种组合'},
];
