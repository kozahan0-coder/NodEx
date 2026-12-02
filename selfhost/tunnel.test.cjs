'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),{EventEmitter}=require('node:events');
const {parseOrigin,startTunnel}=require('./tunnel.cjs');
test('only exact Quick Tunnel hosts accepted',()=>{assert.equal(parseOrigin('| https://test-room.trycloudflare.com |'),'https://test-room.trycloudflare.com');assert.equal(parseOrigin('https://other.invalid'),null);assert.equal(parseOrigin('https://test.trycloudflare.com.evil.invalid'),null);});
test('automatic tunnel lifecycle and HTTPS readiness identity',async()=>{
 const instance='a'.repeat(32);let killed=false;const child=new EventEmitter();child.stdout=new EventEmitter();child.stderr=new EventEmitter();child.kill=()=>{killed=true;child.emit('exit');};
 const t=await startTunnel({binary:'/fixture/cloudflared',port:4321,instance,spawnChild:(b,args,o)=>{assert.equal(o.shell,false);assert.ok(args.includes('http://127.0.0.1:4321'));queueMicrotask(()=>child.stderr.emit('data','https://fixture.trycloudflare.com'));return child;},fetcher:async(u,opts)=>{assert.equal(u,'https://fixture.trycloudflare.com/healthz');assert.equal(opts.redirect,'error');return new Response(JSON.stringify({selfHostInstance:instance}));}});
 assert.equal(t.origin,'https://fixture.trycloudflare.com');t.stop();assert.equal(killed,true);
});

test('sanitized diagnostics distinguish pre-origin exit and health mismatch without leaking secrets',async()=>{
 const {classify}=require('./tunnel.cjs');assert.equal(classify('ERR failed to dial to edge with quic: secret https://secret.trycloudflare.com'), 'quic-connectivity');
 const instance='a'.repeat(32),events=[],child=new EventEmitter();child.stdout=new EventEmitter();child.stderr=new EventEmitter();child.kill=()=>{};
 await assert.rejects(startTunnel({binary:'/fixture/cloudflared',port:4321,instance,onDiagnostic:e=>events.push(e),spawnChild:()=>{queueMicrotask(()=>{child.stderr.emit('data','ERR failed to request quick tunnel: 429 private-token');child.emit('exit',1,null);});return child;}}),e=>e.code==='CLOUDFLARED_EXIT'&&e.rateLimited===true);
 assert.ok(events.some(e=>e.event==='unexpected-exit'&&e.phase==='waiting-origin'&&e.exitCode===1&&e.categories.includes('rate-limited')));
 assert.ok(!JSON.stringify(events).includes('private-token'));
 const second=new EventEmitter();second.stdout=new EventEmitter();second.stderr=new EventEmitter();second.kill=()=>second.emit('exit',0,null);
 await assert.rejects(startTunnel({binary:'/fixture/cloudflared',port:4321,instance,readyTimeout:10,onDiagnostic:e=>events.push(e),spawnChild:()=>{queueMicrotask(()=>second.stderr.emit('data','https://secret.trycloudflare.com'));return second;},fetcher:async()=>new Response(JSON.stringify({selfHostInstance:'wrong'}),{status:200})}),e=>e.code==='HEALTH_TIMEOUT');
 assert.ok(events.some(e=>e.event==='health-result'&&e.status===200&&e.identity==='mismatch'));
 assert.ok(!JSON.stringify(events).includes('secret.trycloudflare.com'));
});
