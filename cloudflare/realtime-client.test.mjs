import test from 'node:test';
import assert from 'node:assert/strict';
import {createRealtimeClient,relayConfiguration,inspectRelayStats} from './realtime-client.mjs';
import {createSignedSender,createSignedReceiver} from './signed-frame.mjs';
import {createFrameCipher,freshStreamContext} from './frame-crypto.mjs';
const rid='room_'+'R'.repeat(24),did='dev_'+'A'.repeat(24),bid='dev_'+'B'.repeat(24),hash='H'.repeat(43),id='med_'+'M'.repeat(24),pub='pub_'+'P'.repeat(24),now=1000000;
const binding={roomId:rid,epoch:1,groupInfoHash:hash};
const relay={provider:'cloudflare',iceTransportPolicy:'relay',expiresAt:1300,iceServers:[{urls:['turns:turn.cloudflare.com:443?transport=tcp'],username:'u'.repeat(64),credential:'c'.repeat(64)}]};
const sdp=type=>({type,sdp:'v=0\r\na=candidate:1 1 udp 1 192.0.2.1 1234 typ relay\r\n'});
test('relay configuration and actual selected-pair stats reject direct paths',()=>{
 assert.equal(relayConfiguration(relay,now).iceTransportPolicy,'relay');
 assert.throws(()=>relayConfiguration({...relay,iceServers:[{...relay.iceServers[0],urls:['stun:attacker.invalid']}]},now));
 const stats=new Map([['t',{type:'transport',selectedCandidatePairId:'p'}],['p',{state:'succeeded',localCandidateId:'l'}],['l',{candidateType:'relay'}]]);
 assert.equal(inspectRelayStats(stats),1);stats.get('l').candidateType='host';assert.throws(()=>inspectRelayStats(stats));
});
test('a room member with the shared exporter cannot forge another authenticated stream',async()=>{
 const context=freshStreamContext({roomId:rid,deviceId:did,epoch:1,kind:'mic',codec:'opus'});
 const frameKey=crypto.getRandomValues(new Uint8Array(32)),plain=new Uint8Array(100).fill(17);
 const sender=await createSignedSender({frameKey,context}),receiver=await createSignedReceiver({frameKey,context,publicKey:sender.publicKey});
 const forged=await createSignedSender({frameKey,context});
 await assert.rejects(receiver.transform(await forged.transform(plain)));
 const shared=await createFrameCipher({frameKey,context,mode:'send'});
 await assert.rejects(receiver.transform(await shared.transform(plain)));
 const valid=await sender.transform(plain);assert.deepEqual(await receiver.transform(valid),plain);
 await assert.rejects(receiver.transform(valid));receiver.close();sender.close();forged.close();shared.close();
});
function fixture({bad=false,direct=false}={}){
 const calls=[],events=new Map(),tracks=[],incoming={kind:'audio',stopped:false,stop(){this.stopped=true;}},context=freshStreamContext({roomId:rid,epoch:1,deviceId:bid,kind:'mic',codec:'opus'});
 const pc={iceGatheringState:'complete',connectionState:'new',localDescription:null,closed:false,addEventListener(k,f){events.set(k,f);},removeEventListener(k){events.delete(k);},addTransceiver(track){const t={mid:String(tracks.length),sender:{},receiver:{track},setCodecPreferences(){}};tracks.push(t);return t;},getTransceivers:()=>tracks,async createOffer(){return sdp('offer');},async createAnswer(){return sdp('answer');},async getStats(){return new Map([['t',{type:'transport',selectedCandidatePairId:'p'}],['p',{state:'succeeded',localCandidateId:'l'}],['l',{candidateType:direct?'host':'relay'}]]);},async setLocalDescription(d){this.localDescription=d;if(d.type==='answer')this.connectionState='connected';},async setRemoteDescription(d){if(d.type==='answer')this.connectionState='connected';if(d.type==='offer'){const t={mid:'r1',receiver:{track:incoming},setCodecPreferences(){}};tracks.push(t);events.get('track')({track:incoming,receiver:t.receiver,transceiver:t});}},close(){this.closed=true;}};
 const base={...binding,mediaId:id,leaseExpiresAt:now+12000};
 let installed=false,played=false;
 const client=createRealtimeClient({binding,deviceId:did,now:()=>now,assertBinding:()=>{},peerFactory:()=>pc,codecCaps:k=>[{mimeType:k+'/'+(k==='video'?'VP8':'opus')}],sealDescriptor:async()=> 'mls-ciphertext',openDescriptor:async()=>bad?null:{context,groupInfoHash:hash,publicKey:'authenticated'},installSender:()=>({publicKey:'local',close(){}}),installReceiver:()=>{installed=true;return {close(){}};},onTrack(){assert.ok(installed);played=true;},command:async(a,b)=>{const op=a.split('.').at(-1);calls.push([op,b]);if(op==='open')return {...base,relay};if(op==='list')return [{publicationId:pub,deviceId:bid,kind:'mic',descriptor:'mls-ciphertext'}];if(op==='subscribe')return {...base,tracks:[{mid:'r1',publicationId:pub}],sessionDescription:sdp('offer')};if(op==='publish')return {...base,sessionDescription:sdp('answer')};return base;}});
 return {client,calls,pc,incoming,played:()=>played};
}
test('listen-only negotiation installs receive transform before playback and closes capture',async()=>{
 const f=fixture();try{await f.client.start([]);assert.equal(await f.client.pull(),1);assert.equal(f.played(),true);assert.deepEqual(f.calls.map(x=>x[0]),['open','list','subscribe','answer','ready']);}finally{f.client.close();}
 assert.equal(f.incoming.stopped,true);assert.equal(f.pc.closed,true);
});
test('invalid descriptor stops connection before subscribe',async()=>{
 const f=fixture({bad:true});await f.client.start([]);await assert.rejects(f.client.pull());assert.equal(f.pc.closed,true);assert.ok(!f.calls.some(x=>x[0]==='subscribe'));
});
test('publish encrypted descriptor and push-to-talk only changes mic',async()=>{
 const f=fixture(),mic={kind:'audio',readyState:'live',enabled:false,stop(){this.stopped=true;}},system={kind:'audio',readyState:'live',enabled:true,stop(){this.stopped=true;}};
 try{await f.client.start([{kind:'mic',track:mic},{kind:'system-audio',track:system}]);assert.equal(f.calls.find(x=>x[0]==='publish')[1].tracks[0].descriptor,'mls-ciphertext');f.client.setMicEnabled(true);assert.equal(mic.enabled,true);f.client.setMicEnabled(false);assert.equal(system.enabled,true);}finally{f.client.close();}
 assert.equal(mic.stopped,true);assert.equal(system.stopped,true);
});

test('actual candidate selection is required before ready or playback',async()=>{
 const f=fixture({direct:true});await f.client.start([]);
 await assert.rejects(f.client.pull(),/Unverified selected ICE route/);
 assert.equal(f.played(),false);assert.equal(f.pc.closed,true);assert.ok(!f.calls.some(x=>x[0]==='ready'));
});
