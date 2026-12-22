import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHyperliquidReader,HYPERLIQUID_LIMITS,hyperliquidWeight} from '../scripts/hyperliquid-requests.mjs';

test('Hyperliquid budgets leave headroom and include response-weighted endpoints',()=>{
 assert.equal(Object.values(HYPERLIQUID_LIMITS.budgets).reduce((a,b)=>a+b),1000);
 assert.ok(HYPERLIQUID_LIMITS.ipWeight>1000);
 assert.equal(hyperliquidWeight({type:'l2Book'}),2);
 assert.equal(hyperliquidWeight({type:'fundingHistory'},501),46);
 assert.equal(hyperliquidWeight({type:'candleSnapshot'},181),24);
});

test('Hyperliquid budget survives restart and cannot borrow from another task',async()=>{
 const directory=mkdtempSync(path.join(os.tmpdir(),'hl-budget-'));
 let now=1_000_000,calls=0;
 const options={directory,clock:()=>now,fetcher:async()=>{calls++;return Response.json({});}};
 try{
  const body={type:'metaAndAssetCtxs'};
  const first=createHyperliquidReader('books',options);
  for(let i=0;i<7;i++)await first.read(body);
  const restarted=createHyperliquidReader('books',options);
  await assert.rejects(restarted.read(body),/本地权重预算/);
  assert.equal(calls,7);
  await createHyperliquidReader('crypto',options).read(body);
  now+=60_000;
  await restarted.read(body);
  assert.equal(calls,9);
 }finally{rmSync(directory,{recursive:true,force:true});}
});

test('Hyperliquid copies upstream cooldown across roles and honors Retry-After',async()=>{
 const directory=mkdtempSync(path.join(os.tmpdir(),'hl-retry-'));
 let now=1_000_000,calls=0;
 const options={directory,clock:()=>now,fetcher:async()=>++calls===1?
  new Response(null,{status:429,headers:{'Retry-After':'120'}}):Response.json({})};
 try{
  const books=createHyperliquidReader('books',options);
  const crypto=createHyperliquidReader('crypto',options);
  await assert.rejects(books.read({type:'l2Book'}),/429/);
  await assert.rejects(crypto.read({type:'l2Book'}),/冷却/);
  now+=120_000;
  await crypto.read({type:'l2Book'});
  assert.equal(calls,2);
 }finally{rmSync(directory,{recursive:true,force:true});}
});

test('book REST fallback leaves weight for the next metadata request',async()=>{
 let calls=0;
 const {read}=createHyperliquidReader('books',{directory:null,fetcher:async()=>{calls++;return Response.json({});}});
 await read({type:'metaAndAssetCtxs'});
 for(let i=0;i<50;i++)await read({type:'l2Book'});
 await assert.rejects(read({type:'l2Book'}),/本地权重预算/);
 await read({type:'metaAndAssetCtxs'});
 assert.equal(calls,52);
});
