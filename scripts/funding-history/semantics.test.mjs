import test from 'node:test';import assert from 'node:assert/strict';
import {attestHistorySemantics,lighterHistoryVerified,HISTORY_NORMALIZATION_VERSION} from './semantics.mjs';
import {parseHistory,fetchHistory} from './adapters.mjs';
test('official frontend signed-percent semantics normalize hourly Lighter rates exactly once',async()=>{
 assert.equal(lighterHistoryVerified,true);const start=Date.UTC(2026,9,1),end=start+86400000;
 const raw={code:200,resolution:'1h',fundings:[{timestamp:start/1000,rate:'0.0020',value:'0.00427514',direction:'long'},{timestamp:start/1000+3600,rate:'0.0150',value:'0.03198090',direction:'short'}]};
 const events=parseHistory('Lighter','NVDA',raw);assert.equal(events[0].rate,.00002);assert.equal(events[1].rate,-.00015);
 const series=await fetchHistory({asset:'NVDA',venue:'Lighter',symbol:'NVDA',marketId:110,start,end},{clock:()=>end+1000,request:async()=>raw});assert.equal(series.unitVerified,true);assert.equal(series.normalizationVersion,HISTORY_NORMALIZATION_VERSION);
 const attested=attestHistorySemantics({...series,unitVerified:false});assert.equal(attested.unitVerified,true);assert.equal(attested.events[1].at,start+3600000);assert.equal(series.unitVerified,true);
});
test('legacy Lighter histories can only be promoted with intact native payer provenance',()=>{
 const base={version:1,venue:'Lighter',unitVerified:false,updatedAt:123,events:[{at:123,rate:-.0001,payer:'short',nativeValue:.01}]};
 const promoted=attestHistorySemantics(base);assert.equal(promoted.unitVerified,true);assert.equal(promoted.updatedAt,123);assert.equal(base.unitVerified,false);
 assert.equal(attestHistorySemantics({...base,events:[{rate:.0001,payer:'short',nativeValue:.01}]}).unitVerified,false);
 assert.equal(attestHistorySemantics({...base,events:[{rate:-.0001}]}).unitVerified,false);
});
