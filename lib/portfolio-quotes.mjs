export async function portfolioQuotes(symbols) {
 const names=[...new Set(symbols.split(','))];
 if(!names.length||names.length>30||names.some(t=>!/^[A-Z][A-Z0-9.-]{0,9}$/.test(t)))throw RangeError('股票代码无效');
 const response=await fetch('https://qt.gtimg.cn/q='+names.map(t=>'us'+t).join(','),{signal:AbortSignal.timeout(8000)});
 if(!response.ok)throw Error('行情源 HTTP '+response.status);
 const text=new TextDecoder('gb18030').decode(await response.arrayBuffer());
 const quotes={};
 for(const match of text.matchAll(/v_us([A-Z0-9.-]+)="([^"]*)"/g)){
  const f=match[2].split('~');
  if(names.includes(match[1])&&Number(f[3])>0&&/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(f[30]))
   quotes[match[1]]={name:f[1],price:Number(f[3]),asOf:f[30],symbol:f[2],changePct:f[4]>0?(Number(f[3])/Number(f[4])-1)*100:null};
 }
 if(!Object.keys(quotes).length)throw Error('行情源没有返回带时间的价格');
 return quotes;
}
