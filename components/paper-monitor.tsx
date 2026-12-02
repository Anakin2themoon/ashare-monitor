'use client';
import {useState} from 'react';
import FixedFundingReturns from './fixed-funding-returns';
import PaperHistoryReplay from './paper-history-replay';

export default function PaperMonitor(){
  const [view,setView]=useState('rates');
  return <>
    <div className="clean-tabs" role="tablist" aria-label="资金费研究视图">
      {[['rates','资金费率'],['replay','历史回放']].map(([key,label])=>
        <button role="tab" aria-selected={view===key} className="button" key={key} onClick={()=>setView(key)}>{label}</button>)}
    </div>
    {view==='rates'?<FixedFundingReturns/>:<PaperHistoryReplay/>}
  </>;
}
