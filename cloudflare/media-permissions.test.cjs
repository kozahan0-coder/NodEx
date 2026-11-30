'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {createMediaPermissions}=require('./media-permissions.cjs');
function fixture(platform='win32'){
 let enabled=true,answer=1;
 const frame={},wc={mainFrame:frame},win={webContents:wc,isDestroyed:()=>false},source={id:'screen:1',name:'Screen'};
 const stage={navigation:u=>u==='https://stage.example/',mediaAllowed:()=>enabled};
 const p=createMediaPermissions({stage,getWindow:()=>win,dialog:{showMessageBox:async()=>({response:answer})},desktopCapturer:{getSources:async()=>[source]},platform});
 const origin='https://stage.example/';
 return {p,wc,frame,origin,source,disable:()=>enabled=false,deny:()=>answer=0,request:(permission,types=['audio'])=>new Promise(resolve=>p.request(wc,permission,resolve,{requestingUrl:origin,isMainFrame:true,mediaTypes:types})),display:(extra={})=>new Promise(resolve=>p.display({frame,securityOrigin:origin,videoRequested:true,userGesture:true,...extra},resolve))};
}
test('microphone requires verified server, main frame, audio only and local consent',async()=>{
 const f=fixture();assert.equal(f.p.check(f.wc,'media',f.origin,{isMainFrame:true,mediaType:'audio'}),false);assert.equal(await f.request('media'),true);assert.equal(await f.request('media',['video']),false);assert.equal(await f.request('media',['audio','video']),false);assert.equal(f.p.check({},'media',f.origin,{isMainFrame:true,mediaType:'audio'}),false);f.deny();assert.equal(await f.request('media'),false);f.disable();assert.equal(await f.request('media'),false);
});
test('screen selection requires local gesture; Windows loopback explicit; Linux denies unsupported system audio',async()=>{
 const f=fixture();assert.deepEqual(await f.display({userGesture:false}),{});assert.deepEqual(await f.display({frame:{}}),{});assert.deepEqual(await f.display(),{video:f.source});assert.deepEqual(await f.display({audioRequested:true}),{video:f.source,audio:'loopback'});f.disable();assert.deepEqual(await f.display(),{});
 const linux=fixture('linux');assert.deepEqual(await linux.display({audioRequested:true}),{});assert.deepEqual(await linux.display(),{video:linux.source});
});
