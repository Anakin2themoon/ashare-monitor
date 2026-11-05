import type {PaperSuite} from './paper-suite.ts';
import {packedWrites,readPacked} from './packed-storage.ts';
export const compactSuiteWrites=(s:PaperSuite)=>packedWrites('paper-suite-meta','paper-suite-packed:',s,{lastTick:s.lastTick});
// Keep each Durable Object value well below 128 KiB, including long-running settlement journals.
export function suiteWrites(s:PaperSuite):Record<string,unknown>{
 const text=JSON.stringify(s),parts=Math.ceil(text.length/24000),out:Record<string,unknown>={'paper-suite-meta':{parts,lastTick:s.lastTick}};
 for(let i=0;i<parts;i++)out['paper-suite:'+i]=text.slice(i*24000,(i+1)*24000);return out;
}
export async function readSuite(read:(key:string)=>Promise<any>):Promise<PaperSuite|null>{
 const meta=await read('paper-suite-meta');if(!meta)return null;if(!Number.isInteger(meta.parts)||meta.parts<1||meta.parts>1000)throw Error('Invalid paper suite storage');
 if(meta.encoding){const s=await readPacked(meta,'paper-suite-packed:',read);if(s.mode!=='paper'||s.version!==1)throw Error('Invalid paper suite mode');return s as PaperSuite;}
 const chunks=await Promise.all(Array.from({length:meta.parts},(_,i)=>read('paper-suite:'+i)));if(chunks.some(x=>typeof x!=='string'))throw Error('Incomplete paper suite ledger');
 const s=JSON.parse(chunks.join(''));if(s.mode!=='paper'||s.version!==1)throw Error('Invalid paper suite mode');return s;
}
