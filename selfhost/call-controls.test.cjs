'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function renderer(file, globals) {
  const context = vm.createContext(globals);
  vm.runInContext(fs.readFileSync(path.join(__dirname, file), 'utf8'), context);
  return context;
}

test('microphone can be muted while the screen picker is pending', async () => {
  const picker = Promise.withResolvers();
  const raw = {readyState:'live', enabled:false, stop(){ this.readyState = 'ended'; }};
  const context = renderer('p2p.js', {
    crypto, window:{}, selfHostSettings:{noise:false}, selfHostVideoProfile:()=>({}),
    KozzyVideoPolicy:{constraints:()=>({})},
    navigator:{mediaDevices:{
      getUserMedia:async()=>({getAudioTracks:()=>[raw]}),
      getDisplayMedia:()=>picker.promise
    }}
  });
  const call = context.createSelfHostCall({binding:{}, check(){}, onState(){}, iceServers:[], iceTransportPolicy:'all'});
  await call.toggleMic();
  assert.equal(raw.enabled, true);
  const opening = call.screen();
  await call.toggleMic();
  picker.reject(new Error('picker cancelled'));
  await assert.rejects(opening, /picker cancelled/);
  assert.equal(raw.enabled, false);
  assert.equal(raw.readyState, 'ended');
  assert.equal(call.state().micOn, false);
});

test('host resumes after group creation and reuses its default room on reload', async () => {
  const group = {id:'existing'};
  const state = {capabilities:{selfHosted:true}, identity:{isInstanceAdmin:true}, groups:[group], rooms:[]};
  const storedRooms = [];
  const context = renderer('overlay.js', {
    window:new EventTarget(), state, document:Object.assign(new EventTarget(), {querySelector:()=>null}),
    els:new Proxy({adminButton:{after(){}}}, {get:(target,key)=>target[key] ?? new EventTarget()}), createButton:()=>({}),
    ACTION:{ROOM_CREATE:'createRoom'},
    selectGroup:async id=>{assert.equal(id, group.id);state.selectedGroup=group;state.rooms=[...storedRooms];},
    selectRoom:async id=>{state.selectedRoom=storedRooms.find(room=>room.id===id);},
    refreshRooms:async()=>{state.rooms=[...storedRooms];},
    rpc:async op=>op==='id.random'?'default-room':op==='mls.createRoom'?{epoch:0,groupInfoBytes:[]}:null,
    hashGroupInfo:async()=>'hash',
    api:async(op,body)=>{assert.equal(op,'createRoom');assert.equal(body.groupId,group.id);storedRooms.push({id:body.roomId});}
  });
  context.selfHostSettingsUi = ()=>{};
  await context.bootstrapSelfHost();
  assert.equal(state.selectedRoom?.id, 'default-room');
  state.selectedRoom=null;
  await context.bootstrapSelfHost();
  assert.equal(state.selectedRoom?.id, 'default-room');
  assert.equal(storedRooms.length, 1);
});

test('slow chat append has immediate feedback, suppresses duplicate submits and preserves the next draft', async()=>{
 const pending=Promise.withResolvers();
 const room={id:'general',cryptoState:'ACTIVE',currentEpoch:2};
 const input={value:'Birinci mesaj'}, status={textContent:''}, posted=[], shown=[];
 const ctx=renderer('send-chat.js',{
  crypto, els:{chatInput:input}, state:{selectedRoom:room,roomStatus:{room},identity:{displayName:'Ada'}},
  document:{getElementById:()=>status}, membershipActive:()=>true, verifyRoomCryptoState:async()=>true,
  ACTION:{ROOM_EVENT_APPEND:'append'}, hashPayload:async()=>'hash',
  rpc:async action=>action==='mls.createMessage'?{messageBytes:'encrypted'}:'event',
  api:async(_action,body)=>{posted.push(body);await pending.promise;},
  appendChat:message=>shown.push(message)
 });
 const submit={preventDefault(){}};
 const first=ctx.sendChat(submit);
 assert.equal(status.textContent,'Gönderiliyor…');
 await ctx.sendChat(submit);
 input.value='Sıradaki mesaj';
 pending.resolve();
 await first;
 assert.equal(posted.length,1);
 assert.equal(shown[0].text,'Birinci mesaj');
 assert.equal(input.value,'Sıradaki mesaj');
 assert.equal(status.textContent,'');
 ctx.api=async()=>{throw Error('offline');};
 await assert.rejects(ctx.sendChat(submit),/offline/);
 assert.equal(input.value,'Sıradaki mesaj');
 assert.equal(shown.length,1);
 assert.equal(status.textContent,'');
});
