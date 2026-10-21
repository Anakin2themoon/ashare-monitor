import { getSnapshot } from '../../../lib/market-feed';
import { getUsSnapshot } from '../../../lib/us-market-feed';
import { US_SEGMENTS, type UsSegment } from '../../../lib/snapshot-parts';
export async function GET(request:Request){
  const region=new URL(request.url).searchParams.get('region');
  const segment=new URL(request.url).searchParams.get('segment');
  if(region!==null&&region!=='CN'&&region!=='US')return Response.json({error:'不支持的市场'},{status:400});
  if(segment!==null&&(region!=='US'||!US_SEGMENTS.includes(segment as UsSegment)))return Response.json({error:'不支持的采集分组'},{status:400});
  if(region==='US'&&segment===null&&process.env.NODE_ENV==='production')return Response.json({error:'美股请并行请求 reference、cex、dex 三个segment并合并，避免Workers单次请求限额',segments:US_SEGMENTS},{status:400});
  try{return Response.json(await (region==='US'?getUsSnapshot(segment as UsSegment??'all'):getSnapshot()),{headers:{'Cache-Control':'no-store'}});}
  catch{return Response.json({error:'行情服务暂不可用，请稍后重试'},{status:503,headers:{'Cache-Control':'no-store'}});}
}
