// Presentation research tiers only; never changes the paper-trading entry gate.
export function historyAssessment(pair,days){
 const reasons=(pair.reasons??[]).filter(r=>r!=='开平成本尚未核实'&&r!=='扣成本后基准收益非正');
 if(days<30)return {label:'短期观察，不作长期达标判断',passed:false,reasons:reasons.filter(r=>!r.startsWith('完整共同观察日不足')&&!r.startsWith('正费差7日块不足'))};
 const validation=pair.selection?.verified!==false&&pair.selection?.validationPositive===true;
 return {label:!reasons.length&&validation?'历史持续性达标':'历史持续性未达标',passed:!reasons.length&&validation,reasons:[...reasons,...(!validation?['末7日固定方向验证未通过']:[])]};
}
