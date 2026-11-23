// The Durable Object owns this map. Only the four validated market partitions
// and the status document are eligible. Never share a consumed Response body.
export class SharedPublicReads {
 private entries=new Map<string,{body:string;until:number}>();
 private loading=new Map<string,Promise<string>>();
 constructor(private clock:()=>number=Date.now){}
 async json(key:string,load:()=>Promise<unknown>){
  const headers={'Cache-Control':'no-store','Content-Type':'application/json','X-Market-Shared':'durable-single-flight'};
  const cached=this.entries.get(key);
  if(cached&&cached.until>this.clock())return new Response(cached.body,{headers});
  let promise=this.loading.get(key);
  if(!promise){
   promise=Promise.resolve().then(load).then(value=>{
    const body=JSON.stringify(value);
    if(body.length<=4000000)this.entries.set(key,{body,until:this.clock()+3000});
    return body;
   }).finally(()=>this.loading.delete(key));
   this.loading.set(key,promise);
  }
  return new Response(await promise,{headers});
 }
}

type ReadCache={match:(key:string)=>Promise<Response|undefined>;put:(key:string,response:Response)=>Promise<unknown>};
export async function edgePublicRead(key:string,cache:ReadCache,waitUntil:(job:Promise<unknown>)=>void,load:()=>Promise<Response>){
 const cacheKey='https://ashare.date/__public-read-v1/'+encodeURIComponent(key);
 const deliver=(response:Response,mode:string)=>{
  const headers=new Headers(response.headers);
  headers.set('Cache-Control','no-store');headers.set('X-Market-Read',mode);
  return new Response(response.body,{status:response.status,headers});
 };
 let hit:Response|undefined;
 try{hit=await cache.match(cacheKey);}catch{/* Origin still serves the request. */}
 if(hit)return deliver(hit,'HIT');
 const response=await load();
 if(response.status!==200||!response.headers.get('Content-Type')?.includes('application/json'))return deliver(response,'BYPASS');
 const copy=response.clone(),headers=new Headers(copy.headers);
 headers.set('Cache-Control','public, max-age=5');
 waitUntil(cache.put(cacheKey,new Response(copy.body,{headers})).catch(()=>{}));
 return deliver(response,'MISS');
}
