export async function GET(){
 try{const r=await fetch('https://ashare.date/api/data/status',{signal:AbortSignal.timeout(15000)});return new Response(r.body,{status:r.status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});}catch{return Response.json({error:'采集状态不可用'},{status:503});}
}
