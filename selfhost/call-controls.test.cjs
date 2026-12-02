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
