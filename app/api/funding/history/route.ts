import {historyRoute} from '../../../../lib/funding-history-storage';
export async function GET(request:Request){
 if(!historyRoute(request.url))return Response.json({error:'无效历史查询'},{status:400});
 try{const r=await fetch('https://ashare.date/api/funding/history'+new URL(request.url).search,{signal:AbortSignal.timeout(15000)});return new Response(r.body,{status:r.status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});}catch{return Response.json({error:'历史数据暂不可用'},{status:503});}
}
