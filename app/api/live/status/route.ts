import {LIVE_STATUS} from '../../../../lib/trading-modes';
export async function GET(){return Response.json(LIVE_STATUS,{headers:{'Cache-Control':'no-store'}});}
export async function POST(){return new Response('Live execution disabled',{status:403});}
