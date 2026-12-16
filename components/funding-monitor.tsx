'use client';
import SectionDetails from './section-details';
import FundingResearch from './funding-research';
import {liveRate} from '../lib/funding-comparison';
import FundingComparison from './funding-comparison';
import {ArrowUpRight} from 'lucide-react';
import './funding-comparison.css';
import FundingCapacityAssessment from './funding-capacity-assessment';
import MarketCapacityPanel from './market-capacity';
import {FeePolicyAudit} from './fee-audit';
import {useEffect,useMemo,useState} from 'react';
import type {Snapshot,Settings} from '../lib/market-types';
import {calculateAnnualFundingPairs} from '../lib/funding-engine';
import {fundingAssets,inFundingScope,type FundingScope} from '../lib/funding-snapshot';
import FundingHistory from './funding-history';
import {DATA_POLICY} from '../scripts/data-policy.mjs';
import {sortFundingRows,topAnnualExamples,type SortDirection} from '../lib/funding-ranking';
import type {Market} from '../lib/market-types';
type AnnualPair=ReturnType<typeof calculateAnnualFundingPairs>[number];
const pairColumns={maxLegU:'旧策略保守额度 / 每腿',asset:'标的／方向',longAmount:'多仓金额',shortAmount:'空仓金额',totalNotional:'实际开仓金额',netApr:'净年化 APR',apr:'毛年化 APR',annualNet:'全年净收益',allCosts:'开平成本',shareExposure:'剩余股数敞口',longRate:'多腿每期费率',shortRate:'空腿每期费率'};
type PairSort=keyof typeof pairColumns;
const pairReaders:Record<PairSort,(p:AnnualPair)=>number|string|null>={maxLegU:p=>p.maxLegU,asset:p=>p.asset+' '+p.long.venue+' '+p.short.venue,longAmount:p=>p.longLeg.amount,shortAmount:p=>p.shortLeg.amount,totalNotional:p=>p.totalNotional,netApr:p=>p.netApr,apr:p=>p.apr,annualNet:p=>p.annualNet,allCosts:p=>p.allCosts,shareExposure:p=>p.shareExposure,longRate:p=>p.long.funding,shortRate:p=>p.short.funding};
const nativeColumns={asset:'证券',venue:'平台',rate:'每期费率',apr:'空头收取年化 APR',next:'下次结算时间',last:'上一期费率',observed:'费率采集时间'};
type NativeSort=keyof typeof nativeColumns;
const nativeReaders:Record<NativeSort,(m:Market)=>number|string|null|undefined>={asset:m=>m.asset,venue:m=>m.venue,rate:m=>m.funding,apr:m=>m.funding!=null&&m.fundingHours&&m.fundingHours>0?m.funding*8760/m.fundingHours:null,next:m=>m.fundingNext,last:m=>m.fundingLast,observed:m=>m.fundingObservedAt};
function SortHead<K extends string>({label,field,active,direction,onSort}:{label:string;field:K;active:K;direction:SortDirection;onSort:(key:K)=>void}){return <th scope="col" aria-sort={active===field?(direction==='asc'?'ascending':'descending'):'none'}><button className="funding-sort" onClick={()=>onSort(field)} aria-label={label+'，'+(active===field?'当前'+(direction==='asc'?'升序':'降序')+'，点击切换':'点击降序排序')}>{label}<span aria-hidden="true">{active===field?(direction==='asc'?' ↑':' ↓'):' ↕'}</span></button></th>;}
const n=(v:number|null|undefined,d=3)=>v==null||!Number.isFinite(v)?'—':v.toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d});
const pct=(v:number|null|undefined)=>v==null?'—':n(v*100,5)+'%';
const time=(v:number|null|undefined)=>v?new Date(v).toLocaleTimeString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}):'未知';
type Props={snapshot:Snapshot|null;scope:FundingScope;settings:Settings;now:number;onSettings:()=>void};
export default function FundingMonitor(props:Props & {status:React.ReactNode}){
  const [view,setView]=useState('compare');
  const [choice,setChoice]=useState('UNITREE');
  const [days,setDays]=useState(30);
  const asset=fundingAssets.some(a=>a.id===choice&&inFundingScope(a,props.scope))?choice:props.scope==='US'?'TSLA':'UNITREE';
  return <>
    <div className="fc-nav">
      <div role="group" aria-label="资金费研究">
        {[['compare','费率对比'],['research','盘口深度'],['current','实时年化'],['history','历史明细']].map(([key,label])=>
          <button key={key} aria-pressed={view===key} onClick={()=>setView(key)}>{label}</button>)}
        <a href="/funding30">30日曲线 <ArrowUpRight size={13}/></a>
      </div>
      {props.status}
    </div>
    {view==='compare'?<FundingComparison {...props} asset={asset} setAsset={setChoice} days={days} setDays={setDays}/>:
      view==='research'?<FundingResearch {...props} initialAsset={asset} initialDays={days}/>:
      view==='history'?<FundingHistory {...props} initialAsset={asset} initialDays={days}/>:<CurrentFundingMonitor {...props}/>}
  </>;
}
function CurrentFundingMonitor({snapshot,scope,settings,now,onSettings}:Props){
 const [symbol,setSymbol]=useState('全部标的'),[validOnly,setValidOnly]=useState(false);
 const [pairSort,setPairSort]=useState<PairSort>('netApr'),[pairDirection,setPairDirection]=useState<SortDirection>('desc'),[nativeSort,setNativeSort]=useState<NativeSort>('apr'),[nativeDirection,setNativeDirection]=useState<SortDirection>('desc');
 const togglePair=(key:PairSort)=>{setPairSort(key);setPairDirection(pairSort===key&&pairDirection==='desc'?'asc':'desc');};
 const toggleNative=(key:NativeSort)=>{setNativeSort(key);setNativeDirection(nativeSort===key&&nativeDirection==='desc'?'asc':'desc');};
 useEffect(()=>setSymbol('全部标的'),[scope]);
 const assets=snapshot?.assets.filter(a=>inFundingScope(a,scope))??[],assetIds=new Set(assets.map(a=>a.id));
 const pairs=useMemo(()=>snapshot?calculateAnnualFundingPairs(snapshot,settings,now):[],[snapshot,settings,now]).filter(p=>assetIds.has(p.asset));
 const selectedPairs=pairs.filter(p=>symbol==='全部标的'||p.asset===symbol);
 const shown=sortFundingRows(selectedPairs.filter(p=>!validOnly||!p.reasons.length),pairReaders[pairSort],pairDirection,p=>!p.reasons.length);
 const examples=topAnnualExamples(selectedPairs);
 const markets=sortFundingRows(snapshot?.markets.filter(m=>assetIds.has(m.asset)&&(symbol==='全部标的'||m.asset===symbol)).map(m=>liveRate(m,now)?m:{...m,funding:null,fundingNext:null})??[],nativeReaders[nativeSort],nativeDirection);
 const valid=pairs.filter(p=>!p.reasons.length&&(symbol==='全部标的'||p.asset===symbol)),profitable=valid.filter(p=>(p.netApr??0)>0);
 return <section className="panel standalone funding-panel"><div className="panel-heading"><h2>当前费率年化 · 单利</h2><button className="button" onClick={onSettings}>成本参数</button></div>
 <SectionDetails title="计算口径、覆盖与成本"><div className="explainer"><p>范围 {scope==='ALL'?'全部市场':scope==='US'?'美股':'A股 / 港股'}，{assets.length}只已登记证券。同股合约才可配对；资金费按合约原生报价币及资金费基准计算，不使用A股固定6.66或港股换汇价。中际旭创 ZHONGJI 对应港股3308.HK，不与A股300308.SZ合约混配。</p>{snapshot?.health.some(h=>!h.ok)&&<p role="status">部分采集异常：{snapshot.health.filter(h=>!h.ok).map(h=>h.source+'：'+h.detail).join('；')}。其他分组继续展示，缺失平台不补零。</p>}</div>
 <div className="explainer"><p>一次性投入总额 10,000 U：多仓 5,000 U＋空仓 5,000 U，固定持仓、不复投，默认按净年化收益率（APR）降序，可点击列标题切换排序。正费率：多付空收；负费率：空付多收。</p><p>收益率分母固定为总投入 10,000 U，未使用资金也包含在内。按各平台数量步长向下取整，显示实际开仓金额。全局规模与短期持仓参数不影响本页。当前可核验 {valid.length} 组，净年化为正 {profitable.length} 组。</p><p>年资金费＝两腿每小时资金费净收支×24×365；年净收益＝年资金费−一年一次双腿开平成本情景（含风险预留）；净年化＝年净收益÷10,000 U。两腿分别按5,000 U预算计算股数，价格差异会产生剩余股数敞口，不代表完全对冲。</p><p>当前费率全年不变仅为情景假设，本情景未用历史均值校准；可切换历史费差研究，不代表可持续收益。开平成本情景＝四笔taker手续费＋两腿盘口往返点差＋风险预留。风险预留不是交易所费用，按双腿实际开仓额的一半×(残余价差＋退出冲击＋缓冲)bps计入；默认合计40bps，满额时为20U。VWAP已包含当前可见深度冲击，退出冲击参数仅作未来额外压力，设为0可排除该预留。借款利息、追加保证金、转移费用及税费未计入；频繁换仓增加成本。开仓跨所价差和剩余股数价格损益不计入资金费收入。</p></div>
 </SectionDetails>
 <div className="panel-heading"><h3>净年化对比</h3><span>可核验 {valid.length} 组 · 正净年化 {profitable.length} 组</span></div>
 <div className="roi-bars">{examples.map(p=><details key={p.id}><summary>
  <span><b>{p.asset}</b> · 多 {p.long.venue} / 空 {p.short.venue}</span>
  <span className="roi-rail"><i style={{width:100*(p.netApr??0)/Math.max(...examples.map(x=>x.netApr??0),1e-12)+'%'}}/></span>
  <strong>{pct(p.netApr)}</strong></summary>
  <div className="roi-facts"><span>多 / 空费率<b>{pct(p.long.funding)} / {pct(p.short.funding)}</b></span>
   <span>结算周期<b>{p.long.fundingHours}h / {p.short.fundingHours}h</b></span>
   <span>开平成本含预留<b>{n(p.allCosts,2)} U</b></span><span>年净收益估算<b>{n(p.annualNet,2)} U</b></span>
  </div><div className="mi-tools">采样 {time(p.long.fundingObservedAt)} / {time(p.short.fundingObservedAt)} · {p.longLeg.feeEstimated||p.shortLeg.feeEstimated?'费率估算':'公开费率'}<button className="button" onClick={()=>{setSymbol(p.asset);setValidOnly(true);setPairSort('netApr');setPairDirection('desc');document.getElementById('funding-pairs')?.scrollIntoView();}}>筛选该标的</button></div>
 </details>)}</div>
 {!examples.length&&<p className="funding-example-empty" role="status">暂无已核实的正净年化组合</p>}
 <p className="funding-example-note">每腿 5,000 U · 当前费率按 365 天单利估算，费率可能反转。</p>
 <div className="table-tools"><select aria-label="资金费标的" value={symbol} onChange={e=>setSymbol(e.target.value)}><option>全部标的</option>{assets.map(a=><option key={a.id} value={a.id}>{a.id} · {a.name} · {a.code}</option>)}</select>{['UNITREE','CXMT','ZHONGJI'].filter(id=>assetIds.has(id)).map(id=><button className="button" key={id} onClick={()=>setSymbol(id)}>{assets.find(a=>a.id===id)?.name}</button>)}<label><input type="checkbox" checked={validOnly} onChange={e=>setValidOnly(e.target.checked)}/>仅显示可核验组合</label><label>组合排序 <select aria-label="组合排序字段" value={pairSort} onChange={e=>setPairSort(e.target.value as PairSort)}>{Object.entries(pairColumns).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label><button className="button" onClick={()=>setPairDirection(d=>d==='asc'?'desc':'asc')} aria-label="切换组合排序方向">{pairDirection==='asc'?'升序 ↑':'降序 ↓'}</button><span>可核验组合优先；组内缺失值排后</span></div>
 <FeePolicyAudit/>
 {symbol!=='全部标的'&&snapshot&&<div className="comparison-rule">{assets.find(a=>a.id===symbol)?.name} · {assets.find(a=>a.id===symbol)?.code}：已登记 {markets.length} 个平台；{markets.filter(m=>m.mapping==='verified'&&m.status==='trading'&&m.bids.length&&m.asks.length).length} 个平台返回已映射双边盘口。{new Set(markets.filter(m=>m.mapping==='verified').map(m=>m.venue)).size<2?'不足两个已映射平台，当前仅展示单腿资金费，暂无可核验跨所组合。':'下方逐方向核验5,000 U深度、原生周期、费率时效及完整开平成本。'}</div>}
 {!snapshot?<div className="empty-state">等待行情</div>:<>
 <SectionDetails title="逐标的保守额度">{snapshot&&<FundingCapacityAssessment snapshot={snapshot} pairs={pairs} assets={assets} now={now} onPick={id=>{setSymbol(id);setValidOnly(false);}}/>}</SectionDetails>
 <SectionDetails title="各平台容量与限制"> <MarketCapacityPanel snapshot={snapshot?{...snapshot,markets:snapshot.markets.filter(m=>assetIds.has(m.asset))}:null} now={now} assetId={symbol==='全部标的'?undefined:symbol} budget={5000}/></SectionDetails>
 <div className="table-scroll" id="funding-pairs"><table className="market-table"><thead><tr>{([{field:'asset',label:'同股多空方向'},{field:'longAmount',label:'多仓金额／股数'},{field:'shortAmount',label:'空仓金额／股数'},{field:'totalNotional',label:'总投入／实际开仓'},{field:'netApr',label:'净年化 APR'},{field:'apr',label:'毛年化 APR'},{field:'annualNet',label:'全年资金费／净收益'},{field:'allCosts',label:'开平成本情景（含预留）'},{field:'maxLegU',label:'旧策略保守额度 / 每腿'},{field:'shareExposure',label:'剩余股数敞口'}] as {field:PairSort;label:string}[]).map(c=><SortHead key={c.field} {...c} active={pairSort} direction={pairDirection} onSort={togglePair}/>)}<th scope="col" aria-sort={pairSort==='longRate'||pairSort==='shortRate'?(pairDirection==='asc'?'ascending':'descending'):'none'}><button className="funding-sort" onClick={()=>togglePair('longRate')}>多腿每期费率 {pairSort==='longRate'?(pairDirection==='asc'?'↑':'↓'):'↕'}</button><span> ／ </span><button className="funding-sort" onClick={()=>togglePair('shortRate')}>空腿每期费率 {pairSort==='shortRate'?(pairDirection==='asc'?'↑':'↓'):'↕'}</button></th><th>校验与长期假设</th></tr></thead><tbody>{shown.slice(0,150).map(p=><tr key={p.id}><td><strong>{p.asset} · {assets.find(a=>a.id===p.asset)?.name}</strong><small>{assets.find(a=>a.id===p.asset)?.code}</small><small>多 {p.long.venue} ／ 空 {p.short.venue}</small></td><td>{n(p.longLeg.amount,2)} U<small>{n(p.longLeg.shares,6)} 股</small></td><td>{n(p.shortLeg.amount,2)} U<small>{n(p.shortLeg.shares,6)} 股</small></td><td>10,000 U<small>开仓 {n(p.totalNotional,2)} U</small></td><td className={!p.reasons.length&&(p.netApr??0)>0?'green':''}>{pct(p.netApr)}<small>{p.reasons.length?'不可核验，仅理论值':'不复投 · 未锁定'}</small></td><td>{pct(p.apr)}</td><td>{n(p.annualIncome,2)} U<small>净 {n(p.annualNet,2)} U</small></td><td>{n(p.allCosts,2)} U<small>费＋点差 {n(p.quotedCost,2)} U</small><small>风险预留 {n(p.reserveTotal,2)} U</small><details><summary>展开成本校验</summary><small>四笔手续费合计 {n(p.feeTotal,4)} U；两腿点差 {n(p.spreadTotal,4)} U</small>{([{label:'多腿',venue:p.long.venue,leg:p.longLeg},{label:'空腿',venue:p.short.venue,leg:p.shortLeg}]).map(({label,venue,leg})=><div key={label}><small>{label} {venue} · 单次taker {pct(leg.feeRate)} · {leg.feeNote}</small><small>股数 {n(leg.shares,6)}；开/平 VWAP {n(leg.entryPrice,6)} / {n(leg.exitPrice,6)}</small><small>开/平换算 {n(leg.entryFX,6)} / {n(leg.exitFX,6)} U/报价币</small><small>开/平名义 {n(leg.amount,4)} / {n(leg.exitAmount,4)} U</small><small>开手续费 {n(leg.openFee,4)} U＋平手续费 {n(leg.closeFee,4)} U；往返点差 {n(leg.spread,4)} U</small></div>)}<small>预留基数＝实际双腿开仓额÷2＝{n(p.reserveBase,4)} U</small><small>残余价差 {settings.residualBps}bps＝{n(p.residualReserve,4)} U；退出压力 {settings.exitBps}bps＝{n(p.exitReserve,4)} U；缓冲 {settings.bufferBps}bps＝{n(p.bufferReserve,4)} U</small><small>成本合计 {n(p.feeTotal,4)}＋{n(p.spreadTotal,4)}＋{n(p.reserveTotal,4)}＝{n(p.allCosts,4)} U</small><small>四笔手续费逐笔计一次；盘口为当前开仓并立即反向平仓基准，已含可见深度与USDC换算价差，未另加重复点差。未来平仓价格未知。</small></details></td><td>{n(p.maxLegU,2)} U<small>Long {n(p.capacity.long.maxU,2)} / Short {n(p.capacity.short.maxU,2)}</small><small>{p.capacity.long.bottleneck} / {p.capacity.short.bottleneck}</small></td><td>{n(p.shareExposure,6)} 股<small>多股数−空股数</small></td><td>{pct(p.long.funding)} / {pct(p.short.funding)}<small>{n(p.long.fundingHours,0)}h / {n(p.short.fundingHours,0)}h</small></td><td><small>{p.reasons.length?p.reasons.join('；'):'数据校验通过；费率持续性、账户资格及退出仍需核验'}</small><small>当前预估费率外推365天；无历史均值验证</small></td></tr>)}</tbody></table></div>
 {!shown.length&&<div className="empty-state">暂无符合筛选的资金费组合；每腿5,000 U需通过盘口深度和交易规则校验。</div>}
 <div className="table-footer">显示 {Math.min(150,shown.length)} / {shown.length} 组 · {pairColumns[pairSort]}{pairDirection==='asc'?'升序':'降序'}</div>
 <div className="panel-heading"><h3>各平台原生资金费与年化</h3><span>单腿 APR · 正值为空头收款</span></div><div className="table-tools"><label>原生费率排序 <select aria-label="原生费率排序字段" value={nativeSort} onChange={e=>setNativeSort(e.target.value as NativeSort)}>{Object.entries(nativeColumns).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label><button className="button" onClick={()=>setNativeDirection(d=>d==='asc'?'desc':'asc')} aria-label="切换原生费率排序方向">{nativeDirection==='asc'?'升序 ↑':'降序 ↓'}</button></div><div className="table-scroll"><table className="market-table"><thead><tr>{([{field:'asset',label:'证券／平台'},{field:'rate',label:'每期费率／周期'},{field:'apr',label:'年化 APR（空头收取）'},{field:'next',label:'下一次结算（北京）'},{field:'last',label:'上一期已结算'},{field:'observed',label:'费率采集时间'}] as {field:NativeSort;label:string}[]).map(c=><SortHead key={c.field} {...c} active={nativeSort} direction={nativeDirection} onSort={toggleNative}/>)}<th>数据状态</th></tr></thead><tbody>{markets.map(m=><tr key={m.id}><td>{m.asset} · {assets.find(a=>a.id===m.asset)?.name}<small>{assets.find(a=>a.id===m.asset)?.code}</small><small>{m.venue} · {m.quote}</small></td><td>{pct(m.funding)} / {n(m.fundingHours,0)}h<small>{m.fundingKind==='predicted'?'预估参考':m.fundingKind==='historical'?'历史':'类型未核'}</small></td><td>{pct(m.funding!=null&&m.fundingHours?m.funding*24*365/m.fundingHours:null)}</td><td>{time(m.fundingNext)}</td><td>{pct(m.fundingLast)}</td><td>{time(m.fundingObservedAt)}</td><td><small>{m.mapping!=='verified'?'证券映射待核；':''}{m.funding==null?'费率缺失':!m.fundingObservedAt?'采集时间待核':now-m.fundingObservedAt>DATA_POLICY.fundingTtlMs?'费率过期':m.fundingKind==='predicted'?'下一期预估':'类型待核'} · {m.status}</small></td></tr>)}</tbody></table></div></>}
 </section>;
}

