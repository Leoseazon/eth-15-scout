import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
const ctx=vm.createContext({});vm.runInContext(read('health-model.js'),ctx);
const {timing,book}=ctx.V4HealthModel;
const T=1796531766714,ticker='KXETH15M-26DEC052245-45';
const fixture=()=>({receivedAt:T-1000,statusReadStartedAt:T-8000,statusReadCompletedAt:T-7800,
 status:{monitoring:true,lastTick:T-8254,lastMarket:ticker,streamCaptureEnabled:true,
 streamConnection:{connected:true,targetTicker:ticker,needResync:false,quote:{ticker,valid:true,fresh:true,receivedAt:T-8001,receiveAgeMs:1}}}});
test('actual diagnostic pattern: aged browser book with healthy server snapshot',()=>{
 const d=fixture();assert.equal(book(d.status,T).code,'BOOK_AGED_DURING_VIEWER_POLL');
 assert.equal(book(d.status,T).engineSnapshotFresh,true);assert.equal(timing(d,T).heartbeat,'READY');
});
test('genuine server failures remain distinct',()=>{
 const d=fixture();d.status.streamConnection.needResync=true;
 assert.equal(book(d.status,T).code,'SEQUENCE_RESYNC_REQUIRED');d.status.streamConnection.needResync=false;
 d.status.streamConnection.connected=false;assert.equal(book(d.status,T).code,'WS_DISCONNECTED');
 d.status.streamConnection.connected=true;d.status.streamConnection.quote.fresh=false;
 assert.equal(book(d.status,T).code,'BOOK_STALE_AT_ENGINE');
 d.status.streamConnection.quote.fresh=true;d.status.streamConnection.quote.ticker='OTHER';
 assert.equal(book(d.status,T).code,'MARKET_SUBSCRIPTION_SWITCH');
});
test('browser stale display not falsely declared stalled; real server stale heartbeat is detected',()=>{
 const d=fixture();assert.equal(timing(d,T+65000).heartbeat,'READY');
 assert.equal(timing(d,T+65000).displayDelayed,true);
 d.status.lastTick=T-80000;assert.equal(timing(d,T).heartbeat,'STALE_AT_SERVER');
});
test('legacy viewer uses server socket capture age; missing bounds do not fabricate stall',()=>{
 const d=fixture();delete d.statusReadStartedAt;delete d.statusReadCompletedAt;
 assert.equal(timing(d,T).source,'SOCKET_STATUS_OBSERVATION');
 delete d.status.streamConnection.quote.receiveAgeMs;d.status.lastTick=T-100000;
 assert.equal(timing(d,T).heartbeat,'UNVERIFIED');
});
test('source order, no extra polling in health code, and bounded authenticated refresh',()=>{
 const html=read('index.html'),app=read('app.js'),health=read('health-ui.js'),diag=read('feed-diagnostics-ui.js');
 assert.ok(html.indexOf('health-model.js')<html.indexOf('health-ui.js'));
 assert.ok(!/\bfetch\(/.test(health));assert.ok(!/\bfetch\(/.test(diag));
 assert.ok(app.includes('setTimeout(()=>controller.abort(),25000)'));
 assert.ok(app.includes('risk.softLoss'));assert.ok(diag.includes('refreshObservations:refreshSamples'));
 assert.ok(health.includes('sampleAt'));
});
