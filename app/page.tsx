'use client';
import DividendDesk from '../components/dividend-desk';
import MomentumWorkspace from '../components/momentum-workspace';
import MonthlyRebalance from '../components/monthly-rebalance';
import { ChartNoAxesCombined, CalendarRange, CalendarSync } from 'lucide-react';
import SectionDetails from '../components/section-details';
import {compareDeviation,confirmQuotes,type Confirmation} from '../lib/reference-ranking';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, ArrowRight, ArrowUpRight, Bell, Check, ChevronDown, ChevronRight, CircleHelp, Download, Globe2, LayoutGrid, ListFilter, RefreshCw, Search, Settings2, ShieldCheck, SlidersHorizontal, X, Zap } from 'lucide-react';
import { DEFAULT_SETTINGS, normalizeSettings, type Settings, type Snapshot } from '../lib/market-types';
import { ageSeconds, chinaSession, marketMid } from '../lib/spread-engine';
import { referenceInUsdt, usSession } from '../lib/equity-reference';
import { cashReferenceStatus } from '../lib/us-cash-reference';
import { loadUsSegments } from '../lib/snapshot-parts';
import {loadFundingSnapshot,type FundingScope} from '../lib/funding-snapshot';
import MarketCapacityPanel from '../components/market-capacity';
import CryptoFunding from '../components/crypto-funding';
import FundingMonitor from '../components/funding-monitor';
import HkdReferencePanel from '../components/hkd-reference-panel';
import UsdReferencePanel from '../components/usd-reference-panel';
import {usdReferenceRate} from '../lib/usdt-usd-reference';
import {referenceComparison,staleReference} from '../lib/reference-comparison';
import {hkdConversion,hkSession} from '../lib/hk-reference';
import UniverseCoverage from '../components/universe-coverage';
import {US_UNIVERSE,US_MARKETS} from '../scripts/us-universe.mjs';
import {calculateCrossVenuePairs} from '../lib/cross-venue-engine';
import {equityScope,monitorScope} from '../lib/monitor-scope';
import {alertEligible,rankCrossOpportunities,crossAssessment,type CrossMode} from '../lib/cross-opportunities';
import SpreadReplayStudy from '../components/spread-replay-study';
import {CrossVenueTable,CrossVenueDetail} from '../components/cross-venue-monitor';

import {marketDataStatus} from '../lib/market-data-status';
import {HealthView,RegistryView} from '../components/market-insights';
import {DATA_POLICY} from '../scripts/data-policy.mjs';
import {startVisiblePolling} from '../lib/visible-polling';
import {feedAvailability} from '../lib/feed-availability';
type Point={referenceCode?:string;at:number;asset:string;a:number|null;mid:number|null;gap:number|null};
const referenceRelation=(gap:number|null|undefined)=>gap==null?'等待可比较报价':gap>0?'合约高于正股（溢价）':gap<0?'合约低于正股（折价）':'合约与正股持平';

async function loadMarketSnapshot(region:'CN'|'US'):Promise<Snapshot>{
 const read=async(segment?:string)=>{const r=await fetch('/api/markets?region='+region+(segment?'&segment='+segment:''),{cache:'no-store',signal:AbortSignal.timeout(30000)});if(!r.ok)throw new Error(`行情请求失败（${r.status}）`);return await r.json() as Snapshot;};
 return region==='US'?loadUsSegments(read):read();
}
const fmt=(n:number|null|undefined,d=2)=>n==null||!Number.isFinite(n)?'—':n.toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d});
const signed=(n:number|null|undefined,d=2)=>n==null||!Number.isFinite(n)?'—':`${n>0?'+':''}${fmt(n,d)}`;
const clock=(t:number|null|undefined)=>t?new Date(t).toLocaleTimeString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}):'—';
const stamp=(t:number)=>new Date(t).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false});
const VENUES=['trade.xyz','Binance'];
const exchangeName=(name:string)=>name==='trade.xyz'?'Hyperliquid':name;
function Badge({children,tone='neutral'}:{children:React.ReactNode;tone?:string}){return <span className={'badge '+tone}>{children}</span>;}
function VenueMark({name}:{name:string}){return <span className={'venue-mark '+name.toLowerCase().replace('.','')}>{name==='trade.xyz'?'X':name==='Binance'?'◆':name[0]}</span>;}
function Chart({points}:{points:Point[]}){
 const valid=points.filter(p=>p.mid!==null),values=valid.map(p=>p.mid!);const a=points.at(-1)?.a;if(a!=null)values.push(a);
 const min=Math.min(...values),range=Math.max(...values)-min||1,y=(v:number)=>95-(v-min)/range*65;
 return <div className="chart"><svg viewBox="0 0 510 130" role="img" aria-label="真实采样价格轨迹">{[30,63,96].map(v=><line key={v} x1="8" x2="502" y1={v} y2={v} stroke="#e7ece4" strokeDasharray="3 5"/>)}{valid.length>1?<><path d={valid.map((p,i)=>`${i?'L':'M'} ${10+i/(valid.length-1)*490} ${y(p.mid!)}`).join(' ')} fill="none" stroke="#28846e" strokeWidth="2.5"/>{a!=null&&<line x1="10" x2="500" y1={y(a)} y2={y(a)} stroke="#b3a16c" strokeDasharray="5 5"/>}</>:<text x="255" y="67" textAnchor="middle" fill="#96a18b" fontSize="12">累积两个有效快照后显示轨迹</text>}<text x="10" y="122" fill="#a2ae98" fontSize="10">{clock(valid[0]?.at)}</text><text x="500" y="122" textAnchor="end" fill="#a2ae98" fontSize="10">{clock(valid.at(-1)?.at)}</text></svg></div>;
}
function csv(rows:unknown[][],name:string){const text='\ufeff'+rows.map(r=>r.map(v=>{let s=String(v??'');if(/^[=+@\-]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';}).join(',')).join('\r\n');const url=URL.createObjectURL(new Blob([text],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
const NAV=[{id:'monitor',label:'价差监控',icon:LayoutGrid},{id:'funding',label:'资金费套利',icon:Zap},{id:'dividends',label:'分红套利',icon:CalendarRange},{id:'momentum',label:'美股动量研究',icon:ChartNoAxesCombined},{id:'rebalance',label:'每月调仓',icon:CalendarSync},{id:'registry',label:'标的研究',icon:Globe2},{id:'health',label:'数据健康',icon:Activity}];

export default function Home(){
 const [rawSnapshot,setSnapshot]=useState<Snapshot|null>(null),[settings,setSettings]=useState<Settings>(DEFAULT_SETTINGS),[now,setNow]=useState(0),[loading,setLoading]=useState(true),[error,setError]=useState('');
 const [region,setRegion]=useState<'CN'|'US'>('CN');
 const [fundingScope,setFundingScope]=useState<FundingScope|'CRYPTO'>('ALL');
 const [universeIndex,setUniverseIndex]=useState('all');
 const inUniverse=(id:string)=>universeIndex==='all'||universeIndex==='multi'&&VENUES.every(venue=>US_MARKETS[id]?.[venue])||US_UNIVERSE.securities.some(a=>a.id===id&&a.indices.includes(universeIndex));
 const [section,setSection]=useState('monitor'),[tab,setTab]=useState('reference'),[selected,setSelected]=useState('CXMT'),[search,setSearch]=useState(''),[venue,setVenue]=useState('全部平台'),[sort,setSort]=useState('absolute');
 const dual=useMemo(()=>rawSnapshot&&rawSnapshot.region!=='ALL'?(tab==='reference'?equityScope:monitorScope)(rawSnapshot,id=>region!=='US'||inUniverse(id)):null,[rawSnapshot,region,universeIndex,tab]);
 const snapshot=section==='monitor'?dual:rawSnapshot;
 useEffect(()=>{
  if(section==='monitor'&&dual&&!dual.assets.some(a=>a.id===selected)){
   setSelected(dual.assets[0]?.id??'');
  }
 },[section,dual,selected]);
 const usdRate=usdReferenceRate(snapshot,settings,now||Date.now()),usdFxLabel=settings.usdFxMode==='live'?'市场 USD/USDT':'手动 USD/USDT';
 const isUS=region==='US',cashLabel=isUS?'美股正股':'A股 / 港股正股',cashPrefix=isUS?'$':'¥';
 const fullSessionSource=snapshot?.health.some(h=>h.source==='美股全时段授权行情'||h.source==='长桥全时段正股')??false;
 const cashProvider=snapshot?.health.some(h=>h.source==='长桥全时段正股')?'长桥':'Alpaca';

 const [auto,setAuto]=useState(true),[onlyValid,setOnlyValid]=useState(false),[showSettings,setShowSettings]=useState(false),[showAlert,setShowAlert]=useState(false),[armed,setArmed]=useState(false),[toast,setToast]=useState(''),[historyPoints,setPoints]=useState<Point[]>([]);
 const points=useMemo(()=>{
  const ids=new Set(dual?.assets.map(a=>a.id));
  return historyPoints.filter(p=>ids.has(p.asset));
 },[dual,historyPoints]);
 const polling=useRef(false),hydrated=useRef(false),alerts=useRef<Record<string,Confirmation>>({}),lastAlert=useRef(0),requestSeq=useRef(0),requestRegion=useRef('CN');
 useEffect(()=>{setNow(Date.now());try{const s=JSON.parse(localStorage.getItem('ashare-settings-v1')??'null');if(s)setSettings(normalizeSettings(s));const h=JSON.parse(localStorage.getItem('ashare-observations-binance-v3')??'[]');if(Array.isArray(h))setPoints(h.filter(p=>Number.isFinite(p.at)&&typeof p.asset==='string'&&(p.asset!=='ZHONGJI'||p.referenceCode==='3308.HK')).slice(-2200));}catch{}hydrated.current=true;const t=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(t);},[]);
 useEffect(()=>{if(hydrated.current)try{localStorage.setItem('ashare-settings-v1',JSON.stringify(settings));}catch{}},[settings]);
 const fundingView=section==='funding';
 const cryptoView=fundingView&&fundingScope==='CRYPTO';
 const unavailable=feedAvailability(snapshot);
 const refresh=useCallback(async()=>{if(cryptoView)return;const requestKey=fundingView?'funding':region;if(polling.current&&requestRegion.current===requestKey)return;polling.current=true;requestRegion.current=requestKey;const seq=++requestSeq.current;setLoading(true);setError('');try{const s=await (fundingView?loadFundingSnapshot():loadMarketSnapshot(region));if(!Array.isArray(s.assets)||!Array.isArray(s.markets)||(s.region??'CN')!==(fundingView?'ALL':region))throw new Error('数据市场或格式异常');if(seq===requestSeq.current)setSnapshot(s);}catch(e){if(seq===requestSeq.current)setError(e instanceof Error?e.message:'行情服务不可用');}finally{if(seq===requestSeq.current){setLoading(false);polling.current=false;}}},[region,fundingView,cryptoView]);
 useEffect(()=>{void refresh();},[refresh]);
 useEffect(()=>{if(!auto||!['monitor','funding','health'].includes(section))return;return startVisiblePolling(document,refresh,DATA_POLICY.browserMs);},[auto,refresh,section]);
 useEffect(()=>{if(!snapshot||section!=='monitor')return;setPoints(old=>{if(old.some(p=>p.at===snapshot.at))return old;const next=[...old,...snapshot.assets.map(a=>{const mid=snapshot.markets.filter(m=>m.asset===a.id&&m.venue==='Binance'&&m.mapping==='verified'&&m.sourceTime&&m.sourceTime<=snapshot.at&&ageSeconds(m.sourceTime,snapshot.at)<=settings.ttlSeconds).map(m=>marketMid(m,snapshot,snapshot.at)).find(p=>p!==null)??null,ref=referenceInUsdt(snapshot,a,settings,snapshot.at);return {referenceCode:a.code,at:snapshot.at,asset:a.id,a:ref,mid,gap:mid&&ref?(mid/ref-1)*100:null};})].slice(-2200);try{localStorage.setItem('ashare-observations-binance-v3',JSON.stringify(next));}catch{}return next;});},[snapshot,settings,section]);
 const [selectedCross,setSelectedCross]=useState(''),[crossMode,setCrossMode]=useState<CrossMode>('carry'),[crossShowAll,setCrossShowAll]=useState(true);
 const crossPairs=useMemo(()=>snapshot&&section==='monitor'&&tab==='pairs'?calculateCrossVenuePairs(snapshot,settings,now,'visible50'):[],[snapshot,settings,now,section,tab]);
 const pairs=fundingView?[]:crossPairs;
 const valid=pairs.filter(p=>!p.reasons.length),positive=rankCrossOpportunities(crossPairs,crossMode).filter(g=>crossAssessment(g.best,crossMode).positive).map(g=>g.best);
 const selectedOpportunities=rankCrossOpportunities(crossPairs.filter(p=>p.asset===selected),crossMode);
 const topCross=crossPairs.find(p=>p.id===selectedCross&&p.asset===selected)??selectedOpportunities.find(g=>crossShowAll||crossAssessment(g.best,crossMode).positive)?.best;
 useEffect(()=>{alerts.current={};lastAlert.current=0;},[armed,section,region,settings,universeIndex]);
 useEffect(()=>{
  if(!armed||section!=='monitor'||!snapshot||error){alerts.current={};return;}
  if(lastAlert.current===snapshot.at)return;
  lastAlert.current=snapshot.at;
  const eligible=crossPairs.filter(p=>alertEligible(p,settings.minGapPct));
  const hits=eligible.filter(p=>{
   alerts.current[p.id]=confirmQuotes(alerts.current[p.id],p.buy.sourceTime!,p.sell.sourceTime!);
   return alerts.current[p.id].count>=3;
  });
  for(const id of Object.keys(alerts.current))if(!eligible.some(p=>p.id===id))delete alerts.current[id];
  if(hits.length){setToast(hits.length+' 个方向连续 3 次通过价差不变和收款减半测试，未来收益未锁定');alerts.current={};}
 },[armed,section,snapshot,crossPairs,settings,error]);
 useEffect(()=>{if(!toast)return;const t=setTimeout(()=>setToast(''),7000);return()=>clearTimeout(t);},[toast]);
 const rows=useMemo(()=>!snapshot||fundingView?[]:snapshot.assets.map(a=>{const q=snapshot.aquotes[a.id],ms=snapshot.markets.filter(m=>m.asset===a.id&&(venue==='全部平台'||m.venue===venue)),ref=referenceInUsdt(snapshot,a,settings,now);const prices=ms.map(m=>({m,p:marketMid(m,snapshot,now)})).filter(x=>x.p!==null&&x.m.mapping==='verified'&&ageSeconds(x.m.sourceTime,now)<=settings.ttlSeconds);const quotes=prices.map(x=>({...x,gap:ref?(x.p!/ref-1)*100:null})).filter(x=>x.gap!==null);const strongest=[...quotes].sort((x,y)=>compareDeviation(x.gap!,y.gap!,"absolute"))[0];const best=quotes.sort((x,y)=>compareDeviation(x.gap!,y.gap!,sort))[0];return {a,q,ms,ref,best,strongest,quotes};}).filter(r=>(!isUS||inUniverse(r.a.id))&&`${r.a.name} ${r.a.code} ${r.a.id}`.toLowerCase().includes(search.toLowerCase())&&(venue==='全部平台'||r.ms.length)&&(!onlyValid||r.best)).sort((a,b)=>Number(!!b.best)-Number(!!a.best)||(sort==='premium'?(b.best?.gap??-Infinity)-(a.best?.gap??-Infinity):sort==='discount'?(a.best?.gap??Infinity)-(b.best?.gap??Infinity):Math.abs(b.best?.gap??0)-Math.abs(a.best?.gap??0))),[snapshot,settings,now,search,venue,onlyValid,sort,universeIndex,isUS,fundingView]);
 const focus=tab==='reference'&&section==='monitor'&&!rows.some(r=>r.a.id===selected)?rows[0]?.a.id??'':selected;
 const asset=snapshot?.assets.find(a=>a.id===focus),aquote=snapshot?.aquotes[focus],assetMarkets=snapshot?.markets.filter(m=>m.asset===focus&&(tab!=='reference'||venue==='全部平台'||venue===m.venue))??[];
 const isHK=asset?.currency==='HKD',focusLabel=isHK?'港股3308.HK':isUS?'美股正股':'A股',focusPrefix=isHK?'HK$':cashPrefix,hkConversion=hkdConversion(snapshot?.hkdFx,now||Date.now());
 const selectedReference=snapshot&&asset?referenceInUsdt(snapshot,asset,settings,now):null;
 const referenceBest=snapshot&&aquote&&selectedReference?assetMarkets.map(m=>({m,p:marketMid(m,snapshot,now)})).filter(x=>x.p!==null&&x.m.mapping==='verified'&&ageSeconds(x.m.sourceTime,now)<=settings.ttlSeconds).sort((a,b)=>compareDeviation(a.p!/selectedReference-1,b.p!/selectedReference-1,sort))[0]:null;
 const maxDev=rows.map(r=>({...r,best:r.strongest})).filter(r=>r.best?.m.mapping==='verified').sort((a,b)=>Math.abs(b.best!.gap!)-Math.abs(a.best!.gap!))[0],maxGap=valid.filter(p=>p.gapPct!==null).sort((a,b)=>b.gapPct!-a.gapPct!)[0],healthy=snapshot?.health.filter(h=>h.ok).length??0;
 const shownPairs=pairs.filter(p=>{
  if(onlyValid&&p.reasons.length)return false;
  const security=snapshot?.assets.find(a=>a.id===p.asset);
  return [p.asset,security?.name,security?.code,p.buy.symbol,p.sell.symbol].join(' ').toLowerCase().includes(search.trim().toLowerCase());
 });
 function chooseFunding(key:FundingScope|'CRYPTO'){
  setFundingScope(key);
  const hash=key==='CRYPTO'?'#funding-crypto':'#funding';
  if(window.location.hash!==hash)window.history.pushState(null,'',hash);
 }
 function navigateSection(next:string){
  if(next==='funding'&&section!=='funding')setFundingScope('ALL');
  if((next==='funding')!==fundingView)setSnapshot(null);
  setSection(next);
  if(next==='funding'&&section==='funding'&&cryptoView){window.scrollTo(0,0);return;}
  if(window.location.hash!=='#'+next)window.history.pushState(null,'','#'+next);
  window.scrollTo(0,0);
 }
 useEffect(()=>{
  const restore=()=>{
   const next=window.location.hash.slice(1)||'monitor';
   if(next==='funding-crypto'){setFundingScope('CRYPTO');setSection('funding');return;}
   if(next==='funding')setFundingScope('ALL');
   if(next==='paper'){
    window.history.replaceState(null,'','#monitor');
    setSection('monitor');
   }else if(NAV.some(item=>item.id===next))setSection(next);
  };
  restore();
  window.addEventListener('hashchange',restore);
  return ()=>window.removeEventListener('hashchange',restore);
 },[]);
 function update(key:keyof Settings,value:string){const n=Number(value);if(value!==''&&Number.isFinite(n)&&n>=0)setSettings(s=>({...s,[key]:key==='fx'||key==='usdPerUsdt'?Math.max(.0001,n):n}));}
 function switchRegion(next:'CN'|'US'){if(next===region)return;setRegion(next);setSnapshot(null);setSelected(next==='US'?'NVDA':'CXMT');setSearch('');setVenue('全部平台');setOnlyValid(false);alerts.current={};lastAlert.current=0;}
 function exportCurrent(){
  if(section==='monitor'&&tab==='reference'&&snapshot){
   csv([['采样时间','证券','正股代码','正股来源','正股原价','正股币种','正股源时间','正股 USDT','平台','合约','合约源时间','中间价 USDT','偏离 %','时间说明'],
    ...rows.flatMap(r=>r.ms.map(m=>{
     const x=r.quotes.find(x=>x.m===m);
     return [stamp(snapshot.at),r.a.id,r.a.code,r.q?.source,r.q?.price,r.a.currency??'CNY',r.q?stamp(r.q.sourceTime):'',r.ref,exchangeName(m.venue),m.symbol,m.sourceTime?stamp(m.sourceTime):'',x?.p,x?.gap,referenceComparison(r.q,m,now)];
    }))],'合约相对正股.csv');
   return;
  }
  if(snapshot)csv([['时间','证券','平台','API符号','币种','bid','ask','源时间','状态','映射'],...snapshot.markets.map(m=>[stamp(snapshot.at),m.asset,m.venue,m.symbol,m.quote,m.bids[0]?.price,m.asks[0]?.price,m.sourceTime?stamp(m.sourceTime):'',m.status,m.mapping])],'跨市场行情.csv');}
 return <div className="app-shell"><aside className="sidebar"><a href="#" className="brand" onClick={e=>{e.preventDefault();navigateSection('monitor');}}><span className="brand-symbol"><i/><i/><i/></span><span>折价雷达<small>SPREAD OBSERVATORY</small></span></a><div className="workspace-label">工作空间 <span>个人监控</span></div><nav>{NAV.map(n=><button key={n.id} aria-label={n.label} className={'nav-item '+(section===n.id?'active':'')} aria-current={section===n.id?'page':undefined} title={n.label} onClick={()=>navigateSection(n.id)}><n.icon size={17}/><span>{n.label}</span>{n.id==='monitor'&&<b>{dual?.assets.length??'—'}</b>}</button>)}</nav>{!cryptoView&&!['momentum','rebalance','dividends'].includes(section)&&<div className="sidebar-note"><span className="eyebrow">{fundingView?'总名义金额':'YOUR REFERENCE'}</span><div>{fundingView?'':isHK?'HK$':isUS?'$':'¥'} <strong>{fundingView?'10,000':fmt(isHK?hkConversion?.hkdPerUsdt:isUS?usdRate:settings.fx, isHK||isUS?6:2)}</strong><small>{fundingView?' U':'/ USDT'}</small></div><p>{fundingView?'多空各 5,000 U':isHK?'港股使用独立两段汇率':isUS?'美股以美元报价，独立于6.66':'A 股价格按固定汇率折算'}<br/>{fundingView?'固定名义 · 不复投':isHK?'长桥港元汇率 × USDT/USD报价':isUS?settings.usdFxMode==='live'?'USD/USDT按市场双边估值':'USD/USDT为手动估值':'港股单独按HKD/USDT换算'}</p><button onClick={()=>setShowSettings(true)}>调整计算口径 <ArrowUpRight size={14}/></button></div>}<div className="sidebar-bottom"><button onClick={()=>setShowSettings(true)}><Settings2 size={16}/>监控设置</button><div className="profile"><span>个</span><div>个人研究终端<small>只读行情 · 无交易权限</small></div><ShieldCheck size={16}/></div></div></aside>
 <main className="main"><header className="topbar"><div className="breadcrumb">工作空间 <ChevronRight size={12}/><span>{NAV.find(n=>n.id===section)?.label}</span></div><div className="top-actions"><span className="readonly"><i/>{['momentum','rebalance'].includes(section)?'历史数据回测':'公开只读行情'}</span><button className={'icon-button '+(armed?'green':'')} aria-label="观察提醒" onClick={()=>setShowAlert(true)}><Bell size={18}/></button><button className="avatar" aria-label="个人设置" onClick={()=>setShowSettings(true)}>个</button></div></header>
 <div className={fundingView?'content fc-content':'content'}><div className="page-heading"><div><h1>{NAV.find(n=>n.id===section)?.label}</h1>{section==='monitor'&&<p>{tab==='reference'?'Hyperliquid XYZ、Binance 合约中间价相对券商正股成交价':'同标的跨所价差 · Binance 或 Bitget × Hyperliquid XYZ'}</p>}{section==='rebalance'&&<p>每月定额 10,000 美元 · 月末清仓与滚仓对比</p>}{section==='momentum'&&<p>标普 500 与 Nasdaq-100 历史成分 · 月末选股 · 下一交易日收盘执行</p>}</div>{section==='dividends'?<span>Binance × Hyperliquid · Bitget</span>:section==='rebalance'?<button className="button" onClick={()=>navigateSection('momentum')}>美股动量研究 <ArrowUpRight size={14}/></button>:section==='momentum'?<a className="button" href="/momentum-v36.html">V36 历史回放 <ArrowUpRight size={14}/></a>:<div className="heading-actions">{section==='monitor'&&<button className="button" onClick={()=>navigateSection('momentum')}><ChartNoAxesCombined size={15}/>动量回测</button>}<div className="region-switch" role="group" aria-label={fundingView?"选择资金费市场":"选择股票市场"}>{fundingView?<>{([['ALL','全部证券'],['CN','A股 / 港股'],['US','美股'],['CRYPTO','加密永续']] as const).map(([key,label])=><button key={key} className={fundingScope===key?'active':''} onClick={()=>chooseFunding(key)}>{label}</button>)}</>:<><button className={!isUS?'active':''} onClick={()=>switchRegion('CN')}>A股 / 港股</button><button className={isUS?'active':''} onClick={()=>switchRegion('US')}>美股</button></>}</div>{!cryptoView&&<><button className="button" aria-label="导出行情" disabled={!snapshot} onClick={exportCurrent}><Download size={14}/>导出行情</button><button className="button primary" aria-label={loading?"采集行情":"刷新数据"} disabled={loading} onClick={()=>void refresh()}><RefreshCw size={14} className={loading?'spinning':''}/>{loading?'采集行情':'刷新数据'}</button></>}</div>}</div>
 {section==='dividends'?<DividendDesk/>:section==='rebalance'?<MonthlyRebalance/>:section==='momentum'?<MomentumWorkspace/>:fundingView?null:<><div className="market-strip"><div><i className="status-dot amber"/>{now?(isUS?usSession(now)+(usSession(now).startsWith('美股夜盘')?(fullSessionSource?' · 夜盘参考见标的时效':' · 夜盘行情缺失'):''):isHK?hkSession(now):chinaSession(now)):'读取市场状态'}<span className="divider"/>{isUS?'NYSE / Nasdaq':'沪深 / 香港市场'}<small>{isUS?'美国东部时区含DST，报价显示北京时间':'节假日及停牌以证券状态为准'}</small></div><div><span className="mono">{now?clock(now):'—'}</span> CST <span className="divider"/><button onClick={()=>setAuto(!auto)} className="auto-toggle"><span className={'toggle '+(auto?'on':'')}/>{auto?'每分钟可见时采样':'采样已暂停'}</button></div></div>
 {unavailable&&<div className="error-banner" role="alert"><strong>{unavailable.title}</strong>。{unavailable.detail}<button onClick={()=>navigateSection('health')}>查看数据健康</button></div>}{error&&<div className="error-banner" role="alert">{error}。上一快照按源时间过期，不作为实时行情。<button onClick={()=>void refresh()}>重试</button></div>}{!snapshot&&<div className="loading-state"><RefreshCw size={18} className="spinning"/><span>正在请求真实行情<small>各平台独立采集，缺失数据不会用示例值填充。</small></span></div>}
 </>}
 {section==='monitor'&&<><div className="stats-grid">{tab==='reference'?<div className="stat-card"><div className="stat-label">最大绝对偏离 · 含旧成交 <CircleHelp size={14}/></div><div className={'stat-value '+((maxDev?.best?.gap??0)>=0?'green':'red')}>{signed(maxDev?.best?.gap)}<span>%</span><ArrowUpRight size={22}/></div><div className="stat-bottom">{maxDev?<><b>{maxDev.a.name}</b><span>{exchangeName(maxDev.best!.m.venue)} · {referenceRelation(maxDev.best?.gap)}</span></>:<span>等待有效报价</span>}</div><small className="stat-foot">{maxDev&&referenceComparison(maxDev.q,maxDev.best?.m,now)} · {maxDev?.a.currency==='HKD'?'港股按独立 HKD/USDT 汇率折算':isUS?usdFxLabel+' '+fmt(usdRate,6):'A股固定 '+fmt(settings.fx)+' 折算'} · 非兑现利润</small></div>:<div className="stat-card"><div className="stat-label">双所共同标的 <CircleHelp size={14}/></div><div className="stat-value">{snapshot?snapshot.assets.length:'—'}<span>只</span></div><div className="stat-bottom">通过校验 {new Set(valid.map(p=>p.asset)).size} 只</div><small className="stat-foot">同一证券 · 两所盘口时间差 ≤ 5 秒</small></div>}{tab==='reference'?VENUES.map(v=><div key={v} className="stat-card">
 <div className="stat-label">{exchangeName(v)} · 可比正股</div>
 <div className="stat-value">{rows.filter(r=>r.quotes.some(x=>x.m.venue===v)).length}<span> / {rows.filter(r=>r.ms.some(m=>m.venue===v)).length} 只</span></div>
 <div className="stat-bottom">当前筛选 · 有偏离值 / 已核验挂牌</div>
 <small className="stat-foot">含非同步参考 · 非可成交价</small></div>):<><div className="stat-card"><div className="stat-label">最大开仓差 · 未扣费 <ArrowRight size={14}/></div><div className={'stat-value '+((maxGap?.gapPct??0)>=0?'green':'red')}>{signed(maxGap?.gapPct,4)}<span>%</span></div><div className="stat-bottom">{maxGap?<span>{maxGap.asset} · 买 {maxGap.buy.venue} / 空 {maxGap.sell.venue}</span>:<span>暂无通过数据校验的组合</span>}</div><small className="stat-foot">（空方卖价 ÷ 多方买价 − 1）× 100%</small></div><div className="stat-card"><div className="stat-label">{crossMode==='carry'?'价差不变 · 预估净收益为正':'假设收敛 · 预估净收益为正'} <ShieldCheck size={14}/></div><div className="stat-value">{snapshot?positive.length:'—'}<span>组</span><b className="stat-pill">{fmt(settings.budget,0)} U</b></div><div className="stat-bottom">预估持仓 {settings.holdHours}h · 全周期成本</div><small className="stat-foot">未来价差与费率为假设，账户条件待确认</small></div></>}<div className="stat-card dark"><div className="stat-label">行情源连接 <Activity size={14}/></div><div className="stat-value">{snapshot?healthy:'—'}<span>/ {snapshot?.health.length??8}</span><div className="signal-bars"><i/><i/><i/><i/></div></div><div className="stat-bottom">上次采集 {clock(snapshot?.at)}</div><button className="stat-foot" onClick={()=>navigateSection('health')}>查看源状态与延迟 <ArrowRight size={12}/></button></div></div>
 <SectionDetails title="参考价格与收益边界"> <div className="notice"><ShieldCheck size={16}/><strong>价差 ≠ 已锁定收益</strong><p>{isUS?(fullSessionSource?`正股已选${cashProvider}授权源；按成交源时间择新，采集离线、过期与权限缺失分别标记。`:'正股按源时间选最新常规盘／盘前／盘后参考；夜盘行情缺失时沿用最近价格，原时间不刷新。'):'A/H 股单独映射；休市参考、深度不足和待核验市场不列为有效组合。'}</p></div>
</SectionDetails>

 <div className="monitor-layout"><section className="panel watch-panel"><div className="panel-heading"><div className="tab-list"><button className={tab==='reference'?'selected':''} onClick={()=>{setTab('reference');setOnlyValid(false);}}>合约 vs 正股 <span>{rows.length}</span></button><button className={tab==='pairs'?'selected':''} onClick={()=>{setTab('pairs');setOnlyValid(false);setVenue('全部平台');}}>跨所价差 <span>{new Set(shownPairs.map(p=>p.asset)).size}</span></button></div><button className="icon-button" aria-label="调整计算参数" onClick={()=>setShowSettings(true)}><SlidersHorizontal size={16}/></button></div><div className="table-tools"><div className="search-field"><Search size={15}/><input aria-label="搜索标的" placeholder="搜索名称、代码或符号" value={search} onChange={e=>setSearch(e.target.value)}/></div>{isUS&&<label className="select-wrap"><select aria-label="美股指数范围" value={universeIndex==='multi'?'all':universeIndex} onChange={e=>setUniverseIndex(e.target.value)}><option value="all">{tab==='reference'?'全部美股':'全部双所'}</option><option value="NDX100">纳斯达克 100</option><option value="SP500">标普 500</option></select><ChevronDown size={12}/></label>}{tab==='reference'&&<label className="select-wrap"><select aria-label="筛选平台"  value={venue} onChange={e=>setVenue(e.target.value)}><option>全部平台</option>{VENUES.map(v=><option key={v} value={v}>{exchangeName(v)}</option>)}</select><ChevronDown size={12}/></label>}<button className={'filter-button '+(onlyValid?'is-on':'')} onClick={()=>setOnlyValid(!onlyValid)}><ListFilter size={14}/>{onlyValid?(tab==='reference'?'仅有价差':'仅有效组合'):'全部状态'}</button></div>
 <SectionDetails title="价差计算口径"><div className="comparison-rule">{tab==='reference'?<>合约相对正股偏离 =（合约中间价 ÷ 正股参考价 − 1）× 100%；均折算为 U。<br/>正值为溢价，负值为折价。正股按来源标注，非长桥报价仅作参考。固定汇率、交易时段和成交时间差都可能造成持续偏离。</>:<>跨所开仓差 =（做空平台卖出均价 ÷ 做多平台买入均价 − 1）× 100%；均折算为 U。<br/>两所持仓要分别平仓。若价差不变，开仓差会在退出时抵消，还需支付买卖点差和手续费。</>}</div></SectionDetails><div className="table-scroll">{tab==='reference'?<table className="market-table equity-monitor"><thead><tr><th>标的 / 市场</th><th className="right">{cashLabel} / 参考 U</th>{VENUES.map(v=><th key={v} className="right">{exchangeName(v)}<small>偏离 / 中间价 U</small></th>)}
<th><button onClick={()=>setSort(sort==='absolute'?'premium':sort==='premium'?'discount':'absolute')}>{sort==='absolute'?'绝对偏离 ↓':sort==='premium'?'溢价 ↓':'折价 ↑'}</button></th><th/></tr></thead><tbody>{!rows.length&&<tr><td colSpan={6}>当前筛选范围没有返回报价。</td></tr>}{rows.map(r=><tr key={r.a.id} className={focus===r.a.id?'selected-row':''} onClick={()=>setSelected(r.a.id)} tabIndex={0} onKeyDown={e=>{if(e.key==='Enter')setSelected(r.a.id);}}><td><div className="asset-cell"><span className="asset-symbol">{r.a.name[0]}</span><div><strong>{r.a.name}</strong><small>{r.a.code} <b>{r.a.region==='HK'?'HK':r.a.kind==='ADS'?'ADS':isUS?'US':'A'}</b></small></div></div></td><td className="right"><span className="mono">{r.q?(r.a.currency==='HKD'?'HK$':cashPrefix)+' '+fmt(r.q.price,isUS?3:2):'—'}</span><small className="mono">{fmt(r.ref,4)} U</small>{r.q&&<small>{stamp(r.q.sourceTime)}</small>}</td>{VENUES.map(v=>{
 const m=r.ms.find(m=>m.venue===v),x=r.quotes.find(x=>x.m.venue===v);
 return <td key={v} className="right" title={m?.error??m?.symbol}>
 {x?<><strong className={'mono '+(x.gap!>=0?'green':'red')}>{signed(x.gap,4)}%</strong>
 <small className="mono">{fmt(x.p,4)} U · {clock(x.m.sourceTime)}</small>
 <small>{Math.abs(x.m.sourceTime!-r.q.sourceTime)>5000?'非同步 · ':''}相差 {fmt(Math.abs(x.m.sourceTime!-r.q.sourceTime)/1000,1)} 秒</small></>:
 <span className="muted">{venue!=='全部平台'&&venue!==v?'已筛除':!m?'未核验挂牌':!m.sourceTime||!m.bids.length||!m.asks.length?'盘口缺失':!r.q?'缺正股':!r.ref?'缺汇率':ageSeconds(m.sourceTime,now)>settings.ttlSeconds?'盘口过期':'盘口或汇率无效'}</span>}</td>;
})}
<td><small>{r.q?.source.split(' · ')[0]??'正股缺失'}</small>
<small>{isUS?cashReferenceStatus(r.q,now):r.q?staleReference(r.q,now)?'旧成交参考':'快照参考':'—'}</small></td><td><ChevronRight size={14}/></td></tr>)}</tbody></table>:<CrossVenueTable assets={snapshot?.assets??[]} pairs={shownPairs} allPairs={crossPairs} settings={settings} mode={crossMode} showAll={crossShowAll} onMode={mode=>{setCrossMode(mode);setSelectedCross('');}} onShowAll={setCrossShowAll} onHoldHours={holdHours=>setSettings(s=>({...s,holdHours}))} onSelect={p=>{setSelected(p.asset);setSelectedCross(p.id);}}/>}{tab==='reference'&&!rows.length&&<div className="empty-state">{snapshot?'没有符合筛选条件的记录':'等待真实行情返回'}</div>}</div><div className="table-footer"><span><i className="status-dot"/> {tab==='reference'?rows.length:shownPairs.length} {tab==='reference'?'项':'条原始双向候选，平台对已合并'} · 原生币价归一为 USDT 等值</span><span>采集 {clock(snapshot?.at)} · 每分钟更新</span></div></section>
 <aside className="detail-column"><section className="panel detail-panel"><div className="detail-header"><div><span className="small-label">MARKET FOCUS</span><h2>{asset?.name??'等待标的'} <small>{asset?.code??''}</small></h2></div><Activity size={20}/></div><div className="focus-prices"><div><small>{focusLabel}参考价格</small><strong>{focusPrefix} {fmt(aquote?.price)}</strong><span>{aquote?stamp(aquote.sourceTime)+' · '+(isUS?cashReferenceStatus(aquote,now):aquote.source.split(' · ')[0]):'等待来源'}</span></div><ArrowRight size={18}/><div><small>{isHK?'按 '+fmt(hkConversion?.hkdPerUsdt,6)+' HKD / USDT':isUS?usdFxLabel+' '+fmt(usdRate,6):'按 '+fmt(settings.fx)+' 折算'}</small><strong className="green">{fmt(selectedReference,3)} <em>U</em></strong><span>USDT 等值 / 股</span></div></div>{asset?.notes&&<p className="detail-note">{asset.notes}</p>}{isHK&&<HkdReferencePanel fx={snapshot?.hkdFx} quote={aquote} now={now}/ >}{isUS&&<UsdReferencePanel snapshot={snapshot} settings={settings} quote={aquote} now={now}/>}<div className="reference-direction">{referenceBest&&selectedReference&&<span>{exchangeName(referenceBest.m.venue)}合约 {fmt(referenceBest.p,3)} U ÷ 正股 {fmt(selectedReference,3)} U：{signed((referenceBest.p!/selectedReference-1)*100)}% · {referenceRelation((referenceBest.p!/selectedReference-1)*100)}</span>}<small>{focusLabel}估值参考 · 不计入跨所收益</small>{referenceBest&&<small>{referenceComparison(aquote,referenceBest.m,now)}</small>}<span>{isHK?'港股时段、借券、整手、印花税及外汇兑换成本需单独确认；当前为成交参考，未接股票执行盘口。':isUS?'借券、现金结算、盘前盘后权限及账户条件未确认；T+1交收不等于A股T+1卖出限制。':'A 股时段、库存、T+1、券源及账户条件未确认。'}</span></div><Chart points={points.filter(p=>p.asset===focus).slice(-90)}/><div className="chart-legend"><span><i/>Binance 中间价</span><span><i/>正股折算参考</span></div><div className="venue-comparison-label">各平台：原生 bid / ask · 合约中间价相对正股参考价</div><div className="venue-quotes">{assetMarkets.map(m=><div className="quote-row" key={m.id}><span><VenueMark name={m.venue}/><b>{exchangeName(m.venue)}</b><small>{m.quote}</small></span><span className="mono">{fmt(m.bids[0]?.price,3)} / {fmt(m.asks[0]?.price,3)}</span><em className="quote-premium">{(()=>{const mid=snapshot&&m.mapping==='verified'&&ageSeconds(m.sourceTime,now)<=settings.ttlSeconds?marketMid(m,snapshot,now):null;const gap=mid!==null&&selectedReference?(mid/selectedReference-1)*100:null;return gap==null?'相对正股 —':`${gap>0?'溢价':gap<0?'折价':'持平'} ${signed(gap)}%`;})()}</em><span className={m.status==='trading'&&ageSeconds(m.sourceTime,now)<=settings.ttlSeconds?'green':'muted'}>{m.status!=='trading'?'缺失':ageSeconds(m.sourceTime,now)>settings.ttlSeconds?'待核/过期':m.mapping!=='verified'?'映射待核 / 仅观察':'双边'}</span></div>)}</div><p className="detail-note"><CircleHelp size={13}/>原生 bid / ask。轨迹来自浏览器采样；历史折算保留采样时的设置。{isUS&&<><br/>正股来源：{aquote?.source??'等待来源'}。分钟价格不是可成交买卖报价。</>}</p></section>
 {tab==='pairs'&&(topCross?<CrossVenueDetail pair={topCross} settings={settings} mode={crossMode}/>:<section className="panel strategy-card"><div className="section-title"><span><Zap size={16}/>等待收益条件</span></div><p>{asset?.name??selected} 当前没有通过数据校验、且在所选情景中净收益为正的方向。</p><p>先等待资金费覆盖完整开平成本，或切换价差收敛情景检查平仓目标；延长持仓并不一定改善收益。</p><button className="button full" onClick={()=>{setTab('pairs');setCrossShowAll(true);}}>查看未达标原因与反向比较</button></section>)}</aside></div></>}
 {section==='health'&&<HealthView snapshot={snapshot} now={now} ttl={settings.ttlSeconds}/>}
 {section==='monitor'&&tab==='pairs'&&<SectionDetails title="策略研究与模拟对账"><SpreadReplayStudy snapshot={snapshot} asset={selected} now={now}/></SectionDetails>}
 {section==='monitor'&&tab==='pairs'&&<MarketCapacityPanel snapshot={snapshot} now={now} assetId={selected} budget={10000}/>}
 {section==='funding'&&fundingScope==='CRYPTO'&&<CryptoFunding now={now}/>}
 {section==='funding'&&fundingScope!=='CRYPTO'&&<FundingMonitor status={<div className="fc-status">
    {error||unavailable?<button className="fc-warn" onClick={()=>navigateSection('health')}>{error?'行情请求失败':unavailable?.all?'实时行情中断':unavailable?.names.join('、')+' 行情缺失'} <ArrowUpRight size={13}/></button>:<span>{snapshot?'行情 '+clock(snapshot.at):'行情采集中…'}</span>}
    <button className="auto-toggle" onClick={()=>setAuto(!auto)} aria-pressed={auto}><span className={'toggle '+(auto?'on':'')}/>{auto?'每分钟采样':'采样已暂停'}</button>
  </div>} snapshot={snapshot} scope={fundingScope} settings={settings} now={now} onSettings={()=>setShowSettings(true)}/>}

 {section==='registry'&&isUS&&<UniverseCoverage snapshot={snapshot} index={universeIndex} onIndex={setUniverseIndex}/>}
 {section==='registry'&&<RegistryView snapshot={snapshot} isUS={isUS} cashLabel={cashLabel} assets={snapshot?.assets.filter(a=>!isUS||inUniverse(a.id))??[]}/>}
 {section==='monitor'&&points.length>0&&<SectionDetails title="本机观察记录"><section className="panel standalone"><div className="panel-heading"><h2>本浏览器真实观察记录</h2><button className="button" disabled={!points.length} onClick={()=>csv([['时间','标的','正股参考U（按采样时参数）','Binance 中间价U','偏离%'],...points.map(p=>[stamp(p.at),p.asset,p.a,p.mid,p.gap])],'观察记录.csv')}><Download size={14}/>导出记录</button></div><div className="explainer"><p>最多 2,200 条证券级观察，存储于本浏览器，仅记录打开页面期间的实际采样，不补造历史。这不是完整盘口回放或收益回测。</p></div><div className="table-scroll"><table className="market-table"><thead><tr><th>北京时间</th><th>标的</th><th>正股参考 U</th><th>Binance 中间价 U</th><th>Binance 相对正股参考</th></tr></thead><tbody>{points.slice().reverse().slice(0,200).map((p,i)=><tr key={`${p.at}-${p.asset}-${i}`}><td className="mono">{stamp(p.at)}</td><td>{snapshot?.assets.find(a=>a.id===p.asset)?.name??p.asset}</td><td className="mono">{fmt(p.a,3)}</td><td className="mono">{fmt(p.mid,3)}</td><td className="mono">{signed(p.gap)}%</td></tr>)}</tbody></table>{!points.length&&<div className="empty-state">采集完成后自动留下记录。</div>}</div></section></SectionDetails>}
 <footer className="page-footer"><span>折价雷达 {import.meta.env.VITE_RELEASE_COMMIT && <a href={`https://github.com/Anakin2themoon/ashare-monitor/commit/${import.meta.env.VITE_RELEASE_COMMIT}`}>commit {import.meta.env.VITE_RELEASE_COMMIT.slice(0,12)}</a>}</span><span>{fundingView?'总名义 10,000 U · 历史图表按 UTC 标注':isUS?usdFxLabel+' '+fmt(usdRate,6):'A股固定 '+fmt(settings.fx)+' CNY/USDT · 港股独立HKD/USDT'} · 北京时间</span></footer></div></main>
 {showSettings&&<div className="modal-overlay" onClick={()=>setShowSettings(false)}><section className="settings-modal" role="dialog" aria-modal="true" aria-labelledby="settings-title" onClick={e=>e.stopPropagation()}><header><div><h2 id="settings-title">监控设置</h2></div><button className="icon-button" aria-label="关闭设置" onClick={()=>setShowSettings(false)}><X size={20}/></button></header><p>仅本机保存 · 用于估算，不下单</p><label>美股 USD/USDT 换算方式 <select aria-label="美元汇率模式" value={settings.usdFxMode} onChange={e=>setSettings(s=>({...s,usdFxMode:e.target.value==='manual'?'manual':'live'}))}><option value="live">自动：市场双边中间价（失效时暂停）</option><option value="manual">手动：使用下方估值参数</option></select></label><div className="settings-grid">{([['fx','A股固定换算','CNY / USDT',.01],['usdPerUsdt','手动美元估值','USD / USDT',.0001],['budget','目标买入规模','U',100],['holdHours','预期持仓','小时',1],['residualBps','平仓残余价差','bps',1],['exitBps','退出冲击','bps',1],['bufferBps','额外风险缓冲','bps',1],['feeBps','缺失费率时的单次估计','bps',1],['ttlSeconds','盘口有效期（跨所上限 150 秒）','秒',1],['minGapPct','提醒最低开仓价差','%',.1]] as const).map(([key,label,unit,step])=><label key={key}>{label}<div className="setting-input"><input disabled={key==='usdPerUsdt'&&settings.usdFxMode==='live'} type="number" min={key==='fx'||key==='usdPerUsdt'?.0001:0} step={step} value={settings[key]} onChange={e=>update(key,e.target.value)}/><span>{unit}</span></div></label>)}<label>人民币 / USDT 手动参考<div className="setting-input"><input type="number" min="0.01" step="0.01" placeholder="选填" value={settings.actualFx??''} onChange={e=>setSettings(s=>({...s,actualFx:e.target.value&&Number(e.target.value)>0?Number(e.target.value):null}))}/></div></label></div><div className="settings-note">1 bps = 0.01%。退出成本按双边平均名义额计算。平台费率优先；账户等级、兑换、税费未确认。{!isUS&&!isHK&&settings.actualFx&&aquote&&<p>{asset?.name}：固定参考 {fmt(aquote.price/settings.fx,3)} U；手动实际参考 {fmt(aquote.price/settings.actualFx,3)} U。</p>}</div><footer><button className="button" onClick={()=>setSettings(DEFAULT_SETTINGS)}>恢复初始设置</button><button className="button primary" onClick={()=>setShowSettings(false)}><Check size={14}/>完成设置</button></footer></section></div>}
 {showAlert&&<div className="modal-overlay" onClick={()=>setShowAlert(false)}><section className="settings-modal narrow" role="dialog" aria-modal="true" aria-labelledby="alert-title" onClick={e=>e.stopPropagation()}><header><h2 id="alert-title">观察提醒</h2><button className="icon-button" aria-label="关闭提醒" onClick={()=>setShowAlert(false)}><X size={19}/></button></header><p>连续 3 轮两所报价均更新、开仓差达到 {settings.minGapPct}% 且价差不变、资金费收款减半后仍为正后提示一次，再重新累计。</p><p>仅在价差监控页提醒 · 假设收敛不触发</p><button className="button primary full" onClick={()=>{setArmed(!armed);alerts.current={};setShowAlert(false);setToast(armed?'页面内提醒已关闭':'页面内提醒已启用，等待连续有效快照');}}><Bell size={14}/>{armed?'关闭页面内提醒':'启用页面内提醒'}</button></section></div>}
 {toast&&<div className="toast" role="status"><Bell size={16}/><span>{toast}</span><button aria-label="关闭提示" onClick={()=>setToast('')}><X size={16}/></button></div>}</div>;
}



