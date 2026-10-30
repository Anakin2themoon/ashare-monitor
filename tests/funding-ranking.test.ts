import test from 'node:test';import assert from 'node:assert/strict';
import {sortFundingRows,topAnnualExamples} from '../lib/funding-ranking.ts';
test('ascending/descending ranking keeps missing and nonfinite values last without mutating input',()=>{
 const rows=[{id:'missing',n:null},{id:'high',n:3},{id:'zero',n:0},{id:'bad',n:NaN},{id:'negative',n:-2},{id:'tie',n:3}];
 assert.deepEqual(sortFundingRows(rows,r=>r.n,'desc').map(r=>r.id),['high','tie','zero','negative','missing','bad']);
 assert.deepEqual(sortFundingRows(rows,r=>r.n,'asc').map(r=>r.id),['negative','zero','high','tie','missing','bad']);assert.equal(rows[0].id,'missing');
});
test('verifiable rows retain priority; automatic high-APR examples reject invalid and negative scenarios and diversify securities',()=>{
 const rows=[{asset:'NVDA',netApr:4,reasons:['过期']},{asset:'NVDA',netApr:.2,reasons:[]},{asset:'NVDA',netApr:.3,reasons:[]},{asset:'TSLA',netApr:.1,reasons:[]},{asset:'AMD',netApr:-.1,reasons:[]},{asset:'SNDK',netApr:Infinity,reasons:[]}];
 assert.deepEqual(topAnnualExamples(rows).map(p=>[p.asset,p.netApr]),[['NVDA',.3],['TSLA',.1]]);
 const sorted=sortFundingRows(rows,p=>p.netApr,'desc',p=>!p.reasons.length);assert.equal(sorted.at(-1)?.reasons[0],'过期');
 assert.deepEqual(topAnnualExamples(rows.filter(p=>p.reasons.length)),[]);
});
