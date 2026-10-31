import {fundingCurve} from './curve.mjs';import {DAY} from './core.mjs';
import {registeredHistoryIdentity} from './universe.mjs';
import {fixedPairDirections} from './fixed-directions.mjs';
/** @param {any[]} series @param {string} asset @param {number|null} [costU] */
export function fixedFundingReturns(series,asset,costU=null,periods=[30,60,90]){
 if(typeof asset!=='string'||!/^[A-Z0-9._-]{1,40}$/.test(asset))throw Error('Unsupported fixed return asset');
 if(costU!==null&&(!Number.isFinite(costU)||costU<0))throw Error('Invalid round-trip cost scenario');
 const a=series.find(s=>s.asset===asset&&s.venue==='Binance'),b=series.find(s=>s.asset===asset&&s.venue==='trade.xyz');
 if(!a||!b||![a,b].every(s=>registeredHistoryIdentity(s)&&s.unitVerified&&s.mapping==='verified'))throw Error('Binance/trade.xyz历史双腿身份、映射或单位未核实');
 const end=Math.max(a.end,b.end);if(!Number.isFinite(end))throw Error('Invalid archive cutoff');
 if(!Array.isArray(periods)||!periods.length||new Set(periods).size!==periods.length||periods.some(d=>![7,30,60,90].includes(d)))throw Error('Invalid return periods');
 const directions=fixedPairDirections(series,asset,costU);
 return periods.map(days=>{const start=end-days*DAY,c=fundingCurve(a,b,{start,end}),fundingU=c.total===null?null:c.total*5000;
  return {asset,days,start,end,complete:c.complete,segments:c.segments,capital:10000,legNotional:5000,fundingU,reverseFundingU:fundingU===null?null:-fundingU,costU,netScenarioU:fundingU===null||costU===null?null:fundingU-costU,reverseNetScenarioU:fundingU===null||costU===null?null:-fundingU-costU,direction:directions.find(r=>r.days===days)??null,actualNetPnlU:null,updatedAt:Math.max(a.updatedAt??0,b.updatedAt??0),points:c.points.map(p=>({...p,fundingU:p.value===null?null:p.value*5000,reverseU:p.value===null?null:-p.value*5000,netScenarioU:p.value===null||costU===null?null:p.value*5000-costU,reverseNetScenarioU:p.value===null||costU===null?null:-p.value*5000-costU}))};
 });
}
