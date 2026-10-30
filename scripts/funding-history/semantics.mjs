import lighter from '../../data/lighter-funding-history-semantics.json' with {type:'json'};
export const HISTORY_NORMALIZATION_VERSION=4;
export const lighterHistoryVerified=lighter.verified&&lighter.nativeRateUnit==='percent'&&lighter.directionMeaning==='payer'&&lighter.negativeDirection==='short'&&lighter.resolution==='1h';
// Re-attest only archives produced by our original public-history decoder.
// The preserved payer/native-value fields distinguish these from arbitrary
// numeric arrays; source evidence is versioned separately from collection time.
export function attestHistorySemantics(series){
 if(series.venue!=='Lighter')return {...series,normalizationVersion:HISTORY_NORMALIZATION_VERSION};
 const consistent=series.version===1&&series.events.every(e=>['long','short'].includes(e.payer)&&typeof e.nativeValue==='number'&&Number.isFinite(e.nativeValue)&&e.nativeValue>=0&&typeof e.rate==='number'&&Number.isFinite(e.rate)&&(e.rate===0||Math.sign(e.rate)===(e.payer==='short'?-1:1)));
 return {...series,unitVerified:Boolean(lighterHistoryVerified&&consistent),normalizationVersion:HISTORY_NORMALIZATION_VERSION,semanticsSource:lighter.source,semanticsVerifiedAt:lighter.verifiedAt};
}
