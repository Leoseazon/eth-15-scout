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

function healthHarness(){
 let now=T;const nodes=new Map(),events=new Map(),timers=[];
 const node=()=>({dataset:{},children:[],textContent:'',hidden:false,open:false,
  replaceChildren(){this.children=[]},append(...xs){this.children.push(...xs)}});
 const document={hidden:false,getElementById(id){if(!nodes.has(id))nodes.set(id,node());return nodes.get(id)},
  createElement:node,addEventListener(name,fn){events.set(name,fn)}};
 const fake=vm.createContext({document,Date:class extends Date{static now(){return now}},
  setInterval:fn=>{timers.push(fn)}});
 vm.runInContext(read('health-model.js'),fake);vm.runInContext(read('health-ui.js'),fake);
 const bar=()=>document.getElementById('v4-health').dataset.level;
 const codes=()=>document.getElementById('v4-health-list').children.map(n=>n.children[0].textContent);
 const emit=(d,at)=>{now=at;events.get('v4:dashboard-health')({detail:{...d,paperOnly:true,readOnly:true,
  status:{...d.status,armed:true,paperMode:'enabled'}}});return bar()};
 return {emit,bar,codes,redraw:at=>{now=at;timers.forEach(fn=>fn())},event:name=>events.get(name)()};
}
const shiftFixture=offset=>{
 const d=fixture();for(const key of ['receivedAt','statusReadStartedAt','statusReadCompletedAt'])d[key]+=offset;
 d.status.lastTick+=offset;d.status.streamConnection.quote.receivedAt+=offset;return d;
};
test('actual warning strip: repeated server-fresh but browser-aged books never become red',()=>{
 const h=healthHarness();
 for(let i=0;i<6;i++){assert.equal(h.emit(shiftFixture(i*15000),T+i*15000),'warning');
  assert.ok(h.codes().includes('BOOK DISPLAY AGED'));assert.ok(!h.codes().includes('KALSHI BOOK'));}
 h.redraw(T+150000);assert.equal(h.bar(),'warning');assert.ok(h.codes().includes('DISPLAY DELAYED'));
 assert.ok(!h.codes().includes('ENGINE STALLED'));
});
test('actual warning strip: real disconnect needs consecutive evidence; recovery clears',()=>{
 const h=healthHarness(),bad=offset=>{const d=shiftFixture(offset);d.status.streamConnection.connected=false;return d};
 assert.equal(h.emit(bad(0),T),'warning');h.redraw(T+31000);assert.equal(h.bar(),'warning');
 assert.equal(h.emit(bad(15000),T+15000),'warning');
 assert.equal(h.emit(bad(30000),T+30000),'error');assert.ok(h.codes().includes('KALSHI BOOK'));
 assert.equal(h.emit(shiftFixture(45000),T+45000),'warning');assert.ok(!h.codes().includes('KALSHI BOOK'));
 assert.equal(h.emit(bad(60000),T+60000),'warning');
 assert.equal(h.emit(bad(120000),T+120000),'warning');
});
test('actual warning strip: stale at server and sequence loss remain red',()=>{
 const h=healthHarness();const stale=fixture();stale.status.lastTick=T-80000;
 assert.equal(h.emit(stale,T),'error');assert.ok(h.codes().includes('ENGINE STALLED'));
 const d=shiftFixture(15000);d.status.streamConnection.needResync=true;
 assert.equal(h.emit(d,T+15000),'error');assert.ok(h.codes().includes('BOOK SEQUENCE'));
 assert.equal(h.emit(shiftFixture(30000),T+30000),'warning');
 h.event('v4:dashboard-error');assert.equal(h.bar(),'error');assert.ok(h.codes().includes('DASHBOARD LINK'));
});
test('actual app refresh: capability negotiation, three deferred polls, full refresh, timeout cleanup',async()=>{
 const s=read('app.js'),fn=s.slice(s.indexOf('async function load(){'),s.indexOf('function markTrend'));
 let now=T,requests=[],callbacks=[],timed=false,events=[];
 const ctx=vm.createContext({Date:class extends Date{static now(){return now}},AbortController,
  token:'session',expiresAt:T+1000000,lastPayload:null,busy:false,lightViewer:false,archiveReadAt:0,
  refreshController:null,API:'https://example.invalid/dashboard',
  txt:()=>{},reset:()=>{},sanitizeErr:()=>'',synchronizeJournal:()=>{},synchronizeResearch:()=>{},
  window:{},connectionVisible:()=>{},render:()=>{},connectMessage:()=>{},ago:()=>'',CustomEvent:class{constructor(type){this.type=type}},
  document:{dispatchEvent:e=>events.push(e.type)},setTimeout:cb=>{callbacks.push(cb);return callbacks.length},clearTimeout:()=>{},
  fetch:async(url,opt)=>{requests.push(url);if(timed)return new Promise((_,reject)=>opt.signal.addEventListener('abort',()=>reject(Object.assign(new Error('abort'),{name:'AbortError'}))));
   const deferred=url.includes('?detail=live');
   return {ok:true,status:200,json:async()=>({paperOnly:true,readOnly:true,receivedAt:now,supportsLightRefresh:true,
    archiveRefreshMode:deferred?'DEFERRED':'FULL',quoteHistory:deferred?[]:[{at:now}],quoteHistoryAvailable:!deferred})};}});
 vm.runInContext(fn,ctx);
 await ctx.load();assert.equal(ctx.lastPayload.archiveObservedAt,T);
 for(let i=1;i<=3;i++){now=T+i*15000;await ctx.load();
  assert.equal(ctx.lastPayload.archiveObservedAt,T);assert.equal(ctx.lastPayload.quoteHistory[0].at,T);}
 now=T+60000;await ctx.load();assert.equal(ctx.lastPayload.archiveObservedAt,now);
 assert.deepEqual(requests.map(x=>x.includes('?detail=live')),[false,true,true,true,false]);
 timed=true;const pending=ctx.load();callbacks.at(-1)();await pending;
 assert.equal(ctx.busy,false);assert.equal(ctx.refreshController,null);assert.ok(events.includes('v4:dashboard-error'));
});
