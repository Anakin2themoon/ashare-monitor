import test from 'node:test';
import assert from 'node:assert/strict';
import {createDepthStream,researchQueue,streamBook} from '../scripts/binance-depth-stream.mjs';

const now=1_800_000_000_000;
const push=(s,E=now)=>({data:JSON.stringify({stream:s.toLowerCase()+'@depth20@500ms',data:{e:'depthUpdate',s,E,T:E,b:[['10','1'],['9','2']],a:[['11','1']]}})});
function fake(){
 const opened=[];
 return {opened,open:url=>{const socket={url,closed:0,close(){this.closed++;}};opened.push(socket);return socket;}};
}

test('one connection collects a book per contract, then closes',async()=>{
 const net=fake(),stream=createDepthStream({open:net.open,clock:()=>now});
 const result=stream.capture(['NVDAUSDT','TSLAUSDT']);
 const [socket]=net.opened;
 assert.equal(socket.url,'wss://fstream.binance.com/public/stream?streams=nvdausdt@depth20@500ms/tslausdt@depth20@500ms');
 socket.onmessage(push('NVDAUSDT',now-500));
 socket.onmessage(push('NVDAUSDT'));
 socket.onmessage({data:'not json'});
 socket.onmessage(push('AAPLUSDT'));
 assert.equal(socket.closed,0);
 socket.onmessage(push('TSLAUSDT'));
 const books=await result;
 assert.deepEqual(Object.keys(books),['NVDAUSDT','TSLAUSDT']);
 assert.equal(books.NVDAUSDT.E,now);
 assert.deepEqual(books.NVDAUSDT.bids,[['10','1'],['9','2']]);
 assert.equal(socket.closed,1);
});

test('silence, errors and refused connections resolve empty and back off',async()=>{
 let time=now;
 const net=fake(),stream=createDepthStream({open:net.open,clock:()=>time,timeoutMs:5});
 assert.deepEqual(await stream.capture(['NVDAUSDT']),{});
 assert.equal(net.opened[0].closed,1);
 assert.deepEqual(await stream.capture(['NVDAUSDT']),{});
 assert.equal(net.opened.length,1);
 time+=15_000;
 const failed=stream.capture(['NVDAUSDT']);
 net.opened[1].onerror();
 assert.deepEqual(await failed,{});
 assert.equal(stream.state().failures,2);
 const refused=createDepthStream({open:()=>{throw Error('refused');},clock:()=>now});
 assert.deepEqual(await refused.capture(['NVDAUSDT']),{});
 assert.deepEqual(await createDepthStream({open:net.open}).capture([]),{});
});

test('a partial round keeps what arrived and does not count as a failure',async()=>{
 const net=fake(),stream=createDepthStream({open:net.open,clock:()=>now,timeoutMs:5});
 const result=stream.capture(['NVDAUSDT','TSLAUSDT']);
 net.opened[0].onmessage(push('NVDAUSDT'));
 assert.deepEqual(Object.keys(await result),['NVDAUSDT']);
 assert.equal(stream.state().failures,0);
});

test('stale, future, one-sided or unrequested books are ignored',()=>{
 const wanted=new Set(['NVDAUSDT']),data=E=>JSON.parse(push('NVDAUSDT',E).data);
 assert.ok(streamBook(data(now),wanted,now));
 for(const bad of [data(now-10_001),data(now+1001),data(0),{},null,{data:{...data(now).data,a:[]}},JSON.parse(push('TSLAUSDT').data)])
  assert.equal(streamBook(bad,wanted,now),null);
});

test('REST work skips fresh books, still refreshes open interest and serves the oldest first',()=>{
 const limits={depthMs:60_000,openInterestMs:115_000};
 const depths={A:{E:now-1000},B:{E:now-200_000},C:{E:now-90_000},D:{E:now-1000}};
 const interest={A:{time:now-120_000},B:{time:now-1000},C:{time:now-1000},D:{time:now-1000}};
 const queue=researchQueue(['A','B','C','D','E'],depths,interest,now,limits);
 assert.deepEqual(queue.map(r=>[r.symbol,r.depth,r.openInterest]),[['E',true,true],['B',true,false],['A',false,true],['C',true,false]]);
});
