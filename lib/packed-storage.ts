import {gzipSync,gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
// ASCII values remain below the 128 KiB KV limit, including serializer overhead.
export function packedWrites(metaKey:string,prefix:string,value:unknown,metadata:Record<string,unknown>={}){
 const body=gzipSync(Buffer.from(JSON.stringify(value))).toString('base64'),parts=Math.max(1,Math.ceil(body.length/90000));
 const writes:Record<string,unknown>={};for(let i=0;i<parts;i++)writes[prefix+i]=body.slice(i*90000,(i+1)*90000);
 writes[metaKey]={...metadata,encoding:'gzip-base64-v1',digest:createHash('sha256').update(body).digest('hex'),parts};return writes;
}
export async function readPacked(meta:any,prefix:string,read:(key:string)=>Promise<any>){
 if(meta.encoding!=='gzip-base64-v1'||!Number.isInteger(meta.parts)||meta.parts<1||meta.parts>1000||typeof meta.digest!=='string')throw Error('Invalid packed record');
 const chunks=await Promise.all(Array.from({length:meta.parts},(_,i)=>read(prefix+i)));
 if(chunks.some(c=>typeof c!=='string'))throw Error('Incomplete packed record');const body=chunks.join('');
 if(createHash('sha256').update(body).digest('hex')!==meta.digest)throw Error('Packed record checksum mismatch');
 return JSON.parse(gunzipSync(Buffer.from(body,'base64'),{maxOutputLength:32000000}).toString('utf8'));
}
