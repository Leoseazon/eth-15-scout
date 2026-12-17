import test from 'node:test';
import assert from 'node:assert/strict';
import client from '../tools/main-private-admin-client.mjs';
const token='Bearer '+ 'x'.repeat(48);
test('private client forwards only explicit MAIN routes and required headers',async()=>{
 let calls=[];const env={MAIN_ADMIN:{fetch:async r=>{calls.push(r);return Response.json({ok:true})}}};
 const r=await client.fetch(new Request('http://127.0.0.1/v1/main-recovery/checkpoint',{headers:{Authorization:token,'X-Main-Recovery-At':'1796279000000','X-Unrelated':'no'}}),env);
 assert.equal(r.status,200);assert.equal(calls.length,1);assert.equal(calls[0].url,'https://main.internal/v1/main-recovery/checkpoint');
 assert.equal(calls[0].headers.get('Authorization'),token);assert.equal(calls[0].headers.get('X-Unrelated'),null);
 for(const [url,opts] of [['https://public.example/v1/status',{}],['http://localhost/v1/stop', {method:'POST'}],['http://localhost/v1/status?x=1',{}],['http://localhost/v1/status',{headers:{Origin:'https://evil.example'}}]]){
  assert.ok((await client.fetch(new Request(url,{...opts,headers:{Authorization:token,...opts.headers}}),env)).status>=400);
 }
 assert.equal(calls.length,1);
});

test('fence helper forwards only authorized read-only routes and range headers; no delete/restore route',async()=>{
 const calls=[];const env={MAIN_ADMIN:{fetch:async r=>{calls.push(r);return Response.json({ok:true})}}};
 const headers={Authorization:token,'X-Main-Confirm':'READ_ONLY_MAIN_RECOVERY','X-Main-Archive-Start':'1','X-Main-Archive-End':'500','X-Other':'secret'};
 for(const path of ['/v1/main-recovery/fenced-bookmark','/v1/main-recovery/archive-plan']){
  assert.equal((await client.fetch(new Request('http://localhost'+path,{headers}),env)).status,200);
  assert.equal((await client.fetch(new Request('http://localhost'+path,{headers,method:'POST'}),env)).status,404);
 }
 assert.equal(calls[1].headers.get('X-Main-Archive-Start'),'1');
 assert.equal(calls[1].headers.get('X-Main-Archive-End'),'500');
 assert.equal(calls[1].headers.get('X-Other'),null);
 for(const path of ['/v1/main-recovery/delete','/v1/main-recovery/restore'])
  assert.equal((await client.fetch(new Request('http://localhost'+path,{headers,method:'POST'}),env)).status,404);
 assert.equal(calls.length,2);
});
