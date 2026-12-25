// Index changes the upstream snapshots do not contain yet. Dates are the first session
// on which the new membership applies (changes take effect before that open).
export const indexChanges=[
 // Evidence for July to October: factor-lab/V0011/source-check.md
 {index:'NDX100',effective:'2026-07-07',added:['SPCX'],removed:[]},
 {index:'NDX100',effective:'2026-08-05',added:[],removed:['EA']},
 {index:'NDX100',effective:'2026-10-09',added:['MRNA'],removed:['WBD']},
 // S&P 20261123-1485689 and 20261201-1485892
 {index:'SP500',effective:'2026-12-02',added:['SN'],removed:['AES']},
 {index:'SP500',effective:'2026-12-04',added:['RKT'],removed:['TECH']},
 // https://press.spglobal.com/2026-12-04-Cheniere-Energy-and-Roivant-Sciences-Set-to-Join-S-P-500-Others-to-Join-S-P-MidCap-400-and-S-P-SmallCap-600
 {index:'SP500',effective:'2026-12-21',added:['LNG','ROIV'],removed:['ARE','MOS']},
 // https://www.morningstar.com/news/globe-newswire/9894784/nasdaq-announces-annual-reconstitution-of-the-nasdaq-100-index
 {index:'NDX100',effective:'2026-12-21',added:['ANT','GM','HLT','KMB','MDLN'],removed:['ALNY','CRWV','DXCM','MCHP','ODFL']},
];

export const changesFor=index=>indexChanges.filter(change=>change.index===index);

// Snapshots reuse Set objects across dates, so copy before changing.
export function applyChange(members,{added,removed}){
 const out=new Set(members);
 for(const ticker of removed)out.delete(ticker);
 for(const ticker of added)out.add(ticker);
 return out;
}
