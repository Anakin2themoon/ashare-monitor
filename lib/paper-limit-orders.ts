import type {Market} from './market-types.ts';
import type {SuiteLeg,BookId,SpreadMath} from './paper-suite.ts';
export type LimitOrder={id:string;book:BookId;asset:string;key:string;purpose:'OPEN'|'CLOSE';positionId?:string;createdAt:number;expiresAt:number;status:'WORKING'|'FILLED'|'CANCELLED';legs:SuiteLeg[];sourceTimes:number[];gap:number|null;apr:number|null;math?:SpreadMath;reason?:string;endedAt?:number};
export function passivePrice(m:Market,buy:boolean){return buy?m.bids[0]?.price:m.asks[0]?.price;}
export function limitThrough(m:Market,price:number,buy:boolean,qty:number,placedAt:number,sourceAt:number,now:number){
 if(m.mapping!=='verified'||m.status!=='trading'||!m.sourceTime||m.sourceTime<=sourceAt||m.sourceTime<=placedAt||m.sourceTime>now+5000||now-m.sourceTime>150000||!m.bids[0]||!m.asks[0]||m.bids[0].price>=m.asks[0].price)return false;
 // Full-fill conservative heuristic: a later opposite quote must strictly pass the resting limit.
 const levels=(buy?m.asks:m.bids).filter(x=>Number.isFinite(x.price)&&x.price>0&&Number.isFinite(x.shares)&&x.shares>0&&(buy?x.price<price:x.price>price));
 return levels.reduce((n,l)=>n+l.shares*.25,0)>=qty;
}
