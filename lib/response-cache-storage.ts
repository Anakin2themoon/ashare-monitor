export async function readResponseCache(storage:{get:(key:string)=>Promise<any>},key:string){
 const meta=await storage.get('response-meta:'+key);if(!meta)return undefined;
 if(!Number.isInteger(meta.parts)||meta.parts<1||meta.parts>40)return undefined;
 const parts=await Promise.all(Array.from({length:meta.parts},(_,i)=>storage.get('response:'+key+':'+i)));
 if(parts.some(v=>typeof v!=='string'))return undefined;
 return {at:meta.at,result:{...meta.result,body:parts.join('')}};
}
export async function writeResponseCache(storage:{put:(values:Record<string,unknown>)=>Promise<any>},key:string,value:any){
 const {body,...result}=value.result;if(typeof body!=='string'||body.length>1000000)return;
 const parts=Math.max(1,Math.ceil(body.length/30000)),writes:Record<string,unknown>={};
 for(let i=0;i<parts;i++)writes['response:'+key+':'+i]=body.slice(i*30000,(i+1)*30000);
 writes['response-meta:'+key]={at:value.at,result,parts};await storage.put(writes);
}
