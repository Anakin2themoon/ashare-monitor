import {writeFileSync} from 'node:fs';
import {defaults as o,symbols,series,windows,replay,decision,MIN} from '../lib/dividend.mjs';
import archive from '../public/dividend-archive.json' with {type:'json'};
import audit from '../public/dividend-screen.json' with {type:'json'};

const format=n=>Number.isFinite(n)?n.toFixed(4):'—';
const date=t=>new Date(t+480*MIN).toISOString().slice(5,16).replace('T',' ');
const events=audit.flatMap(s=>s.special);
const large=events.filter(s=>Math.abs(+s.fundingRate)>=0.01);
const lines=[
 '# Binance × Hyperliquid XYZ 分红回放 V1',
 '',
 '2026-12-16 北京时间。只读研究，结果单位为 USDT/份。时间按柱起点标记，价格取柱末笔，无法证明两腿同时成交。',
 '',
 '## 覆盖与规则',
 '',
 '以当日两边同代码的 '+audit.length+' 组合约为范围。每只读取币安最近至多 500 条资金费，识别 '+events.length+' 笔特殊费，绝对值至少 1% 的有 '+large.length+' 笔。另列附件 ARTY，未找到 XYZ 对应腿。历史请求受限，未覆盖已下架、异名合约及更早全部事件。见同目录 dividend-screen.json 的时间边界。',
 '',
 '每腿 '+o.qty+' 份。币安和 XYZ 单边手续费分别假设 '+o.bFee+'、'+o.xFee+' bp，另扣单腿每次 '+o.slip+' bp 滑点，USDC/USDT 固定 '+o.fx+'。多币安净额为退出基差减入场基差，加上持有期内特殊费和两边普通费，扣除双边开平成本。反方向现金流取反，成本照扣。XYZ 缺历史预言机时以整点前一分钟币安指数作代理。',
 '',
 '以结算 T 为锚。按当前币安美股规则，开仓柱与 T−30 至 T+1 分钟重叠则剔除。该规则回用于旧样本，未逐日核实历史版本。结算后开仓无特殊费。未计强平、限仓、汇率变化、税费、部分成交与单腿风险。量不足仍列理论单价，不计组合回报。同一事件多个窗口互斥，不累加收益。',
 '',
 '## 固定时点筛选',
 '',
 '仅分钟数据。T−716、T−46、T+1 柱结束时，按当时已知公告金额减基差判断方向。恢复后金额置零。假设退出基差和未来普通费为零，扣费后空间达到 '+o.threshold+' U/份才进入模拟。下一柱末笔入，T+5 柱末笔出。规则在看过样本后设计，未进行样本外验证。',
 '',
 '|标的|信号柱|预期|方向|模拟净额或跳过原因|','|---|---|---:|---|---|'
];
const matrix=[];
let ok=0,thin=0;
for(const k of symbols){
 const d=archive[k],p=series(d,o.fx);
 if(d.step===1&&d.x.length)for(const m of [-716,-46,1]){
  const v=decision(k,d,p,m,o);
  lines.push('|'+[k,date(d.special+m*MIN),format(v.expected),v.dir===1?'多币安':v.dir===-1?'空币安':'—',v.reason||format(v.dir===1?v.result.up:v.result.down)].join('|')+'|');
 }
 for(const w of windows(d,k)){
  const r=replay(d,p,w.entry,w.exit,o);
  if(!r.reason)r.thin?thin++:ok++;
  matrix.push('|'+[k,d.step,w.label,date(w.entry),date(w.exit),...['entry','exit','sp','ordinary','cost','up','down','volume'].map(key=>format(r[key])),r.reason||(r.thin?'量不足':'末笔模拟')].join('|')+'|');
 }
}
lines.push('','## 双向窗口','','共 '+matrix.length+' 个窗口。量可覆盖 '+ok+' 个，量不足 '+thin+' 个，禁开或缺数据 '+(matrix.length-ok-thin)+' 个。特殊费和普通费列以多币安计。','','|标的|分钟|窗口|入场|退出|入场基差|退出基差|特殊费|普通费|成本|多币安|空币安|最小量|状态|','|---|---:|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|',...matrix,'',
 '## 核对来源','',
 '- [币安分红规则](https://www.binance.com/en/support/faq/detail/7ced719b5e9a4859a1864c2fe657309f)',
 '- [第一版公告](https://www.binance.com/en/support/announcement/detail/838676f930e840e5b8cb5ad4632dd30d) 与 [修订公告](https://www.binance.com/en/support/announcement/detail/a5c5119fe99245e08d5903f1a9e3073c)',
 '- [XYZ 公司行动](https://docs.trade.xyz/perpetuals/corporate-actions/) 与 [资金费计算](https://docs.trade.xyz/perpetuals/mechanics/funding/)',
 '- 附件 Binance_Hyperliquid_Dividend_Desk.zip 及币安 fapi、Hyperliquid info 历史 K 线和资金费。完整输入见 dividend-archive.json。','');
writeFileSync(new URL('../public/dividend-replay-v1.md',import.meta.url),lines.join('\n'));
