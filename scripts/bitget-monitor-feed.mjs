import {US_MARKETS,bitgetBase} from './us-universe.mjs';
import {createMetadataReader} from './metadata-reader.mjs';
import {waitForSourceTime} from './source-time.mjs';

const host='https://api.bitget.com';
const identities=new Map(Object.entries(US_MARKETS)
 .filter(([,venues])=>venues.Bitget&&venues['trade.xyz'])
 .map(([id,venues])=>[venues.Bitget,bitgetBase(id)]));
identities.set('CXMTUSDT','CXMT');
identities.set('UNITREEUSDT','UNITREE');
const fields={
 specs:['symbol','baseCoin','quoteCoin','symbolType','symbolStatus','isRwa','makerFeeRate','takerFeeRate','minTradeNum','priceEndStep','pricePlace','sizeMultiplier','minTradeUSDT','maxMarketOrderQty','maxOrderQty'],
 tickers:['symbol','bidPr','bidSz','askPr','askSz','ts','markPrice','indexPrice','quoteVolume','usdtVolume','holdingAmount'],
 funding:['symbol','fundingRate','fundingRateInterval','nextUpdate'],
};
const select=(row,keys)=>Object.fromEntries(keys.filter(k=>row[k]!==undefined).map(k=>[k,row[k]]));
const clock=()=>Date.now();

export function createBitgetMonitor(){
 const reader=createMetadataReader();
 let specs=[],specAt=0;
 let snapshot={specs:[],tickers:[],funding:[],spotFx:null,observedAt:0,fundingAt:0};
 async function market(endpoint){
  const data=await reader.read('bitget-'+endpoint,host+'/api/v2/mix/market/'+endpoint+'?productType=USDT-FUTURES');
  if(data.code!=='00000'||!Array.isArray(data.data))throw Error('Bitget '+endpoint+' 返回格式异常');
  return data;
 }
 async function sample(){
  const [catalog,quotes,rates,spot]=await Promise.allSettled([
   clock()-specAt>=120_000?market('contracts'):Promise.resolve(null),
   market('tickers'),market('current-fund-rate'),
   reader.read('bitget-spot',host+'/api/v2/spot/market/tickers?symbol=USDCUSDT')
  ]);
  if(catalog.status==='fulfilled'&&catalog.value){
   specs=catalog.value.data.filter(c=>c.baseCoin===identities.get(c.symbol)&&c.quoteCoin==='USDT'&&
    c.symbolType==='perpetual'&&c.isRwa==='YES').map(c=>select(c,fields.specs));
   specAt=clock();
  }
  if(!specs.length||clock()-specAt>180_000||quotes.status==='rejected')return snapshot;
  const allowed=new Set(specs.map(c=>c.symbol));
  const tickers=quotes.value.data.filter(q=>allowed.has(q.symbol)).map(q=>select(q,fields.tickers));
  if(!tickers.length)return snapshot;
  const {funding,fundingAt}=rates.status==='fulfilled'?
   {funding:rates.value.data.filter(q=>allowed.has(q.symbol)).map(q=>select(q,fields.funding)),fundingAt:Number(rates.value.requestTime)}:
   {funding:snapshot.funding.filter(q=>allowed.has(q.symbol)),fundingAt:snapshot.fundingAt};
  let spotFx=snapshot.spotFx;
  const fx=spot.status==='fulfilled'&&spot.value.code==='00000'?spot.value.data?.find(q=>q.symbol==='USDCUSDT'):null;
  if(fx){
   const bid=Number(fx.bidPr),ask=Number(fx.askPr),sourceTime=Number(fx.ts);
   if(bid>0&&ask>=bid&&sourceTime>0&&clock()-sourceTime<90_000&&sourceTime>(spotFx?.sourceTime??0)){
    try{
     await waitForSourceTime([sourceTime]);
     spotFx={bid,ask,sourceTime,receivedAt:clock(),source:'Bitget USDC/USDT'};
    }catch{}
   }
  }
  snapshot={specs,tickers,funding,spotFx,fundingAt,observedAt:clock()};
  return snapshot;
 }
 return {sample,diagnostics:()=>reader.state};
}
