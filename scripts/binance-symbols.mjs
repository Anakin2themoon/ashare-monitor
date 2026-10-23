// Explicitly supported instruments; ZHONGJI is HK equity, not mainland equity.
import {US_IDS} from './us-universe.mjs';
export const BINANCE_SYMBOLS=['CXMT','ZHONGJI',...US_IDS].map(s=>s+'USDT');
export function binanceUnderlyingType(symbol){return symbol==='CXMTUSDT'?'CN_EQUITY':symbol==='ZHONGJIUSDT'?'HK_EQUITY':'EQUITY';}
