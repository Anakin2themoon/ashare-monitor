import type {AQuote,Market} from './market-types';
export function referenceComparison(quote:AQuote|undefined,market:Market|undefined,now:number){
 if(!quote||!market?.sourceTime)return '缺少可比较源时间';
 if(quote.sourceTime>now+5000||market.sourceTime>now+5000)return '源时钟异常';
 if(now-quote.sourceTime>30000)return '旧成交参考 · 非同步价差';
 if(Math.abs(quote.sourceTime-market.sourceTime)>5000)return '源时间相差超过5秒 · 非同步参考';
 return '近时成交参考 · 非可成交价';
}
