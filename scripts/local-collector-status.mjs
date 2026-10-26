// Keep local diagnostics in the same Node/system-proxy transport as the
// collectors. Miniflare outbound fetch does not inherit that Windows proxy.
export function localCollectorStatus(fetcher=fetch){
 return async(req,res)=>{
  res.setHeader('Cache-Control','no-store');res.setHeader('Content-Type','application/json');
  if(req.method!=='GET'||!['','/'].includes(req.url??'')){res.statusCode=400;res.end(JSON.stringify({error:'invalid status request'}));return;}
  try{const r=await fetcher('https://ashare.date/api/data/status',{signal:AbortSignal.timeout(6000)});res.statusCode=r.status;res.end(await r.text());}
  catch{res.statusCode=502;res.end(JSON.stringify({error:'采集状态网络请求失败，请检查本机网络/代理'}));}
 };
}
