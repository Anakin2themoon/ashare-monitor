import type { Security } from './market-types';
import {US_UNIVERSE} from '../scripts/us-universe.mjs';
export const SECURITIES: Security[] = [
  ['CXMT','长鑫科技','688825.SH','CXMT','存储芯片'],
  ['ZHONGJI','中际旭创 H股','3308.HK','','光通信'],
  ['UNITREE','宇树科技','688836.SH','UNITREE','机器人'],
  ['CAMBRICON','寒武纪','688256.SH','CAMBRICON','AI 芯片'],
  ['GIGADEV','兆易创新','603986.SH','','存储芯片'],
  ['EOPTOLINK','新易盛','300502.SZ','EOPTOLINK','光通信'],
  ['IEIT','浪潮信息','000977.SZ','IEIT','服务器'],
  ['MONTAGE','澜起科技','688008.SH','MONTAGE','芯片'],
  ['FII','工业富联','601138.SH','FII','服务器'],
  ['NAURA','北方华创','002371.SZ','NAURA','半导体设备'],
  ['AMEC','中微公司','688012.SH','AMEC','半导体设备'],
  ['SUNGROW','阳光电源','300274.SZ','SUNGROW','新能源'],
  ['CMOC','洛阳钼业','603993.SH','CMOC','资源'],
  ['BLUEFOCUS','蓝色光标','300058.SZ','BLUEFOCUS','传媒'],
  ['SHENHUA','中国神华','601088.SH','SHENHUA','能源'],
  ['YANGTZE','长江电力','600900.SH','YANGTZE','公用事业'],
  ['HYGON','海光信息','688041.SH','HYGON','AI 芯片'],
  ['MIDEA','美的集团','000333.SZ','MIDEA','消费'],
  ['BEIGENE','百济神州','688235.SH','BEIGENE','医药'],
  ['MOUTAI','贵州茅台','600519.SH','MOUTAI','消费'],
  ['HENGRUI','恒瑞医药','600276.SH','HENGRUI','医药'],
  ['BIWIN','佰维存储','688525.SH','BIWIN','存储芯片'],
  ['DEMINGLI','德明利','001309.SZ','DEMINGLI','存储芯片'],
  ['TAIJI','太极实业','600667.SH','TAIJI','半导体'],
].map(([id,name,code,gate,sector])=>({id,name,code,gate,sector,...(id==='ZHONGJI'?{region:'HK' as const,currency:'HKD' as const,notes:'Binance ZHONGJIUSDT底层为港股3308.HK；以HKD股价经HKD/USD与USD/USDT换算。A股300308.SZ不参与本合约偏离计算。'}:{})}));
export const SOURCES = {
  gate: 'https://www.gate.com/zh/announcements/article/101195',
  gateFirst: 'https://www.gate.com/zh/news/detail/gate-futures-stock-zone-will-initially-launch-10-a-share-perpetual-23190065',
  xyz: 'https://docs.trade.xyz/perpetuals/specifications-and-schedules/specification-index.md',
  binance: 'https://www.binance.com/en/support/announcement/detail/0872245db74c4daaabd4f11984ba52c1',
  binanceZhongji: 'https://www.binance.com/en/support/announcement/detail/343eff2647754fb1bd0664bba24e9a36',
  binanceUnitree: 'https://www.binance.com/en/support/announcement/detail/3e662272597c44b7939f5db5c8c86d4f',
  gateUnitree: 'https://www.gate.com/zh/announcements/article/101203',
  bitget: 'https://www.bitget.com/zh-CN/support/articles/12560603892214',
  lighter: 'https://apidocs.lighter.xyz/reference/orderbooks',
  mexc: 'https://www.mexc.com/zh-MY/announcements/article/new-pre-ipo-futures-listings-17827791536877',
};
const LEGACY_US_SECURITIES:Security[]=[
 ['AAPL','苹果','消费电子'],['NVDA','英伟达','AI 芯片'],['TSLA','特斯拉','汽车'],['MSFT','微软','软件'],
 ['AMZN','亚马逊','电商 / 云'],['META','Meta','互联网'],['GOOGL','Alphabet A','互联网'],['AMD','AMD','半导体'],
 ['INTC','英特尔','半导体'],['PLTR','Palantir','软件'],['COIN','Coinbase','加密金融'],['HOOD','Robinhood','券商'],
 ['MSTR','Strategy','比特币财库'],['CRCL','Circle','稳定币'],['MU','美光','存储芯片'],['ORCL','甲骨文','软件'],
 ['AVGO','博通','半导体'],['NFLX','奈飞','传媒'],['BABA','阿里巴巴 ADS','互联网'],['TSM','台积电 ADS','半导体'],
].map(([id,name,sector])=>({id,name,sector,code:id+'.US',gate:id,region:'US',currency:'USD',kind:id==='BABA'||id==='TSM'?'ADS':'COMMON',notes:id==='BABA'?'NYSE BABA 1 ADS = 8 港股普通股；此处比较美国ADS，不比较9988.HK':id==='TSM'?'NYSE TSM 1 ADS = 5 台湾普通股；此处不比较2330.TW':id==='GOOGL'?'Alphabet Class A；不与GOOG Class C混配':'美国上市证券，合约单位及公司行动仍按具体平台规格核查'}));
export const US_SECURITIES:Security[]=[...US_UNIVERSE.securities.map(a=>({id:a.id,name:LEGACY_US_SECURITIES.find(s=>s.id===a.id)?.name??(a.id==='SNDK'?'闪迪 Sandisk':a.name),code:a.cashTicker+'.US',gate:a.id,sector:LEGACY_US_SECURITIES.find(s=>s.id===a.id)?.sector??'指数成分股',region:'US' as const,currency:'USD' as const,kind:(['ASML','ARM','PDD'].includes(a.id)?'ADS':'COMMON') as 'ADS'|'COMMON',notes:a.indices.join(' / ')+' · QQQ/SPY持仓交集，日期见标的研究；股份类别及平台规则分别核验'})),...LEGACY_US_SECURITIES.filter(a=>!US_UNIVERSE.securities.some(s=>s.id===a.id))];
