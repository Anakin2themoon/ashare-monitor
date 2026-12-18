import type {CrossVenuePair} from './cross-venue-engine';
export type CrossMode='carry'|'convergence';
export const crossValue=(p:CrossVenuePair,mode:CrossMode)=>mode==='carry'?p.carryNet:p.net;
export const crossStressValue=(p:CrossVenuePair,mode:CrossMode)=>mode==='carry'?p.stressCarryNet:p.stressNet;
export function crossAssessment(p:CrossVenuePair,mode:CrossMode){
 const value=crossValue(p,mode),stress=crossStressValue(p,mode),valid=!p.reasons.length&&value!==null&&Number.isFinite(value),positive=valid&&value!==null&&value>0;
 const reserves=p.costs.residual+p.costs.exit+p.costs.buffer;
 const requiredFunding=mode==='carry'?p.carryCosts:p.fees!==null&&p.gross!==null?p.fees+reserves-p.gross:null;
 return {value,stress,valid,positive,stressPositive:positive&&stress!==null&&Number.isFinite(stress)&&stress>0,
  shortfall:valid&&value!==null&&value<=0?-value:null,extraLossAllowance:positive?value:null,
  extraLossPerShare:positive&&p.shares>0?value!/p.shares:null,
  requiredFunding,netFundingOutflow:p.hourly!==null&&p.hourly<=0,
  label:!valid?'数据未通过，暂不评估入场':!positive?'尚未覆盖成本，暂不入场':stress!==null&&stress>0?'收款减半情景仍为正':'基础情景为正，压力余量不足'};
}
// An assumed exit basis is never evidence of an executable spread.
export function alertEligible(p:CrossVenuePair,minGapPct:number){
 return p.gapPct!==null&&Number.isFinite(p.gapPct)&&p.gapPct>=minGapPct&&crossAssessment(p,'carry').stressPositive;
}
export function rankCrossOpportunities(pairs:CrossVenuePair[],mode:CrossMode){
 const score=(p:CrossVenuePair)=>{if(p.reasons.length)return -Infinity;const v=crossValue(p,mode);return v!==null&&Number.isFinite(v)?v:-Infinity;};
 const compare=(a:CrossVenuePair,b:CrossVenuePair)=>Number(crossAssessment(b,mode).valid)-Number(crossAssessment(a,mode).valid)||score(b)-score(a)||a.id.localeCompare(b.id);
 const groups=new Map<string,CrossVenuePair[]>();
 for(const p of pairs){const key=JSON.stringify([p.asset,[p.buy.id,p.sell.id].sort()]);const group=groups.get(key)??[];group.push(p);groups.set(key,group);}
 return [...groups].map(([key,directions])=>{const sorted=[...directions].sort(compare);return {key,best:sorted[0],priceBest:[...directions].filter(p=>p.gapPct!==null&&Number.isFinite(p.gapPct)&&!p.reasons.length).sort((a,b)=>b.gapPct!-a.gapPct!)[0]??null,reverse:sorted.find(p=>p.buy.id===sorted[0].sell.id&&p.sell.id===sorted[0].buy.id),directions:sorted};}).sort((a,b)=>compare(a.best,b.best));
}
