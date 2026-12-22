// Minute monitoring is user-selected. Source times remain unchanged; these
// explicit observation windows do not change paper execution requirements.
export const DATA_POLICY={version:3,browserMs:60000,snapshotMs:10000,collectorMs:60000,fundingMs:60000,catalogMs:120000,staticMs:300000,fxMs:60000,collectorTtlMs:90000,quoteTtlMs:150000,fxTtlMs:150000,fundingTtlMs:150000};
export const BINANCE_COLLECTION = {
 metadataMs: 120_000,
 supplementalMs: 120_000,
 openInterestMs: 120_000,
 researchWeight: 150,
 researchStopBeforeMs: 8_000,
 requestSpacingMs: 250,
 fundingWindowMs: 300_000,
 fundingLimits: {shared:500, large:100},
 fundingBudget: {collector:{shared:125,large:25},archive:{shared:125,large:25}},
 ipBudgetFraction:.5,
 bootstrapWeightLimit:1200,
};
export function nextSampleDelay(period,now=Date.now()){return Math.max(1000,period-now%period);}
// Use clock slots so a few milliseconds of network jitter cannot skip the
// next minute and accidentally turn a 60-second job into a 120-second job.
export function sampleDue(observedAt,period,now=Date.now()){return !observedAt||Math.floor(now/period)>Math.floor(observedAt/period);}
export function referenceInterval(_now=Date.now()){return DATA_POLICY.collectorMs;}
export const SOURCE_POLICIES=[
 {source:'Binance',transport:'本机批量 REST → 共享存储',quotes:'60秒',funding:'标记价和预估费率 60 秒；目录、周期、日程和已结算历史 120 秒',rules:'资金费小查询 500 次/5 分钟，大查询 100 次/5 分钟；实时采集与回填各用 25%，共享封禁状态'},
 {source:'trade.xyz',transport:'A股与美股共用一条公共 WS',quotes:'推送，双所延迟时补查官方盘口，60秒上传',funding:'metaAndAssetCtxs每60秒',rules:'REST 1200 权重/分钟/IP，本站按任务分配合计 1000；保留源时间，429 按 Retry-After 退避'},
 {source:'长桥',transport:'单个CLI serve长连接，50只一批串行',quotes:'60秒批量；逐股保留实际成交时间',funding:'不适用；汇率60秒',rules:'盘前/盘中/盘后/夜盘按源时间择新；账户权限缺失不补造'},
 {source:'A股公开参考',transport:'腾讯批量只读快照，所有访问者共享',quotes:'全市场60秒',funding:'不适用',rules:'未公布可依赖的开放API额度；保守调用、失败退避、仅作参考'},
 {source:'USDC/USDT',transport:'Binance 现货；Kraken 估值备用',quotes:'60秒缓存',funding:'不适用',rules:'跨币种测算需有有效源时间；Kraken REST 参考价保留接收时间'},
];
