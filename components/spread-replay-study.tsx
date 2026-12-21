'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import type {Snapshot} from '../lib/market-types';
import {MAX_REPLAY_FRAMES,parseReplayInput,replayFrame,replaySpread,REPLAY_VERSION,spreadReplayReadiness,type ReplayInput} from '../lib/spread-replay';
import {spreadReplayExample} from '../lib/spread-replay-example';

const title={data:'数据待核', 'no-signal':'条件未达',entry:'入场待核',exit:'持仓待退出',settlement:'结算待核',reconciled:'对账通过'};
const time=(t:number)=>new Date(t).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false});
const number=(x:number,d=4)=>x.toLocaleString('en-US',{maximumFractionDigits:d});
const MB=1024*1024;

function download(name:string,data:unknown){
 const uri=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
 const link=document.createElement('a');
 link.href=uri;
 link.download=name;
 link.click();
 setTimeout(()=>URL.revokeObjectURL(uri),1000);
}

export default function SpreadReplayStudy({snapshot,asset,now}:{snapshot:Snapshot|null;asset:string;now:number}){
 const [tape,setTape]=useState<ReplayInput|null>(null);
 const [recording,setRecording]=useState(false);
 const [report,setReport]=useState<ReplayInput|null>(null);
 const [importError,setImportError]=useState('');
 const lastServerAt=useRef(0);
 const result=useMemo(()=>report?replaySpread(report):null,[report]);
 const binance=snapshot?.health.find(h=>h.source==='Binance');
 const {ready,eligible}=useMemo(()=>snapshot?
  spreadReplayReadiness(replayFrame(snapshot,asset,now)):{ready:false,eligible:false},[snapshot,asset,now]);
 const canRecord=!!snapshot?.assets.some(s=>s.id===asset);
 const recordingHere=recording&&tape?.asset===asset;

 useEffect(()=>{
  if(!recordingHere||!snapshot||snapshot.at<=lastServerAt.current||!canRecord)return;
  const at=Math.max(Date.now(),snapshot.at);
  lastServerAt.current=snapshot.at;
  setTape(previous=>{
   if(!previous||previous.frames.length>=MAX_REPLAY_FRAMES)return previous;
   const frame=replayFrame(snapshot,asset,at);
   return {...previous,asOf:frame.at,frames:[...previous.frames,frame]};
  });
 },[recordingHere,snapshot,asset,canRecord]);

 function begin(){
  setImportError('');
  lastServerAt.current=0;
  setTape({version:REPLAY_VERSION,asset,asOf:Date.now(),frames:[],settlements:[],source:'recorded'});
  setRecording(true);
 }
 function evaluateTape(){
  if(!tape)return;
  try{
   setReport(parseReplayInput({...tape,asOf:Date.now()}));
   setImportError('');
  }catch(e){setImportError(e instanceof Error?e.message:'无法回放');}
 }

 return <section className="panel replay-study" aria-label="策略研究与模拟对账">
  <div className="panel-heading"><h2>策略研究与模拟对账</h2><span>{REPLAY_VERSION}</span></div>
  <div className="replay-body">
   <div className="replay-checks">
    <div><small>当前双所数据</small><strong>{ready?'盘口与费率可评估':binance?.ok===false?'Binance 报价暂停':'等待合格的双边数据'}</strong></div>
    <div><small>价差不变 · 收款减半</small><strong>{ready?(eligible?'有方向通过':'未覆盖成本'):'暂停测算'}</strong></div>
    <div><small>研究参数</small><strong>每腿 500 U · 持有 8 小时</strong></div>
   </div>
   {binance?.ok===false&&<p className="replay-notice">{binance.detail}</p>}
   <div className="replay-actions">
    <button className="button" onClick={()=>{setReport(spreadReplayExample());setImportError('');}}>运行合成示例</button>
    <label className="button">导入回放 JSON <input type="file" accept=".json,application/json" onChange={async e=>{
     const file=e.currentTarget.files?.[0];e.currentTarget.value='';
     if(!file)return;
     try{
      if(file.size>10*MB)throw Error('文件超过 10 MB');
      const parsed=JSON.parse(await file.text());
      setReport(parseReplayInput(parsed?.input??parsed));
      setImportError('');
     }catch(err){setImportError(err instanceof Error?err.message:'无法读取回放文件');}
    }}/></label>
    {!tape&&<button className="button" disabled={!canRecord} onClick={begin}>记录当前标的</button>}
    {tape&&<>
     <button className="button" onClick={()=>setRecording(x=>!x)} disabled={!recording&&(!canRecord||asset!==tape.asset||tape.frames.length>=MAX_REPLAY_FRAMES)}>{recording?'停止记录':'继续记录'}</button>
     <button className="button" disabled={!tape.frames.length} onClick={evaluateTape}>回放本次记录</button>
     <button className="button" disabled={!tape.frames.length} onClick={()=>download(tape.asset+'-回放输入.json',tape)}>导出本次记录</button>
     {!recording&&<button className="button" disabled={!canRecord} onClick={begin}>重新记录当前标的</button>}
    </>}
   </div>
   <p className="replay-notice">记录保留在本页，关闭前可导出。首帧固定为信号，撮合使用后续快照。结算证据可随 JSON 导入。</p>
   {tape&&<p className="replay-notice" aria-live="polite">{tape.asset} · {tape.frames.length} / {MAX_REPLAY_FRAMES} 帧{recording&&asset!==tape.asset?' · 切回记录标的后续录':''}</p>}
   {importError&&<p className="error-banner" role="alert">{importError}</p>}
   {result&&report&&<div className="replay-result">
    <div className="replay-heading"><div><strong>{report.source==='example'?'合成示例':'导入或采集记录'} · {title[result.state]}</strong><small>{result.reason}</small></div>
     <button className="button" onClick={()=>download(report.asset+'-模拟对账.json',{input:report,result})}>导出对账</button></div>
    <div className="replay-checks">
     <div><small>冻结信号</small><strong>{result.signalAt?time(result.signalAt):'—'}</strong></div>
     <div><small>压力情景净收益</small><strong>{result.estimatedStress===undefined?'—':number(result.estimatedStress)+' U'}</strong></div>
     <div><small>模拟成交 / 待核结算</small><strong>{result.fills.length} 笔 / {result.pending.length} 项</strong></div>
    </div>
    {result.reconciliation&&<div className="replay-checks replay-pnl">
     {([
      ['价格损益',result.reconciliation.price],['四笔手续费',-result.reconciliation.fees],
      ['结算资金费',result.reconciliation.funding],['累计净收益',result.reconciliation.net],
      ['期末权益',result.reconciliation.equity],['对账差额',result.reconciliation.difference],
     ] as const).map(([name,value])=><div key={name}><small>{name}</small><strong>{number(value)} U</strong></div>)}
    </div>}
    {!!result.pending.length&&<details><summary>待核证据 · {result.pending.length} 项</summary>
     <ul>{result.pending.map((item,i)=><li key={i}>{item}</li>)}</ul></details>}
    {!!result.fills.length&&<details open><summary>模拟成交与账务分录</summary>
     <div className="table-scroll"><table className="market-table"><thead><tr><th>平台 / 方向</th><th>原币成交价</th><th>等量份数</th><th>单笔费率</th><th>报价源时间</th><th>模拟成交时间</th></tr></thead>
      <tbody>{result.fills.map(fill=><tr key={fill.marketId+fill.stage}><td>{fill.venue} · {fill.stage==='open'?'开':'平'}{fill.side==='buy'?'买':'卖'}</td><td>{number(fill.price)} {fill.quote}</td><td>{number(fill.shares)}</td><td>{number(fill.feeRate*100)}%{fill.feeEstimated?' · 估计':''}</td><td>{time(fill.sourceTime)}</td><td>{time(fill.at)}</td></tr>)}</tbody></table></div>
     <div className="table-scroll"><table className="market-table"><thead><tr><th>分录</th><th>合约</th><th>时间</th><th>原币</th><th>USDT 等值</th></tr></thead>
      <tbody>{result.postings.map(p=><tr key={p.key}><td>{p.kind==='fee'?'手续费':p.kind==='price'?'平仓价损益':'结算资金费'}</td><td>{p.marketId}</td><td>{time(p.at)}</td><td>{number(p.native)} {p.quote}</td><td>{number(p.amount)}</td></tr>)}</tbody></table></div>
    </details>}
   </div>}
  </div>
 </section>;
}
