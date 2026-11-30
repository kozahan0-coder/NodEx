'use strict';
// CI-only test. Never used by the production client or installer.
// Synthetic media, real Chromium WebRTC, real local TURN and KozzyChat network policy.
const { app, BrowserWindow, session } = require('electron');
const { readFileSync } = require('node:fs');
const { createHmac, randomBytes } = require('node:crypto');
const path = require('node:path');
const host=process.env.KOZZY_TEST_TURN_HOST;
const secret=process.env.KOZZY_TEST_TURN_SECRET;
const source=process.env.KOZZY_TEST_SOURCE;
if(!host || !/^\d+\.\d+\.\d+\.\d+$/.test(host) || !secret || !source) throw Error('Missing isolated TURN test configuration');
const expiresAt=Math.floor(Date.now()/1000)+600;
const turnUrls=['turn:'+host+':3478?transport=udp'];
function authorization(){
  const username=expiresAt+':'+randomBytes(18).toString('base64url');
  return {mediaTransportPolicy:'relay-only',livekitUrl:'wss://kozzy-relay-test.invalid/',relay:{expiresAt,iceServers:[{urls:turnUrls,username,credential:createHmac('sha1',secret).update(username).digest('base64')}]}};
}
const capabilities={mediaTransportPolicy:'relay-only',publicLivekitUrl:'wss://kozzy-relay-test.invalid/',networkPolicyVersion:1,turnUrls};
const timeout=setTimeout(()=>{console.error('TURN media smoke timed out');app.exit(1)},100000);
async function test(auth, caps){
  const policy=globalThis.KozzyNetworkPolicy;
  if(!policy) throw Error('KozzyChat network policy missing');
  const peers=auth.map(a=>new RTCPeerConnection(policy.connectionOptions(a,caps).rtcConfig));
  const audio=new AudioContext(), cleanup=[], tracks=[[],[]], emitted=[[],[]];
  const wait=ms=>new Promise(r=>setTimeout(r,ms));
  async function gather(pc){
    if(pc.iceGatheringState==='complete') return;
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>finish(Error('ICE gathering timeout')),20000);
      const finish=(err)=>{clearTimeout(timer);pc.removeEventListener('icegatheringstatechange',change);err?reject(err):resolve()};
      const change=()=>{if(pc.iceGatheringState==='complete')finish()};
      pc.addEventListener('icegatheringstatechange',change);change();
    });
  }
  try {
    await audio.resume();
    for(let i=0;i<2;i++){
      const pc=peers[i];
      policy.inspectConfiguration(pc.getConfiguration(),caps.turnUrls);
      pc.onicecandidate=e=>{if(e.candidate)emitted[i].push(e.candidate.type)};
      pc.ontrack=e=>tracks[i].push(e.track.kind);
      const canvas=document.createElement('canvas');
      canvas.width=1280; canvas.height=720;
      const ctx=canvas.getContext('2d');let frame=0;
      const timer=setInterval(()=>{ctx.fillStyle=(frame++%2)?'#134':'#b65';ctx.fillRect(0,0,1280,720);ctx.fillStyle='white';ctx.font='32px sans-serif';ctx.fillText(String(frame),20,50)},33);
      const video=canvas.captureStream(30);
      const osc=audio.createOscillator(),gain=audio.createGain(),dest=audio.createMediaStreamDestination();
      osc.frequency.value=440+i*110;gain.gain.value=0.05;osc.connect(gain).connect(dest);osc.start();
      cleanup.push(()=>{clearInterval(timer);osc.stop();video.getTracks().forEach(t=>t.stop());dest.stream.getTracks().forEach(t=>t.stop())});
      pc.addTrack(video.getVideoTracks()[0],video);pc.addTrack(dest.stream.getAudioTracks()[0],dest.stream);
    }
    await peers[0].setLocalDescription(await peers[0].createOffer());await gather(peers[0]);
    await peers[1].setRemoteDescription(peers[0].localDescription);
    await peers[1].setLocalDescription(await peers[1].createAnswer());await gather(peers[1]);
    await peers[0].setRemoteDescription(peers[1].localDescription);
    if(!emitted.every(list=>list.length>0&&list.every(type=>type==='relay')))throw Error('Non-relay or missing ICE candidate');
    const measure=async pc=>{
      const stats=await pc.getStats();
      const result={connection:pc.connectionState,relayRoutes:policy.inspectStats(stats),audioPackets:0,videoFrames:0,width:0,height:0};
      for(const s of stats.values()){
        if(s.type!=='inbound-rtp')continue;
        if(s.kind==='audio')result.audioPackets+=s.packetsReceived||0;
        if(s.kind==='video'){result.videoFrames+=s.framesDecoded||0;result.width=s.frameWidth||0;result.height=s.frameHeight||0;}
      }
      return result;
    };
    let stats; const deadline=performance.now()+30000;
    const good=s=>s.connection==='connected'&&s.relayRoutes>0&&s.audioPackets>=20&&s.videoFrames>=10;
    do{stats=await Promise.all(peers.map(measure));if(stats.every(good))break;await wait(300)}while(performance.now()<deadline);
    if(!stats.every(good)||!tracks.every(t=>t.includes('audio')&&t.includes('video')))throw Error('Media did not cross both TURN-only routes: '+JSON.stringify({stats,tracks}));
    // Negative control: the same policy rejects a non-relay RTC configuration.
    let rejected=false;
    try{policy.inspectConfiguration({iceTransportPolicy:'all',iceServers:[]},caps.turnUrls)}catch{rejected=true}
    if(!rejected)throw Error('Direct ICE configuration accepted');
    return {pass:true,stats,tracks,allEmittedCandidatesRelay:true,directConfigurationRejected:rejected};
  } finally {
    for(const p of peers)p.close();for(const fn of cleanup)fn();await audio.close();
  }
}
app.whenReady().then(async()=>{
  const ses=session.fromPartition('kozzy-relay-integration');
  ses.protocol.handle('https',()=>new Response('<!doctype html><html><body>CI synthetic media test</body></html>',{headers:{'content-type':'text/html'}}));
  const win=new BrowserWindow({show:false,webPreferences:{session:ses,sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true,backgroundThrottling:false}});
  await win.loadURL('https://kozzy-relay-test.invalid/');
  await win.webContents.executeJavaScript(readFileSync(path.join(source,'public','network-policy.js'),'utf8'));
  const result=await win.webContents.executeJavaScript('('+test.toString()+')('+JSON.stringify([authorization(),authorization()])+','+JSON.stringify(capabilities)+')',true);
  console.log(JSON.stringify(result));
  clearTimeout(timeout);app.exit(result.pass?0:1);
}).catch(e=>{console.error('TURN media smoke failed:',e.message);clearTimeout(timeout);app.exit(1)});
