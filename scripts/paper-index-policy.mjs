export const INDEX_SOURCES={QQQ:'https://dng-api.invesco.com/cache/v1/accounts/en_US/shareclasses/QQQ/holdings/fund?idType=ticker&interval=monthly&productType=ETF',SPY:'https://www.ssga.com/library-content/products/fund-data/etfs/us/holdings-daily-us-en-spy.xlsx'};
export function validPaperIndex(d,now=Date.now()){
 return !!d&&d.version===1&&Number.isFinite(d.retrievedAt)&&d.retrievedAt<=now+5000&&d.retrievedAt>0&&d.sources?.QQQ===INDEX_SOURCES.QQQ&&d.sources?.SPY===INDEX_SOURCES.SPY&&['QQQ','SPY'].every(k=>typeof d.asOf?.[k]==='string'&&Number.isFinite(Date.parse(d.asOf[k])))&&Array.isArray(d.constituents)&&d.constituents.length>=490&&d.constituents.length<=700&&new Set(d.constituents.map(s=>s.id)).size===d.constituents.length&&d.constituents.every(s=>typeof s.id==='string'&&/^[A-Z0-9.\-]{1,12}$/.test(s.id)&&Array.isArray(s.indices)&&s.indices.length>0&&s.indices.every(i=>['NDX100','SP500'].includes(i)))&&d.constituents.filter(s=>s.indices.includes('NDX100')).length>=95&&d.constituents.filter(s=>s.indices.includes('SP500')).length>=490;
}
export function freshPaperIndex(d,now=Date.now()){
 return validPaperIndex(d,now)&&now-d.retrievedAt<=72*3600000&&['QQQ','SPY'].every(k=>{const at=Date.parse(d.asOf[k]);return at<=now+86400000&&now-at<=10*86400000;});
}
export function inPaperUsIndex(id,d,now=Date.now()){return freshPaperIndex(d,now)&&d.constituents.some(s=>s.id===id&&s.indices.some(i=>['NDX100','SP500'].includes(i)));}
