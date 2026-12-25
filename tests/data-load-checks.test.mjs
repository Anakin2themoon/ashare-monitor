import test from 'node:test';
import assert from 'node:assert/strict';
import {checks} from '../scripts/data-load-checks.mjs';
import {COLLECTOR_SOURCES} from '../scripts/active-venues.mjs';

const now=1_800_000_000_000;
const run=(path,data)=>checks.find(([p])=>p.endsWith(path))[1](data,now);
const book=(venue,age=1000)=>({venue,sourceTime:now-age,bids:[{price:1}],asks:[{price:1.01}]});
const status=()=>({collectors:COLLECTOR_SOURCES.map(source=>({source,online:true,lastUpload:now-50_000}))});

test('health passes with exactly the active collectors and names each one that fails',()=>{
 assert.deepEqual(run('status',status()),[]);
 const offline=status();
 offline.collectors[0]={...offline.collectors[0],online:false,error:'HTTP 451'};
 offline.collectors[1].lastUpload=now-91_000;
 offline.collectors.pop();
 assert.deepEqual(run('status',offline),['Binance 离线 · HTTP 451','Bitget 上传缺失或过期','长桥 不在健康表']);
 assert.equal(run('status',{}).length,COLLECTOR_SOURCES.length);
});
test('market checks need a fresh two-sided book per active venue',()=>{
 assert.deepEqual(run('dex',{markets:[book('trade.xyz')]}),[]);
 assert.match(run('dex',{markets:[book('trade.xyz',151_000)]})[0],/trade\.xyz/);
 assert.deepEqual(run('cex',{markets:[book('Binance'),{...book('Bitget'),asks:[]}]}),['Bitget 没有时效内的双边报价']);
});
