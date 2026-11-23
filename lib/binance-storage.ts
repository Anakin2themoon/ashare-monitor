export function binanceStorageWrites(data:any){
 const text=JSON.stringify(data),parts=Math.ceil(text.length/30000),out:Record<string,unknown>={'binance-meta':{parts,collectedAt:data.collectedAt}};
 for(let i=0;i<parts;i++)out['binance-part:'+i]=text.slice(i*30000,(i+1)*30000);return out;
}
export async function readBinanceStorage(read:(key:string)=>Promise<any>){
 const meta=await read('binance-meta');if(!meta)return read('binance');
 if(meta.encoding)return readPacked(meta,'binance-packed:',read);
 if(!Number.isInteger(meta.parts)||meta.parts<1||meta.parts>80)throw Error('Invalid Binance storage');
 const chunks=await Promise.all(Array.from({length:meta.parts},(_,i)=>read('binance-part:'+i)));
 if(chunks.some(s=>typeof s!=='string'))throw Error('Incomplete Binance storage');return JSON.parse(chunks.join(''));
}
import {packedWrites,readPacked} from './packed-storage.ts';
import {binanceHealthInput} from './data-health.ts';
export const compactBinanceWrites=(data:any)=>packedWrites('binance-meta','binance-packed:',data,{health:binanceHealthInput(data),collectedAt:data.collectedAt});
