import type {Market,Snapshot} from './market-types';
import {REPLAY_VERSION,type ReplayInput} from './spread-replay';

export function spreadReplayExample():ReplayInput{
 const at=Date.parse('2026-11-02T10:00:00Z'),hour=3_600_000;
 const entry=at+60_000,exit=entry+8*hour+1000,fundingAt=at+4*hour;
 const fx=(time:number)=>({bid:1,ask:1.0001,sourceTime:time-300,receivedAt:time-100,source:'合成示例'});
 const asset={id:'DEMO',name:'合成双所合约',code:'DEMO',gate:'',sector:'示例'};
 function frame(time:number,exitFrame=false):Snapshot{
  const venue=(binance:boolean):Market=>{
   const name=binance?'Binance':'trade.xyz',symbol=binance?'DEMOUSDT':'xyz:DEMO';
   const middle=exitFrame?(binance?99.90:100.10):100;
   return {id:name+':'+symbol,venue:name,asset:asset.id,symbol,quote:binance?'USDT':'USDC',
    bids:[{price:middle-.01,shares:100}],asks:[{price:middle+.01,shares:100}],
    sourceTime:time-(binance?300:450),receivedAt:time-100,status:'trading',mapping:'verified',
    fee:binance ? .0005 : .0004,funding:binance ? .001 : .02,fundingHours:8,fundingObservedAt:time-500,
    fundingKind:'predicted',fundingBase:'mark',fundingNext:exitFrame?fundingAt+8*hour:fundingAt,
    mark:100,index:100,evidence:'合成教学数据',quantityStep:.01,minShares:.01,minNotional:5,maxShares:1000};
  };
  return {at:time,assets:[asset],markets:[venue(true),venue(false)],aquotes:{},health:[],fx:fx(time),mode:'live',pollingSeconds:60};
 }
 return {version:REPLAY_VERSION,source:'example',asset:asset.id,asOf:exit,frames:[frame(at),frame(entry),frame(exit,true)],settlements:[
  {marketId:'Binance:DEMOUSDT',time:fundingAt,observedAt:fundingAt+10_000,kind:'regular',rate:.001,basis:100},
  {marketId:'trade.xyz:xyz:DEMO',time:fundingAt,observedAt:fundingAt+10_000,kind:'regular',rate:.015,basis:100,fx:fx(fundingAt)},
 ]};
}
