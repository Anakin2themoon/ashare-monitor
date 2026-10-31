import {initialSuite,type PaperSuite} from './paper-suite.ts';
import {suiteWrites} from './paper-suite-storage.ts';
export function validPaperControl(b:any){
 if(!b||b.mode!=='paper')return false;
 if(['pause','resume'].includes(b.action))return Object.keys(b).every(k=>['mode','action'].includes(k));
 return b.action==='reset'&&/^[A-Za-z0-9_-]{8,80}$/.test(b.requestId??'')&&Number.isSafeInteger(b.expectedStartedAt)&&b.expectedStartedAt>0&&Object.keys(b).every(k=>['mode','action','requestId','expectedStartedAt'].includes(k));
}
export function preparePaperReset(old:PaperSuite,now:number,requestId:string){
 if(old.mode!=='paper'||!Number.isSafeInteger(now)||now<=old.startedAt||!/^[A-Za-z0-9_-]{8,80}$/.test(requestId))throw Error('Invalid paper reset');
 const archiveKey='suite-archive:'+requestId,text=JSON.stringify(old),parts=Math.ceil(text.length/24000),state=initialSuite(now);
 const receipt={archiveKey,requestId,at:now,previousStartedAt:old.startedAt,previousSequence:old.sequence,archiveParts:parts,archivedOpen:Object.values(old.books).reduce((n,b)=>n+b.positions.filter(p=>p.status==='OPEN').length,0)};
 state.strategyPolicyVersion=old.strategyPolicyVersion??9;state.capacityPolicyVersion=old.capacityPolicyVersion??1;state.historyFundingCandidates=structuredClone(old.historyFundingCandidates??[]);
 state.resetArchive=receipt;state.sequence=old.sequence+1;state.events=[{id:state.sequence,at:now,book:'FUNDING',type:'PAPER_RESET',message:'用户请求重置；旧模拟账本及敞口归档，不虚构平仓成交；归档 '+archiveKey}];
 const writes:Record<string,unknown>={...suiteWrites(state),[archiveKey+':meta']:receipt,['suite-reset-receipt:'+requestId]:receipt,['suite-event:'+String(state.sequence).padStart(12,'0')]:state.events[0]};
 for(let i=0;i<parts;i++)writes[archiveKey+':'+i]=text.slice(i*24000,(i+1)*24000);
 return {state,receipt,writes};
}
