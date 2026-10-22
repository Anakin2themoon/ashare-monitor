// Explicitly supported instruments; ZHONGJI is HK equity, not mainland equity.
export const BINANCE_SYMBOLS=['CXMT','ZHONGJI','AAPL','NVDA','TSLA','MSFT','AMZN','META','GOOGL','AMD','INTC','PLTR','COIN','HOOD','MSTR','CRCL','MU','ORCL','AVGO','NFLX','BABA','TSM'].map(s=>s+'USDT');
export function binanceUnderlyingType(symbol){return symbol==='CXMTUSDT'?'CN_EQUITY':symbol==='ZHONGJIUSDT'?'HK_EQUITY':'EQUITY';}
