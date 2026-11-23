const providers=['bitget','lighter','gate','xyz'];
// DO values have a 128 KiB limit. 30k UTF-16 code units fit even when the
// serializer escapes a split surrogate; the complete JSON is rejoined first.
export function venueStorageWrites(data:Record<string,any>){
 const writes:Record<string,unknown>={},parts:Record<string,number>={};
 for(const name of providers){const text=JSON.stringify(data[name]??null);parts[name]=Math.ceil(text.length/30000);for(let i=0;i<parts[name];i++)writes[`venues-${name}-${i}`]=text.slice(i*30000,(i+1)*30000);}
 writes['venues-meta']={collectedAt:data.collectedAt,parts,collectionStats:data.collectionStats??null,indexUniverse:data.indexUniverse??null};return writes;
}
export async function readVenueStorage(meta:any,read:(key:string)=>Promise<any>){
 if(meta.encoding)return {...await readPacked(meta,'venues-packed:',read),schemaVersion:2};
 const data:Record<string,unknown>={collectedAt:meta.collectedAt,schemaVersion:2,collectionStats:meta.collectionStats??null,indexUniverse:meta.indexUniverse??null};
 for(const name of providers){if(!meta.parts){data[name]=await read('venues-'+name);continue;}const count=meta.parts[name];if(!Number.isInteger(count)||count<1||count>40)throw Error('Invalid stored snapshot');const rows=await Promise.all(Array.from({length:count},(_,i)=>read(`venues-${name}-${i}`)));if(rows.some(r=>typeof r!=='string'))throw Error('Incomplete stored snapshot');data[name]=JSON.parse(rows.join(''));}
 return data;
}
import {packedWrites,readPacked} from './packed-storage.ts';
import {venueHealthInput} from './data-health.ts';
export const compactVenueWrites=(data:Record<string,any>)=>packedWrites('venues-meta','venues-packed:',data,{health:venueHealthInput(data),collectedAt:data.collectedAt,indexUniverse:data.indexUniverse??null});
