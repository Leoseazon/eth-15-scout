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
