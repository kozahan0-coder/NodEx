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
