import {initialSuite,advanceSuite,type PaperSuite,type SuiteFrame} from '../../lib/paper-suite.ts';
import type {Market,Snapshot} from '../../lib/market-types.ts';
export const fundingStart=Date.parse('2026-10-31T02:00:00Z');
export function fundingFrame(now:number):SuiteFrame{
 const market=(venue:'Binance'|'Bitget'):Market=>({id:venue+':CXMT',asset:'CXMT',venue,symbol:'CXMTUSDT',quote:'USDT',status:'trading',mapping:'verified',
 bids:[{price:100,shares:10000}],asks:[{price:100.02,shares:10000}],sourceTime:now,receivedAt:now,quantityStep:.001,priceTick:.01,minShares:.001,minNotional:1,maxShares:1000,
 fee:.0005,makerFee:.0002,funding:venue==='Binance'?.00001:.0002,fundingHours:1,fundingKind:'predicted',fundingNext:now+1800000,fundingObservedAt:now,mark:100,index:100,evidence:'fixture',activity:{notional:1e9,quote:'USDT',observedAt:now,window:'rolling24h',source:'fixture'}});
 return {now,errors:[],prints:[],funding:{at:now,assets:[{id:'CXMT',name:'fixture',code:'',gate:'',sector:'',region:'CN'}],aquotes:{},markets:[market('Binance'),market('Bitget')],health:[],fx:null,mode:'live',pollingSeconds:60} as Snapshot,
 fundingHistoryEvidence:[{asset:'CXMT',long:'Binance',short:'Bitget',asOf:fundingStart-3600000,days7:.02,days30:.05}]};
}
export function pendingFunding(){let s=initialSuite(fundingStart);for(let i=0;i<3;i++)s=advanceSuite(s,fundingFrame(fundingStart+i*60000));return s;}
export function throughFunding(s:PaperSuite,now:number,purpose:'OPEN'|'CLOSE'='OPEN',shares=10000){
 const f=fundingFrame(now),run=s.fundingAutomation!.runs.at(-1)!;
 for(const o of run.orders.filter(o=>o.status==='WORKING'&&o.purpose===purpose)){
  const m=f.funding!.markets.find(m=>m.id===o.marketId)!;
  m.bids=[{price:o.price+(o.side==='LONG'?-.02:.01),shares}];m.asks=[{price:o.price+(o.side==='LONG'?-.01:.02),shares}];
 }
 return advanceSuite(s,f);
}
export function heldFunding(){let s=pendingFunding();s=throughFunding(s,fundingStart+125000);return throughFunding(s,fundingStart+130000);}
