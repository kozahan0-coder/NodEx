'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),{link}=require('./invite-link.js');
const host={selfHosted:true,origin:'http://127.0.0.1:9876',pathname:'/',publicOrigin:'https://fixture.trycloudflare.com'};
test('device and quick invitations share the validated public origin, not loopback',()=>{for(const kind of ['enroll','quick','invite'])assert.equal(link(host,kind,'fixture-token'),'https://fixture.trycloudflare.com/#'+kind+'=fixture-token');});
test('reject missing, HTTP, credentials, arbitrary host, port, path, query and fragment',()=>{for(const publicOrigin of [null,'http://fixture.trycloudflare.com','https://u:p@fixture.trycloudflare.com','https://example.org','https://fixture.trycloudflare.com:444','https://fixture.trycloudflare.com/x','https://fixture.trycloudflare.com/?x=1','https://fixture.trycloudflare.com/#x'])assert.throws(()=>link({...host,publicOrigin},'quick','fixture-token'));});
test('legacy non-selfhost routing is unchanged',()=>assert.equal(link({...host,selfHosted:false,origin:'https://legacy.example',pathname:'/chat'},'enroll','fixture-token'),'https://legacy.example/chat#enroll=fixture-token'));
