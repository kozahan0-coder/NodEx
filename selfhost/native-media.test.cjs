'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),{EventEmitter}=require('node:events'),{execFileSync,spawn}=require('node:child_process'),path=require('node:path');
const {installNativeMedia}=require('./native-media.cjs');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,label,ms=5000){const end=Date.now()+ms;while(Date.now()<end){if(fn())return;await delay(50);}throw Error(label);}
test('native X11 F8 and real PulseAudio monitor, IPC origin and cleanup',async()=>{
 const handlers=new Map(),events=[];const win=new EventEmitter(),wc=new EventEmitter();const frame={url:'http://127.0.0.1:49152/'};
 Object.assign(wc,{mainFrame:frame,isDestroyed:()=>false,getURL:()=>frame.url,send:(channel,data)=>{if(channel==='v6:audio'){const a=new Float32Array(data);events.push([channel,a.some(x=>Math.abs(x)>0.05)]);}else events.push([channel,data]);}});
 Object.assign(win,{webContents:wc,isDestroyed:()=>false});
 const stop=installNativeMedia({ipcMain:{handle:(name,fn)=>handlers.set(name,fn)},dialog:{showMessageBox:async()=>({response:1})},win,runtime:path.resolve(process.env.KOZZY_NATIVE_TEST_DIR),trusted:u=>u===frame.url});
 const sender={sender:wc,senderFrame:frame},invoke=(name,e=sender)=>handlers.get('v6:'+name)(e);
 let playback,timer;try{
  assert.equal(await invoke('ptt-start',{sender:wc,senderFrame:{url:'https://evil.invalid/'}}),false);
  assert.equal(await invoke('audio-start',{sender:wc,senderFrame:{url:'https://evil.invalid/'}}),false);
  assert.equal(await invoke('ptt-start'),true);await until(()=>events.some(e=>e[0]==='v6:ptt'&&e[1]===false),'initial released');
  execFileSync('xdotool',['keydown','F8']);await until(()=>events.some(e=>e[0]==='v6:ptt'&&e[1]===true),'global key down');
  execFileSync('xdotool',['keyup','F8']);await until(()=>events.at(-1)?.[0]==='v6:ptt'&&events.at(-1)?.[1]===false,'global key up');
  await invoke('ptt-stop');assert.deepEqual(events.at(-1),['v6:ptt',null]);
  const sink=execFileSync('pactl',['get-default-sink'],{encoding:'utf8'}).trim();
  playback=spawn('pacat',['--playback','--raw','--format=float32le','--rate=48000','--channels=2','--device='+sink],{stdio:['pipe','ignore','ignore']});
  playback.stdin.on('error',()=>{});const b=Buffer.alloc(4800*8);for(let i=0;i<4800;i++){const v=.25*Math.sin(i*2*Math.PI*440/48000);b.writeFloatLE(v,i*8);b.writeFloatLE(v,i*8+4);}
  timer=setInterval(()=>{if(playback.stdin.writable&&!playback.stdin.writableNeedDrain)playback.stdin.write(b);},80);
  assert.equal(await invoke('audio-start'),true);await until(()=>events.some(e=>e[0]==='v6:audio'&&e[1]),'actual non-silent monitor PCM',10000);
  await invoke('audio-stop');const count=events.length;await delay(350);assert.equal(events.length,count);
 }finally{execFileSync('xdotool',['keyup','F8']);clearInterval(timer);playback?.kill();stop();}
});

test('application capture isolates chosen audio from another simultaneous stream',async()=>{
 const handlers=new Map(),win=new EventEmitter(),wc=new EventEmitter(),frame={url:'http://127.0.0.1:49153/'};
 let samples=[],buttons=[],ended=false;
 Object.assign(wc,{mainFrame:frame,isDestroyed:()=>false,getURL:()=>frame.url,send:(channel,data)=>{if(channel==='v6:audio'&&samples.length<480000){const a=new Float32Array(data);for(let i=0;i<a.length;i+=2)samples.push(a[i]);}if(channel==='v6:audio-end')ended=true;}});
 Object.assign(win,{webContents:wc,isDestroyed:()=>false});
 const stop=installNativeMedia({ipcMain:{handle:(name,fn)=>handlers.set(name,fn)},dialog:{showMessageBox:async(_win,o)=>{buttons=o.buttons;const response=buttons.findIndex(x=>x.startsWith('KozzyTestChosen '));assert.ok(response>=2,'application selection missing: '+JSON.stringify(buttons));return {response};}},win,runtime:path.resolve(process.env.KOZZY_NATIVE_TEST_DIR),trusted:u=>u===frame.url});
 const sender={sender:wc,senderFrame:frame},invoke=name=>handlers.get('v6:'+name)(sender);
 const sink=execFileSync('pactl',['get-default-sink'],{encoding:'utf8'}).trim();
 const players=[];
 function play(name,hz){
  const child=spawn('pacat',['--playback','--raw','--format=float32le','--rate=48000','--channels=2','--device='+sink,'--client-name='+name,'--stream-name='+name,'--property=application.name='+name],{stdio:['pipe','ignore','ignore']});
  child.stdin.on('error',()=>{});const b=Buffer.alloc(4800*8);for(let i=0;i<4800;i++){const v=.2*Math.sin(i*2*Math.PI*hz/48000);b.writeFloatLE(v,i*8);b.writeFloatLE(v,i*8+4);}
  const timer=setInterval(()=>{if(child.stdin.writable&&!child.stdin.writableNeedDrain)child.stdin.write(b);},80);players.push({child,timer});return child;
 }
 try{
  const selected=play('KozzyTestChosen',440),other=play('KozzyTestOther',880);
  await until(()=>{const x=JSON.parse(execFileSync('pactl',['-f','json','list','sink-inputs'],{encoding:'utf8'}));return ['KozzyTestChosen','KozzyTestOther'].every(n=>x.some(v=>v.properties?.['application.name']===n&&!v.corked));},'two simultaneously active playback streams',10000);
  assert.equal(await invoke('audio-start'),true);
  await until(()=>samples.length>=96000,'two seconds of captured PCM',15000);
  const a=samples.slice(-48000);
  function amplitude(hz){let s=0,c=0;for(let i=0;i<a.length;i++){const phase=2*Math.PI*hz*i/48000;s+=a[i]*Math.sin(phase);c+=a[i]*Math.cos(phase);}return 2*Math.hypot(s,c)/a.length;}
  const chosen=amplitude(440),unwanted=amplitude(880);console.log('V6_AUDIO_ISOLATION '+JSON.stringify({chosen,unwanted}));
  assert.ok(chosen>.03,'selected stream audible');assert.ok(unwanted<chosen*.1,'unselected stream leaked');
  selected.kill();await until(()=>ended,'selected stream disappearance stops capture',8000);
  assert.equal(other.killed,false);
 }finally{stop();for(const {child,timer} of players){clearInterval(timer);child.kill();}}
});
