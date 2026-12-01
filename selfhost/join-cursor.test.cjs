'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),{validate}=require('./join-cursor.js');
const expected={eventId:'evt_join',roomId:'room_test',deviceId:'dev_self',baseEpoch:2};
const own={id:expected.eventId,roomId:expected.roomId,senderDeviceId:expected.deviceId,kind:'mls.commit',epoch:2,sequence:19};
test('late join starts at its own committed sequence, not zero or latest event',()=>{assert.equal(validate(own,expected),19);assert.equal(validate({...own,sequence:1},expected),1);});
test('reject invalid sequence, other device, other room, wrong event and wrong epoch',()=>{for(const patch of [{sequence:0},{sequence:1.5},{sequence:undefined},{id:'evt_other'},{roomId:'room_other'},{senderDeviceId:'dev_other'},{epoch:3},{kind:'mls.application'}])assert.throws(()=>validate({...own,...patch},expected));});
