import type {SuiteBook,SuitePosition} from './paper-suite';
export function positionPnl(p:SuitePosition){return p.status==='CLOSED'?p.gross-p.fees+p.funding:(p.execution?p.gross:0)+p.unrealized-p.fees+p.funding;}
export function bookPnl(b:SuiteBook){
 const open=b.positions.filter(p=>p.status==='OPEN'),capital=b.capitalTotal??10000;
 // Balance includes every archived close. Undo only open-position cash flows to isolate realized PnL.
 const realized=b.balance-capital+open.reduce((n,p)=>n+p.fees-p.funding-(p.execution?p.gross:0),0),floating=open.reduce((n,p)=>n+positionPnl(p),0);
 return {realized,floating,total:realized+floating,stale:open.filter(p=>p.stale).length};
}
