import { getSnapshot } from '../../../lib/market-feed';
export async function GET(){
  try{return Response.json(await getSnapshot(),{headers:{'Cache-Control':'no-store'}});}
  catch{return Response.json({error:'行情服务暂不可用，请稍后重试'},{status:503,headers:{'Cache-Control':'no-store'}});}
}
