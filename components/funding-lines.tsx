'use client';
import {CartesianGrid,Line,LineChart,ReferenceArea,ReferenceLine,ResponsiveContainer,Tooltip,XAxis,YAxis} from 'recharts';
import type {comparisonSeries} from '../lib/funding-comparison';

type Point=ReturnType<typeof comparisonSeries>['data'][number] & {net?:number|null};
type Trace={key:Exclude<keyof Point,'at'>; label:string; color:string; dashed?:boolean};
export const stamp=(at:number)=>new Date(at).toISOString().slice(0,10);
export function display(v:number|null|undefined,cash=false,precision=2){
  return v==null || !Number.isFinite(v)?'—':(v>0?'+':'')+(cash?v:v*100).toFixed(precision)+(cash?' U':'%');
}

export default function FundingLines({data,traces,title,cash=false,large=false}:{
  data:Point[]; traces:Trace[]; title:string; cash?:boolean; large?:boolean;
}){
  const last=data.at(-1);
  const visible=traces.filter(t=>data.some(d=>d[t.key]!=null));
  const split=data.at(-7)?.at;
  return <>
    <div className="fc-keys">{traces.map(t=>
      <span key={t.key}><i style={{borderColor:t.color,borderTopStyle:t.dashed?'dashed':'solid'}}/>{t.label}
        <b>{display(last?.[t.key],cash,cash?2:3)}</b></span>)}
    </div>
    <div className={'fc-plot'+(large?' fc-large':'')} role="group" aria-label={title}>
      {!visible.length?<div className="fc-empty">暂无可核实的{title}</div>:
      <ResponsiveContainer width="100%" height="100%" minWidth={0} initialDimension={{width:320,height:190}}>
        <LineChart data={data} syncId="funding-days" margin={{top:14,right:21,bottom:0,left:0}}>
          <CartesianGrid stroke="#e2e9e2" vertical={false} strokeDasharray="3 4"/>
          <XAxis dataKey="at" tickFormatter={at=>stamp(at).slice(5).replace('-','/')} axisLine={false}
            tickLine={false} tickMargin={9} tick={{fontSize:11,fill:'#687c70'}} minTickGap={26} interval="preserveStartEnd"/>
          <YAxis tickFormatter={v=>cash?String(+Number(v).toPrecision(4)):Number((v*100).toPrecision(3))+'%'}
            width={58} axisLine={false} tickLine={false} tick={{fontSize:11,fill:'#687c70'}} tickCount={large?6:5} domain={['auto','auto']}/>
          {large && split && <ReferenceArea x1={split} x2={last?.at} fill="#85a875" fillOpacity={.10}/>}
          {large && split && <ReferenceLine x={split} stroke="#93b78b" strokeDasharray="4 4"/>}
          <ReferenceLine y={0} stroke="#acbcae"/>
          <Tooltip cursor={{stroke:'#92a798',strokeDasharray:'4 3'}} isAnimationActive={false}
            content={({active,label})=>{
              const d=data.find(row=>row.at===Number(label));
              if(!active||!d)return null;
              return <div className="fc-tip"><b>{stamp(d.at)} UTC {split && d.at>=split?' · 末 7 日':''}</b>
                {traces.map(t=><div key={t.key}><span style={{color:t.color}}>{t.label}</span>
                  <strong>{display(d[t.key],cash,cash?2:4)}</strong></div>)}</div>;
            }}/>
          {visible.map(t=><Line key={t.key} name={t.label} type="linear" dataKey={t.key} stroke={t.color}
            strokeWidth={t.dashed?1.9:2.3} strokeDasharray={t.dashed?'5 3':undefined}
            dot={({cx,cy,index})=>{
              const lone=data[index-1]?.[t.key]==null && data[index+1]?.[t.key]==null;
              return <circle key={index} cx={cx} cy={cy} r={cy!=null && (index===data.length-1||lone)?3.5:0}
                fill={t.color} stroke="#fff" strokeWidth={1.2}/>;
            }}
            activeDot={{r:4}} connectNulls={false} isAnimationActive={false}/>)}
        </LineChart>
      </ResponsiveContainer>}
    </div>
  </>;
}
