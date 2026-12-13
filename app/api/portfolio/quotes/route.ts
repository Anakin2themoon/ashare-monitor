import {portfolioQuotes} from "../../../../lib/portfolio-quotes.mjs";
export async function GET(request:Request) {
 try {
  const quotes=await portfolioQuotes(new URL(request.url).searchParams.get('symbols')??'');
  return Response.json(quotes,{headers:{'Cache-Control':'no-store'}});
 } catch(error) {
  return Response.json({error:error instanceof Error?error.message:'行情不可用'},{status:error instanceof RangeError?400:502});
 }
}
