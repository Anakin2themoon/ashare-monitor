export function compareDeviation(a:number,b:number,order:string){
 if(order==='premium')return b-a;
 if(order==='discount')return a-b;
 return Math.abs(b)-Math.abs(a);
}

export type Confirmation={buy:number;sell:number;count:number};
export function confirmQuotes(previous:Confirmation|undefined,buy:number,sell:number):Confirmation{
 if(previous&&buy>=previous.buy&&sell>=previous.sell){
  if(buy===previous.buy||sell===previous.sell)return previous;
  return {buy,sell,count:previous.count+1};
 }
 return {buy,sell,count:1};
}
