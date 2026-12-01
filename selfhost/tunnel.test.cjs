'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),{EventEmitter}=require('node:events');
const {parseOrigin,startTunnel}=require('./tunnel.cjs');
test('only exact Quick Tunnel hosts accepted',()=>{assert.equal(parseOrigin('| https://test-room.trycloudflare.com |'),'https://test-room.trycloudflare.com');assert.equal(parseOrigin('https://other.invalid'),null);assert.equal(parseOrigin('https://test.trycloudflare.com.evil.invalid'),null);});
test('automatic tunnel lifecycle and HTTPS readiness identity',async()=>{
 const instance='a'.repeat(32);let killed=false;const child=new EventEmitter();child.stdout=new EventEmitter();child.stderr=new EventEmitter();child.kill=()=>{killed=true;child.emit('exit');};
 const t=await startTunnel({binary:'/fixture/cloudflared',port:4321,instance,spawnChild:(b,args,o)=>{assert.equal(o.shell,false);assert.ok(args.includes('http://127.0.0.1:4321'));queueMicrotask(()=>child.stderr.emit('data','https://fixture.trycloudflare.com'));return child;},fetcher:async(u,opts)=>{assert.equal(u,'https://fixture.trycloudflare.com/healthz');assert.equal(opts.redirect,'error');return new Response(JSON.stringify({selfHostInstance:instance}));}});
 assert.equal(t.origin,'https://fixture.trycloudflare.com');t.stop();assert.equal(killed,true);
});
